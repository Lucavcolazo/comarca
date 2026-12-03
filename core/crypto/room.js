// core/crypto/room.js — el azar compartido, el respaldo de Shamir y la auditoría, puestos sobre la red de la sala (core/net.js).
//
// Qué cambia en una sala online con 2 o más personas:
//   · Los dados y los mazos ya no los sortea el anfitrión: salen de lo que revela cada persona (core/crypto/chain.js). Cada jugada que
//     pide azar gasta UNA tirada: el anfitrión pide la revelación de cada uno (una vuelta por la red) y todos verifican, en su compu,
//     que la tirada es la que sale de las revelaciones (si el anfitrión puso otro número, se nota enseguida).
//   · Al empezar, cada persona reparte su secreto en partes de Shamir y le da una (cifrada) a cada una de las demás. Si alguien se va
//     o recarga la página, los que quedan juntan las partes, la cadena vuelve a existir y la mesa sigue con el mismo azar verificable.
//   · Al terminar, todos auditan el registro completo: tiradas, jugadas y resultado final (core/crypto/audit.js).
//
//   · Si el juego tiene un mazo de cartas ocultas (`deck`, por ejemplo las cartas de desarrollo de La Isla), ese mazo es el de
//     core/crypto/hiddendeck.js: nadie sabe qué carta tiene otro, ni siquiera el anfitrión (ver ese archivo).
// Lo que NO hace: el anfitrión sigue corriendo las reglas con el estado público; lo que ese estado no esconde (por ejemplo, qué carta
// de recurso robó el bandido) lo puede deducir quien lleve la cuenta, como en la mesa de verdad.
// Los bots no tienen cadena: solo cuentan las personas. Con 2 personas no hay respaldo (cada una vería las tiradas futuras de la otra):
// si una se va, la otra sigue y la partida queda marcada como "verificada hasta ahí".
import { HashChain, SharedRandom, withShared } from './chain.js';
import { generateIdentity, openChannel, fingerprint } from './channel.js';
import { split, recover, commitShare } from './shamir.js';
import { auditGame } from './audit.js';
import { HiddenDeck } from './hiddendeck.js';
import { sha256, toHex, fromHex } from '../hash.js';
import { defaultRng } from '../rng.js';
import { isNoop, LOG_VERSION } from '../replay.js';

const clone = x => JSON.parse(JSON.stringify(x));
const sleep = ms => new Promise(r => setTimeout(r, ms));

export class SecureRoom {
  /**
   * @param net      el Net de la sala
   * @param game     el juego (contrato de core/session.js): para la auditoría
   * @param getState () → el estado actual de esta compu (para comparar el resultado final con el del registro)
   * @param say      (evento) → avisos para la pantalla: { k:'ready'|'degraded'|'recovered'|'bad'|'audit', ... }
   */
  constructor({ net, game, getState = () => null, say = () => { }, len = 2048, askMs = 6000, setupMs = 8000, deck = null, decks = null, regroupMs = 20000 }) {
    Object.assign(this, { net, game, getState, say, len, askMs, setupMs, regroupMs }); // regroupMs: cuánto más se espera a que vuelvan los que tienen partes
    this.q = Promise.resolve();
    // mazos ocultos: uno (`deck`, La Isla) o varios con nombre (`decks`, Nébula: { disc, rep }). `hd` es el primero (La Isla lo usa así).
    this.hds = deck ? [new HiddenDeck(this, deck)] : decks ? Object.entries(decks).map(([tag, plugin]) => new HiddenDeck(this, plugin, { tag, prefix: 'md' + tag })) : [];
    this.hd = this.hds[0] || null;
    this.deckOf = tag => this.hds.find(h => h.tag === tag) || null;
    this.reset();
    const queue = fn => (m, seat) => { this.q = this.q.then(() => fn(m, seat)).catch(e => this.say({ k: 'bad', why: String(e.message || e) })); };
    for (const t of ['init', 'hello', 'keys', 'deal', 'ready', 'go', 'ask', 'rev', 'move', 'needshare', 'share', 'recovered', 'end', 'degraded'])
      net.on('sr-' + t, queue((m, seat) => this['on_' + t](m, seat)));
    for (const hd of this.hds) for (const t of ['p', 'pr', 'deck', 'need', 'key', 'priv', 'unmask', 'seed', 'tok']) net.on(hd.m(t), queue((m, seat) => hd['on_' + t](m, seat)));
  }
  /** ¿La partida usa el mazo oculto? */
  get mental() { return this.hds.length > 0 && this.hds.every(h => h.active); }
  reset() {
    Object.assign(this, {
      on: false, order: [], chain: null, identity: null, anchors: {}, pubs: {}, chans: new Map(), held: new Map(), commits: {}, t: 0, recovery: false, fp: '',
      shared: null, log: null, recovered: new Map(), recovering: new Map(), gone: new Set(), degradedAt: null, ended: false,
      hellos: new Map(), readies: new Set(), revs: new Map(), shareBox: new Map(), wake: null, tampered: false,
    });
    for (const hd of this.hds || []) hd.reset();
  }
  get mySeat() { return this.net.seat; }
  get isHost() { return this.net.mode === 'host'; }
  /** ¿Se está usando el azar compartido (y todavía vale)? */
  get active() { return this.on && !this.degradedAt; }
  others() { return this.order.filter(s => s !== this.mySeat); }
  anchorList() { return this.order.map(s => this.anchors[s]); }
  toHost(m) { this.net.sendToHost(m); }
  /** Espera (con límite) a que `ready()` sea verdadero; los mensajes que llegan despiertan la espera. */
  async until(ready, ms) {
    const t0 = Date.now();
    while (!ready()) { const left = ms - (Date.now() - t0); if (left <= 0) return false; await new Promise(r => { this.wake = r; setTimeout(r, Math.min(left, 250)); }); }
    return true;
  }
  poke() { const w = this.wake; this.wake = null; w?.(); }
  async channel(peer) {
    if (!this.chans.has(peer)) this.chans.set(peer, await openChannel(this.identity.priv, this.pubs[peer], { me: this.mySeat, them: peer }));
    return this.chans.get(peer);
  }
  verifyChain(seat, secretHex) {
    let x = fromHex(secretHex); for (let k = this.len; k > 0; k--) x = sha256(x);
    return toHex(x) === this.anchors[seat];
  }

  // ───────────── anfitrión: armar la mesa ─────────────
  /**
   * Antes de armar la partida. Hace la ceremonia (anclas, claves, partes de Shamir) y devuelve el estado inicial con la primera
   * tirada compartida. Si no hay al menos dos personas, o algo falla, devuelve la partida de siempre (sin azar compartido).
   * @param build (rng, extra) → estado inicial (por ejemplo `(rng, extra) => R.newGame({ ...opts, ...extra }, rng)`). `extra` trae
   *              `{ mental: true }` si se armó el mazo oculto.
   */
  async hostStart({ opts, players }, build) {
    this.reset();
    const humans = this.net.lobby.map((p, i) => [p, i]).filter(([p]) => !p.bot && p.online !== false).map(([, i]) => i);
    if (this.net.mode !== 'host' || humans.length < 2) return build(defaultRng());
    try {
      await this.ceremony(humans);
      let extra = {};
      // los mazos ocultos: todos o ninguno (si uno falla, la partida va sin mazo oculto)
      const sizes = this.hds.map(hd => hd.plugin.types({ opts, players })?.length ?? 0);
      if (sizes.length && sizes.every(n => n > 0)) {
        try { for (let i = 0; i < this.hds.length; i++) await this.hds[i].setup(sizes[i]); extra = { mental: true }; }
        catch (e) { for (const hd of this.hds) hd.reset(); this.say({ k: 'nodeck', why: String(e.message || e) }); }
      }
      this.log = { v: LOG_VERSION, opts: clone({ opts: { ...opts, ...extra }, players }), setup: [], moves: [] };
      const { result, d } = await this.run(rng => build(rng, extra));
      this.log.setup = d ? [...d.vs] : [];
      this.send({ t: 'sr-move', setup: this.log.opts, d: d && this.pack(d) });
      return result;
    } catch (e) {
      this.degrade('no se pudo armar el azar compartido: ' + (e.message || e));
      return build(defaultRng());
    }
  }
  send(m) { this.net.sendToSeats(m, this.others()); }
  pack(d) { return { k: d.k, ns: d.ns, vs: d.vs, reveals: d.reveals }; }

  async ceremony(humans) {
    this.order = humans; this.chain = new HashChain(this.len); this.identity = await generateIdentity();
    this.anchors[this.mySeat] = this.chain.anchor; this.pubs[this.mySeat] = this.identity.pub;
    this.send({ t: 'sr-init', order: humans, len: this.len });
    if (!(await this.until(() => this.others().every(s => this.hellos.has(s)), this.setupMs))) throw new Error('alguien no respondió a tiempo');
    for (const s of this.others()) { const h = this.hellos.get(s); this.anchors[s] = h.anchor; this.pubs[s] = h.pub; }
    this.fp = fingerprint([...this.order.map(s => this.pubs[s]), ...this.anchorList()]);
    this.send({ t: 'sr-keys', anchors: this.anchors, pubs: this.pubs });
    this.shared = new SharedRandom(this.anchorList());
    await this.dealShares();
    if (!(await this.until(() => this.others().every(s => this.readies.has(s)) && this.allDealt(), this.setupMs))) this.recovery = false; // sin respaldo, pero el azar compartido sigue
    this.send({ t: 'sr-go', commits: this.commits, recovery: this.recovery });
    this.on = true;
    this.say({ k: 'ready', fp: this.fp, n: this.order.length, recovery: this.recovery });
  }
  /** ¿Se repartieron todas las partes (cada persona a cada una de las demás)? */
  allDealt() { return !this.recovery || this.order.every(f => this.order.every(t => f === t || this.commits[f]?.[t])); }

  /** Reparte mi secreto: una parte (cifrada) para cada una de las demás personas. Hace falta que se junten todas para recuperarlo. */
  async dealShares() {
    const others = this.others(), H = others.length;
    this.recovery = H >= 2; this.t = H;
    if (this.recovery) {
      const shares = split(toHex(this.chain.x[this.len]), H, H);
      for (let i = 0; i < H; i++) {
        const to = others[i], box = await (await this.channel(to)).seal({ share: shares[i] }), commit = commitShare(this.mySeat, to, shares[i]);
        this.commits[this.mySeat] = { ...(this.commits[this.mySeat] || {}), [to]: commit };
        const m = { t: 'sr-deal', from: this.mySeat, to, box, commit };
        if (this.isHost) this.net.sendToSeats(m, [to]); else this.toHost(m);
      }
    }
    if (!this.isHost) this.toHost({ t: 'sr-ready' });
  }

  // ───────────── mensajes (cada uno corre de a uno, en el orden en que llegan) ─────────────
  async on_hello(m, seat) { if (this.isHost && this.order.includes(seat) && !this.hellos.has(seat) && /^[0-9a-f]{64}$/.test(m.anchor) && typeof m.pub === 'string') { this.hellos.set(seat, { anchor: m.anchor, pub: m.pub }); this.poke(); } }
  async on_ready(m, seat) { if (this.isHost && this.order.includes(seat)) { this.readies.add(seat); this.poke(); } }
  async on_init(m) {
    if (this.isHost) return;
    this.reset(); this.order = m.order; this.len = m.len; this.chain = new HashChain(this.len); this.identity = await generateIdentity();
    this.toHost({ t: 'sr-hello', anchor: this.chain.anchor, pub: this.identity.pub });
  }
  async on_keys(m) {
    if (this.isHost || !this.chain) return;
    this.anchors = m.anchors; this.pubs = m.pubs;
    if (m.anchors[this.mySeat] !== this.chain.anchor || m.pubs[this.mySeat] !== this.identity.pub) { this.tampered = true; this.say({ k: 'bad', why: 'el anfitrión cambió mi ancla o mi clave: el azar de esta mesa no es de fiar' }); }
    this.fp = fingerprint([...this.order.map(s => this.pubs[s]), ...this.anchorList()]);
    this.shared = new SharedRandom(this.anchorList());
    await this.dealShares();
  }
  async on_deal(m, seat) {
    if (this.isHost) { // el anfitrión retransmite (solo ve el texto cifrado) y anota el compromiso
      if (m.from !== seat || !this.order.includes(m.from) || !this.order.includes(m.to) || m.from === m.to) return;
      this.commits[m.from] = { ...(this.commits[m.from] || {}), [m.to]: m.commit };
      if (m.to !== this.mySeat) return this.net.sendToSeats(m, [m.to]);
    } else if (m.to !== this.mySeat) return;
    const got = await (await this.channel(m.from)).open(m.box), share = got.share;
    if (commitShare(m.from, this.mySeat, share) !== m.commit) return this.say({ k: 'bad', seat: m.from, why: `la parte que me dio ${this.nameOf(m.from)} no coincide con lo que publicó` });
    this.held.set(m.from, { share, commit: m.commit }); this.poke();
  }
  async on_go(m) { if (this.isHost || !this.shared) return; this.commits = m.commits || {}; this.recovery = !!m.recovery && this.held.size === this.others().length; this.t = this.others().length; this.on = true; this.say({ k: 'ready', fp: this.fp, n: this.order.length, recovery: this.recovery }); }

  // ───────────── cada tirada ─────────────
  /** Cliente: el anfitrión pide mi revelación de la tirada k. Solo la siguiente, nunca una futura. */
  async on_ask(m) {
    // Solo la tirada que sigue a la última que el anfitrión contó: así no puede pedir las futuras para saber qué dados vienen.
    if (this.isHost || !this.chain || this.tampered || !this.shared || m.k !== this.shared.cursor || !(m.k >= 1 && m.k <= this.len)) return;
    this.toHost({ t: 'sr-rev', k: m.k, x: this.chain.reveal(m.k) });
  }
  async on_rev(m, seat) { if (this.isHost && this.order.includes(seat) && typeof m.x === 'string') { this.revs.set(seat + ':' + m.k, m.x); this.poke(); } }

  /** Anfitrión: las revelaciones de la tirada k, una por persona en orden de asiento. Los que no responden se recuperan con Shamir. */
  async fetchReveals(k) {
    const got = new Map(), ok = (seat, x) => typeof x === 'string' && toHex(sha256(fromHex(x))) === this.shared.verifiers[this.order.indexOf(seat)].last;
    for (const s of this.order) if (s === this.mySeat) got.set(s, this.chain.reveal(k)); else if (this.recovered.has(s)) got.set(s, this.recovered.get(s).reveal(k));
    const asked = this.order.filter(s => !got.has(s) && !this.gone.has(s));
    for (const s of this.gone) if (!got.has(s)) { await this.recoverSeat(s, 'se fue'); got.set(s, this.recovered.get(s).reveal(k)); }
    if (asked.length) this.net.sendToSeats({ t: 'sr-ask', k }, asked);
    await this.until(() => asked.every(s => ok(s, this.revs.get(s + ':' + k))), this.askMs);
    for (const s of asked) {
      const x = this.revs.get(s + ':' + k);
      if (ok(s, x)) got.set(s, x);
      else { await this.recoverSeat(s, x === undefined ? 'no respondió' : 'mandó una revelación que no encadena con su ancla'); got.set(s, this.recovered.get(s).reveal(k)); }
    }
    return this.order.map(s => got.get(s));
  }

  /** Corre `fn(rng)` con el azar compartido. Devuelve { result, d } con d = la tirada gastada (o null si no pidió azar). */
  async run(fn, prev) {
    if (!this.active) return { result: fn(defaultRng()), d: null };
    const before = this.shared.draws.length;
    let result;
    try { result = await withShared(this.shared, k => this.fetchReveals(k), fn); }
    catch (e) { if (!this.active) return { result: fn(defaultRng()), d: null }; throw e; } // se cayó el respaldo: la mesa sigue sin azar compartido
    const d = this.shared.draws.length > before ? this.shared.draws[before] : null;
    if (d && prev !== undefined && isNoop(prev, result)) { this.shared.undoLast(); return { result, d: null }; } // una jugada rechazada no gasta tirada
    return { result, d };
  }
  /** Anfitrión: aplica una jugada con el azar compartido, la anota y se la cuenta a los demás. `fn(rng)` devuelve el estado siguiente. */
  async apply(prev, action, fn) {
    for (const hd of this.hds) if (hd.active) { const why = hd.verify(action); if (why) { this.say({ k: 'warn', why: 'jugada rechazada: ' + why }); return prev; } }
    if (!this.active) return fn(defaultRng());
    const { result, d } = await this.run(fn, prev);
    if (!isNoop(prev, result)) {
      this.log.moves.push({ a: clone(action), r: d ? [...d.vs] : [] });
      this.send({ t: 'sr-move', a: clone(action), d: d && this.pack(d) });
    }
    return result;
  }
  /** Cliente: el anfitrión cuenta una jugada. Se anota y se verifica la tirada que gastó. */
  async on_move(m) {
    if (this.isHost || !this.shared || this.degradedAt) return;
    if (m.setup) this.log = { v: LOG_VERSION, opts: clone(m.setup), setup: m.d ? [...m.d.vs] : [], moves: [] };
    else if (this.log) this.log.moves.push({ a: clone(m.a), r: m.d ? [...m.d.vs] : [] });
    else return;
    if (m.d) {
      try {
        this.shared.mirror(m.d);
        const mine = this.order.indexOf(this.mySeat);
        if (m.d.reveals[mine] !== this.chain.reveal(m.d.k)) throw new Error('el anfitrión usó una revelación mía que no es la que mandé');
      } catch (e) { this.say({ k: 'bad', why: `tirada ${m.d.k}: ${e.message}` }); this.tampered = true; }
    }
    if (m.a) for (const hd of this.hds) if (hd.active) { const why = hd.verify(m.a); if (why) this.say({ k: 'bad', why: 'una carta jugada: ' + why }); }
  }

  /** Este navegador pasó a ser el anfitrión (se fue el anterior): sigue la mesa con lo que fue viendo; la cadena del que se fue se recupera. */
  becameHost(oldHostSeat) {
    if (this.shared && oldHostSeat != null && oldHostSeat !== this.mySeat) this.gone.add(oldHostSeat);
    // las cartas de los bots (y del que se fue) las sabía el anfitrión anterior: se vuelven a repartir a este
    for (const hd of this.hds) if (hd.active) this.q = this.q.then(() => hd.sync(this.getState())).catch(() => { });
  }

  // ───────────── si alguien se va: Shamir ─────────────
  /** Anfitrión: reconstruye la cadena de `seat` con las partes de todos los demás y sigue con ella. Tira si no se puede. */
  async recoverSeat(seat, why = 'se fue') {
    if (this.recovered.has(seat)) return;
    if (this.recovering.has(seat)) return this.recovering.get(seat);
    const p = (async () => {
      if (!this.recovery) { this.degrade(`${this.nameOf(seat)} ${why} y no hay respaldo para seguir con el azar compartido`); throw new Error('sin respaldo'); }
      const holders = this.order.filter(s => s !== seat), mine = this.held.get(seat), shares = [];
      const ask = holders.filter(s => s !== this.mySeat);
      // se pide a cada uno y se vuelve a pedir mientras falte: justo después de una migración los demás todavía se están
      // reconectando al anfitrión nuevo y el primer pedido se puede perder
      const has = () => ask.every(s => this.shareBox.has(seat + ':' + s)), t0 = Date.now(), limit = this.askMs + this.regroupMs;
      while (!has() && Date.now() - t0 < limit) {
        this.net.sendToSeats({ t: 'sr-needshare', for: seat }, ask.filter(s => !this.shareBox.has(seat + ':' + s)));
        await this.until(has, Math.min(1500, this.askMs));
      }
      for (const h of holders) {
        const sh = h === this.mySeat ? mine?.share : this.shareBox.get(seat + ':' + h), c = this.commits[seat]?.[h];
        if (sh && c && commitShare(seat, h, sh) === c) shares.push(sh);
      }
      const r = recover(shares, this.t, { check: h => this.verifyChain(seat, h) });
      if (!r.ok) { this.degrade(`no se pudo recuperar el azar de ${this.nameOf(seat)}: ${r.why}`); throw new Error(r.why); }
      this.recovered.set(seat, new HashChain(this.len, fromHex(r.secret)));
      this.send({ t: 'sr-recovered', for: seat, secret: r.secret });
      this.say({ k: 'recovered', seat, name: this.nameOf(seat), why });
    })();
    this.recovering.set(seat, p);
    try { await p; } finally { this.recovering.delete(seat); }
  }
  /** Cliente: el anfitrión pide mi parte de la cadena de alguien que se fue. Solo la doy si la sala ya lo marca desconectado. */
  async on_needshare(m) {
    if (this.isHost || !this.held.has(m.for)) return;
    if (this.net.lobby[m.for]?.online !== false) return; // no se la doy a un anfitrión que dice que alguien se fue si la sala lo ve conectado
    this.toHost({ t: 'sr-share', for: m.for, share: this.held.get(m.for).share });
  }
  async on_share(m, seat) { if (this.isHost && this.order.includes(seat)) { this.shareBox.set(m.for + ':' + seat, m.share); this.poke(); } }
  async on_recovered(m) {
    if (this.isHost || !this.shared || typeof m.secret !== 'string' || this.recovered.has(m.for)) return;
    if (!this.verifyChain(m.for, m.secret)) return this.say({ k: 'bad', why: 'el anfitrión dice haber recuperado la cadena de ' + this.nameOf(m.for) + ' pero no encaja con su ancla' });
    this.recovered.set(m.for, new HashChain(this.len, fromHex(m.secret)));
    this.say({ k: 'recovered', seat: m.for, name: this.nameOf(m.for) });
  }

  // ───────────── cuando ya no hay respaldo ─────────────
  degrade(why) {
    if (this.degradedAt) return;
    this.degradedAt = { moves: this.log?.moves.length ?? 0, why };
    if (this.isHost) this.send({ t: 'sr-degraded', why, moves: this.degradedAt.moves });
    this.say({ k: 'degraded', why });
    for (const hd of this.hds) hd.fallback();
  }
  async on_degraded(m) { if (!this.isHost && !this.degradedAt) { this.degradedAt = { moves: m.moves, why: m.why }; this.say({ k: 'degraded', why: m.why }); } }

  // ───────────── auditoría ─────────────
  nameOf(seat) { return this.net.lobby[seat]?.name ?? 'el jugador ' + seat; }
  /** Anfitrión: la partida terminó (se la cuenta a todos para que auditen) y audita la suya. */
  finish() { if (this.ended || !this.shared) return; this.ended = true; if (this.isHost) this.send({ t: 'sr-end' }); for (const hd of this.hds) hd.shareSeed(); return this.audit(); }
  async on_end() { if (!this.isHost) { for (const hd of this.hds) hd.shareSeed(); return this.audit(); } }
  /** Audita lo que esta compu tiene: tiradas, registro y resultado final. Avisa con say({k:'audit'}) y devuelve el informe. */
  audit() {
    if (!this.shared || !this.log) return null;
    const deg = this.degradedAt?.moves, log = deg == null ? this.log : { ...this.log, moves: this.log.moves.slice(0, deg) };
    const draws = deg == null ? this.shared.draws : this.shared.draws.slice(0, log.moves.filter(m => m.r.length).length + (log.setup.length ? 1 : 0));
    const finalCheck = deg == null ? st => {
      const mine = this.getState(); if (!mine) return null;
      const pick = s => JSON.stringify(this.game.result(s).ranking.map(r => [r.seat, r.points]));
      return pick(st) === pick(mine) ? null : 'el resultado del registro no es el que se mostró en la partida';
    } : undefined;
    const rep = auditGame({ game: this.game, log, anchors: this.anchorList(), draws, finalCheck });
    const out = { ...rep, partial: deg != null, rounds: draws.length, fp: this.fp };
    this.say({ k: 'audit', ...out });
    return out;
  }
}
