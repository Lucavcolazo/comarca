// core/crypto/hiddendeck.js — el mazo oculto de core/crypto/mental.js puesto sobre la sala (lo usa core/crypto/room.js).
//
// Qué hace cada compu:
//   · Al empezar, el anfitrión pasa el mazo por cada persona dos veces (mezcla y candados) y le cuenta a todos cómo quedó cada paso.
//     Cada una comprueba que se usó lo que ella devolvió.
//   · Cuando alguien recibe una carta (la posición j queda en su mano en el estado público), cada una de las demás le manda, por su
//     canal privado, la llave de SU candado de j. El dueño junta todas, abre la carta y la anota en `known`. Nadie más la ve.
//     Las llaves se dan solo para posiciones que el estado público pone en la mano de otro: pedir llaves de más no sirve.
//   · Si el dueño es un bot o alguien que se fue (los maneja el anfitrión), las llaves van al anfitrión: esas cartas las ve él.
//   · Para jugar la carta, la jugada lleva todas las llaves de esa posición: cualquiera comprueba qué carta es, y cada persona
//     comprueba que su propia llave es la verdadera.
//   · Al terminar, cada persona muestra su secreto y cualquiera repite las dos pasadas (auditDeck).
// El juego dice (plugin): types(logOpts) → qué carta es cada número; owners(estado) → Map posición → asiento; reveal(jugada) → {j,k}.
//
// Cartas tapadas (opcional: plugin.tokens): cartas de la mano que solo su dueño sabe qué son (en La Isla, después de un robo del
// bandido). Cada una es un compromiso que publica quien la tapó; el nonce sale de su secreto, así que quien la tapó (o quien recupere
// su secreto por Shamir) sabe abrirla. Quien la tapó se la abre en privado a quien la tenga ahora (o al anfitrión, si es un bot o
// alguien que se fue). El dueño la destapa al usarla. Al terminar, con los secretos de todos, se audita cada carta tapada.
//   plugin.tokens(estado) → [{ id, c, mk, owner }] · plugin.tokCommit(id, r, n) → compromiso · plugin.kinds → los valores posibles
import { initialDeck, pass1, pass2, lockOpener, openCard, validDeck, auditDeck } from './mental.js';
import { toHex, sha256Hex } from '../hash.js';
import { replayer } from '../rng.js';

// Varios mazos en una misma sala (Nébula: descubrimientos y reputación): cada uno con su `tag`. Sus claves salen del secreto de cada
// persona mezclado con el tag (si no, la llave de la posición j de un mazo abriría la posición j del otro) y sus mensajes llevan su
// propio prefijo. Sin tag (La Isla) todo queda como siempre.
export class HiddenDeck {
  constructor(room, plugin, { tag = null, prefix = 'md' } = {}) {
    this.room = room; this.plugin = plugin; this.tag = tag; this.prefix = prefix; this.reset();
  }
  /** Tipo de mensaje de este mazo (md-key, o mdrep-key para el mazo rep). */
  m(t) { return this.prefix + '-' + t; }
  /** De qué se sacan las claves de este mazo para un asiento (su secreto, con el tag del mazo). */
  kseed(seat) { const s = this.seedOf(seat); return this.tagged(s); }
  tagged(s) { return s && this.tag ? sha256Hex(`comarca/mazo|${this.tag}|${s}`) : s; }
  reset() {
    Object.assign(this, { active: false, n: 0, deck: null, passes: null, types: null, known: {}, keys: {}, given: new Set(), mine: { 1: null, 2: null }, replies: new Map(), dealing: new Set(), seeds: {}, unmasked: new Map(), audited: false, tok: {}, tokSent: new Set() });
  }
  get net() { return this.room.net; }
  get me() { return this.room.mySeat; }
  get isHost() { return this.room.isHost; }
  get order() { return this.room.order; }
  seedOf(seat) {
    if (seat === this.me && this.room.chain) return toHex(this.room.chain.x[this.room.len]);
    const r = this.room.recovered.get(seat); return r ? toHex(r.x[this.room.len]) : null;
  }
  typesNow() { return (this.types ||= this.room.log ? this.plugin.types(this.room.log.opts) : null); }
  /** ¿A este asiento lo maneja el anfitrión? (bots, gente que se fue o que volvió sin su secreto, y el anfitrión mismo) */
  managed(seat) {
    const p = this.net.lobby[seat];
    return !!(p?.bot || p?.online === false || this.room.recovered.has(seat) || seat === (this.isHost ? this.me : this.net.hostSeat));
  }
  say(e) { this.room.say(e); }

  // ───────────── armado (anfitrión) ─────────────
  async setup(n) {
    this.reset(); this.n = n;
    let cur = initialDeck(n); const passes = { p1: [], p2: [] };
    for (const pass of [1, 2]) for (const s of this.order) {
      if (s === this.me) cur = (pass === 1 ? pass1 : pass2)(this.kseed(s), cur);
      else {
        this.net.sendToSeats({ t: this.m('p'), pass, deck: cur, n }, [s]);
        const key = pass + ':' + s;
        if (!(await this.room.until(() => this.replies.has(key), this.room.setupMs * 2))) throw new Error('alguien no mezcló a tiempo');
        cur = this.replies.get(key);
        if (!validDeck(cur, n)) throw new Error('un mazo mezclado vino mal formado');
      }
      passes['p' + pass].push(cur);
    }
    this.deck = cur; this.passes = passes; this.active = true;
    this.room.send({ t: this.m('deck'), n, passes, deck: cur });
  }
  async on_p(m) {
    if (this.isHost || !this.room.chain || ![1, 2].includes(m.pass) || this.mine[m.pass] || !validDeck(m.deck, m.n)) return;
    const out = (m.pass === 1 ? pass1 : pass2)(this.kseed(this.me), m.deck);
    this.mine[m.pass] = { in: JSON.stringify(m.deck), out: JSON.stringify(out) };
    this.room.toHost({ t: this.m('pr'), pass: m.pass, deck: out });
  }
  async on_pr(m, seat) { if (this.isHost && this.order.includes(seat)) { this.replies.set(m.pass + ':' + seat, m.deck); this.room.poke(); } }
  /** Cliente: cómo quedó el mazo. Compruebo que mis dos pasos se usaron tal cual. */
  async on_deck(m) {
    if (this.isHost || !this.room.chain) return;
    const i = this.order.indexOf(this.me), n = m.n;
    if (!validDeck(m.deck, n) || !m.passes?.p1 || !m.passes?.p2) return this.say({ k: 'bad', why: 'el mazo oculto llegó mal formado' });
    for (const pass of [1, 2]) {
      const list = m.passes['p' + pass], before = pass === 1 ? (i ? list[i - 1] : initialDeck(n)) : (i ? list[i - 1] : m.passes.p1.at(-1));
      if (!this.mine[pass] || JSON.stringify(before) !== this.mine[pass].in || JSON.stringify(list[i]) !== this.mine[pass].out)
        return this.say({ k: 'bad', why: 'el anfitrión no usó el mazo que yo mezclé' });
    }
    if (JSON.stringify(m.passes.p2.at(-1)) !== JSON.stringify(m.deck)) return this.say({ k: 'bad', why: 'el mazo final no es el que salió de las mezclas' });
    Object.assign(this, { n, deck: m.deck, passes: m.passes, active: true });
  }

  // ───────────── repartir: las llaves de cada posición van a su dueño ─────────────
  /** Anfitrión, después de cada jugada: reparte lo que haya quedado en una mano y todavía no se repartió (o se perdió). */
  sync(state) {
    if (!this.isHost || !this.active || !state) return;
    for (const [j, owner] of this.plugin.owners(state)) {
      const toHost = this.managed(owner);
      if (toHost && this.known[j] != null) continue;
      const mark = j + '>' + (toHost ? 'h' + this.me : owner);
      if (this.dealing.has(mark)) continue;
      this.dealing.add(mark);
      this.deal(j, owner).catch(e => { if (!this.room.degradedAt) this.say({ k: 'bad', why: 'no se pudo repartir una carta: ' + (e.message || e) }); });
    }
  }
  async deal(j, owner) {
    // si el dueño es una persona que se fue, su propia llave sale de su secreto recuperado
    const gone = s => this.room.gone.has(s) || this.net.lobby[s]?.online === false;
    if (this.order.includes(owner) && owner !== this.me && gone(owner) && !this.room.recovered.has(owner)) await this.room.recoverSeat(owner, 'se fue');
    for (const s of this.order) {
      if (s === owner) continue;
      const away = this.room.gone.has(s) || this.net.lobby[s]?.online === false;
      if (away && !this.room.recovered.has(s)) await this.room.recoverSeat(s, 'se fue'); // sus llaves salen de su secreto recuperado
      if (s === this.me || this.room.recovered.has(s)) await this.hostKey(j, owner, s);
      else this.net.sendToSeats({ t: this.m('need'), j, to: owner }, [s]);
    }
    if (this.managed(owner)) this.tryOpen(j, owner);
  }
  /** Anfitrión: una llave que tiene él (la suya o la de alguien recuperado): la anota o se la manda al dueño por su canal. */
  async hostKey(j, owner, s) {
    const key = lockOpener(this.kseed(s), j);
    if (this.managed(owner)) { (this.keys[j] ||= {})[s] = key; return; }
    const box = await (await this.room.channel(owner)).seal({ j, key });
    this.net.sendToSeats({ t: this.m('key'), j, to: owner, rcpt: owner, from: s, via: this.me, box }, [owner]);
  }
  /** Cliente: me piden la llave de mi candado de j para su dueño. Solo si el estado público dice que es de otro. */
  async on_need(m) {
    if (this.isHost || !this.active || !this.room.chain) return;
    const st = this.room.getState(), owner = st && this.plugin.owners(st).get(m.j);
    if (owner !== m.to || owner === this.me) return;
    const rcpt = this.managed(owner) ? this.net.hostSeat : owner;
    if (this.given.has(m.j + '>' + rcpt)) return;
    this.given.add(m.j + '>' + rcpt);
    const box = await (await this.room.channel(rcpt)).seal({ j: m.j, key: lockOpener(this.kseed(this.me), m.j) });
    this.room.toHost({ t: this.m('key'), j: m.j, to: owner, rcpt, from: this.me, box });
  }
  async on_key(m, seat) {
    if (this.isHost && seat !== this.me) { // llega de un cliente: o es para mí, o la paso (el anfitrión solo ve texto cifrado)
      if (m.from !== seat) return;
      if (m.rcpt !== this.me) return this.net.sendToSeats(m, [m.rcpt]);
    } else if (m.rcpt !== this.me) return;
    const got = await (await this.room.channel(m.via ?? m.from)).open(m.box);
    if (got.j !== m.j) return;
    (this.keys[m.j] ||= {})[m.from] = got.key;
    this.tryOpen(m.j, m.to);
  }
  /** Con todas las llaves de j, abre la carta. */
  tryOpen(j, owner) {
    if (this.known[j] != null || !this.typesNow()) return;
    const ks = this.order.map(s => this.keys[j]?.[s] ?? (s === owner && this.kseed(s) ? lockOpener(this.kseed(s), j) : null));
    if (ks.some(k => k == null)) return;
    const i = openCard(this.deck, j, ks, this.n);
    if (i < 0) return this.say({ k: 'bad', why: 'alguna llave de una carta no abre: alguien mandó una llave falsa' });
    this.known[j] = this.types[i]; (this.keys[j] ||= {}); this.order.forEach((s, x) => (this.keys[j][s] = ks[x]));
    // si es de alguien que volvió sin su secreto, se la cuento (el anfitrión ya la sabe)
    if (this.isHost && owner !== this.me && this.room.recovered.has(owner) && this.net.lobby[owner]?.online !== false) this.net.sendToSeats({ t: this.m('priv'), cards: { [j]: this.known[j] } }, [owner]);
    this.room.onDeckChange?.();
  }
  async on_priv(m) { if (!this.isHost && m.cards) { Object.assign(this.known, m.cards); this.room.onDeckChange?.(); } }

  // ───────────── jugar una carta: la jugada lleva las llaves ─────────────
  /** Agrega a una jugada que muestra una carta (de `seat`) su posición y las llaves. Devuelve la jugada o null si no se puede. */
  attach(seat, a, state) {
    if (!this.active || !state?.mental) return a;
    const reveal = this.plugin.reveal({ ...a, j: a.j ?? -1 });
    if (!reveal) return a;
    let j = a.j;
    if (j == null) { // jugar "un caballero": se elige una posición mía que sea un caballero y se pueda jugar
      const mineJ = [...this.plugin.owners(state)].filter(([, s]) => s === seat).map(([x]) => x);
      j = this.plugin.pick(state, seat, mineJ.filter(x => this.known[x] === reveal.k));
    }
    if (j == null || this.known[j] !== reveal.k) return null;
    const keys = this.order.map(s => this.keys[j]?.[s] ?? (this.kseed(s) ? lockOpener(this.kseed(s), j) : null));
    if (keys.some(k => k == null)) return null;
    return { ...a, j, keys };
  }
  /** Comprueba las llaves de una jugada que muestra una carta. Devuelve null si está bien o el motivo. */
  verify(a) {
    if (!this.active) return null;
    const r = this.plugin.reveal(a); if (!r) return null;
    if (!this.typesNow()) return 'no se sabe qué cartas hay en el mazo';
    const i = openCard(this.deck, r.j, a.keys, this.n);
    if (i < 0 || this.types[i] !== r.k) return 'las llaves no abren esa carta';
    const mi = this.order.indexOf(this.me);
    if (mi >= 0 && this.kseed(this.me) && a.keys[mi] !== lockOpener(this.kseed(this.me), r.j)) return 'la jugada trae una llave mía que no es la mía';
    this.known[r.j] = r.k;
    return null;
  }

  // ───────────── cuando ya no se puede seguir con el mazo oculto ─────────────
  /** Anfitrión: se cae el respaldo. Pide a cada persona lo que sabe de sus cartas y se lo pasa al juego para seguir con el mazo de siempre. */
  async fallback() {
    if (!this.active) return;
    this.active = false;
    if (!this.isHost) return;
    const ask = this.order.filter(s => s !== this.me && this.net.lobby[s]?.online !== false);
    this.net.sendToSeats({ t: this.m('unmask') }, ask);
    await this.room.until(() => ask.every(s => this.unmasked.has(s)), 2500);
    const known = { ...this.known, tok: Object.fromEntries(Object.entries(this.tok).map(([id, o]) => [id, o.r])) };
    for (const v of this.unmasked.values()) { const { tok, ...cards } = v; Object.assign(known, cards); Object.assign(known.tok, tok || {}); }
    this.room.onDeckFallback?.(known, this.tag);
  }
  async on_unmask(m, seat) {
    if (this.isHost) { if (this.order.includes(seat)) { this.unmasked.set(seat, m.cards || {}); this.room.poke(); } return; }
    this.active = false;
    const st = this.room.getState(), mineJ = st ? [...this.plugin.owners(st)].filter(([, s]) => s === this.me).map(([j]) => j) : [];
    const tok = {}; if (st && this.plugin.tokens) for (const t of this.plugin.tokens(st)) if (t.owner === this.me && this.tok[t.id]) tok[t.id] = this.tok[t.id].r;
    this.room.toHost({ t: this.m('unmask'), cards: { ...Object.fromEntries(mineJ.filter(j => this.known[j]).map(j => [j, this.known[j]])), tok } });
  }

  // ───────────── cartas tapadas ─────────────
  nonce(seat, id) { const seed = this.seedOf(seat); return seed ? sha256Hex(`comarca/tapada|${seed}|${id}`) : null; }
  /** Abre una carta tapada que hizo `t.mk`, si tengo su secreto (el mío, o el de alguien recuperado). */
  deriveTok(t) {
    const n = this.nonce(t.mk, t.id); if (!n) return null;
    const r = this.plugin.kinds.find(k => this.plugin.tokCommit(t.id, k, n) === t.c);
    return r ? { r, n } : null;
  }
  /** ¿Puedo abrir las cartas que tapó este asiento? (las mías; el anfitrión, también las de los recuperados) */
  canMake(seat) { return seat === this.me ? !!this.room.chain : this.isHost && this.room.recovered.has(seat); }
  /**
   * Tapa la mano de `seat` (la víctima del bandido): `cards` son sus cartas a la vista. Devuelve { commits, mk } para la jugada.
   * El orden lo elige la víctima al azar (con el azar de su compu); los ids son los que les va a dar el estado.
   * Para un bot (o alguien que se fue) tapa el anfitrión, con su secreto o con el recuperado de esa persona.
   */
  cover(state, seat, cards) {
    const mk = this.isHost && seat !== this.me && this.room.recovered.has(seat) ? seat : this.me;
    const list = cards.slice(); for (let i = list.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [list[i], list[j]] = [list[j], list[i]]; }
    const base = state.tokSeq || 0;
    const commits = list.map((r, i) => { const id = base + 1 + i, n = this.nonce(mk, id); this.tok[id] = { r, n }; return this.plugin.tokCommit(id, r, n); });
    return { commits, mk };
  }
  /** Después de cada estado: las cartas que tapé (o que puedo abrir) se las abro en privado a quien las tiene ahora. */
  syncTokens(state) {
    if (!this.active || !this.plugin.tokens || !state?.mental) return;
    for (const t of this.plugin.tokens(state)) {
      if (this.tok[t.id] && this.plugin.tokCommit(t.id, this.tok[t.id].r, this.tok[t.id].n) !== t.c) delete this.tok[t.id];
      if (!this.canMake(t.mk)) continue;
      const rcpt = this.managed(t.owner) ? (this.isHost ? this.me : this.net.hostSeat) : t.owner;
      if (rcpt === this.me) { if (!this.tok[t.id]) { const o = this.deriveTok(t); if (o) { this.tok[t.id] = o; this.room.onDeckChange?.(); } } continue; }
      const mark = t.id + '>' + rcpt; if (this.tokSent.has(mark)) continue;
      const o = this.tok[t.id] || this.deriveTok(t); if (!o) continue;
      this.tokSent.add(mark);
      (async () => { const box = await (await this.room.channel(rcpt)).seal({ id: t.id, ...o }); const m = { t: this.m('tok'), id: t.id, rcpt, from: this.me, box }; if (this.isHost) this.net.sendToSeats(m, [rcpt]); else this.room.toHost(m); })()
        .catch(() => this.tokSent.delete(mark));
    }
  }
  async on_tok(m, seat) {
    if (this.isHost && seat !== this.me) { if (m.from !== seat) return; if (m.rcpt !== this.me) return this.net.sendToSeats(m, [m.rcpt]); }
    else if (m.rcpt !== this.me) return;
    const o = await (await this.room.channel(m.from)).open(m.box);
    const st = this.room.getState(), t = st && this.plugin.tokens(st).find(x => x.id === m.id);
    if (!t) return;
    if (o.id !== m.id || this.plugin.tokCommit(t.id, o.r, o.n) !== t.c) return this.say({ k: 'bad', why: 'me pasaron una carta robada que no coincide con la que estaba tapada' });
    this.tok[t.id] = { r: o.r, n: o.n }; this.room.onDeckChange?.();
  }
  /** Las cartas tapadas de `seat` que hay que destapar para pagar `cost` ({recurso: cantidad}), o null si no las sé. */
  revealFor(state, seat, cost) {
    const p = state.players[seat], mine = (this.plugin.tokens?.(state) || []).filter(t => t.owner === seat), out = [];
    for (const [r, k] of Object.entries(cost || {})) {
      let need = k - (p.res[r] || 0);
      for (const t of mine) { if (need <= 0) break; if (this.tok[t.id]?.r === r && !out.some(o => o.id === t.id)) { out.push({ id: t.id, ...this.tok[t.id] }); need--; } }
      if (need > 0) return null;
    }
    return out;
  }
  /** Cuántas cartas de cada recurso tiene `seat` de verdad (a la vista + tapadas que sé abrir) y cuántas tapadas no sé. */
  handOf(state, seat) {
    const res = { ...state.players[seat].res }; let unknown = 0;
    for (const t of this.plugin.tokens?.(state) || []) if (t.owner === seat) { if (this.tok[t.id]) res[this.tok[t.id].r]++; else unknown++; }
    return { res, unknown };
  }
  /** Al terminar: con los secretos de todos, cada mano tapada era la que había y cada monopolio mostró todo. Devuelve el problema o null. */
  auditTokens() {
    const log = this.room.log; if (!this.plugin.tokens || !log?.opts?.opts?.mental) return null;
    const seeds = this.seeds, game = this.room.game;
    const open = t => { const seed = seeds[t.mk]; if (!seed) return null; const n = sha256Hex(`comarca/tapada|${seed}|${t.id}`); return this.plugin.kinds.find(k => this.plugin.tokCommit(t.id, k, n) === t.c) ?? null; };
    try {
      let st = game.newGame(log.opts.opts, log.opts.players, replayer(log.setup));
      for (const mv of log.moves) {
        const before = st; st = game.applyAction(st, mv.a, replayer(mv.r));
        if (mv.a.type === 'handCommit') {
          const v = before.players[mv.a.by], want = this.plugin.kinds.flatMap(k => Array(v.res[k] || 0).fill(k)).sort().join();
          const old = new Set(this.plugin.tokens(before).map(t => t.id)), got = this.plugin.tokens(st).filter(t => !old.has(t.id)).map(open);
          if (got.some(x => x == null) || got.sort().join() !== want) return `${this.room.nameOf(mv.a.by)} tapó una mano que no era la suya`;
        }
        if (mv.a.type === 'monoReveal' && this.plugin.tokens(st).some(t => t.owner === mv.a.by && open(t) === before.wait.r)) return `${this.room.nameOf(mv.a.by)} escondió cartas en un monopolio`;
      }
    } catch (e) { return 'no se pudo repetir la partida para auditar las cartas tapadas: ' + (e.message || e); }
    return null;
  }


  // ───────────── al terminar: todos muestran su secreto y se repiten las mezclas ─────────────
  shareSeed() {
    if (!this.deck || !this.room.chain) return;
    const seed = this.seedOf(this.me); this.seeds[this.me] = seed;
    if (this.isHost) { for (const [s] of this.room.recovered) this.seeds[s] = this.seedOf(s); this.net.sendToSeats({ t: this.m('seed'), seeds: this.seeds }, this.room.others()); this.tryAudit(); }
    else this.room.toHost({ t: this.m('seed'), seeds: { [this.me]: seed } });
  }
  async on_seed(m, seat) {
    if (!m.seeds || typeof m.seeds !== 'object') return;
    if (this.isHost) {
      if (typeof m.seeds[seat] === 'string' && this.room.verifyChain(seat, m.seeds[seat])) this.seeds[seat] = m.seeds[seat];
      this.net.sendToSeats({ t: this.m('seed'), seeds: this.seeds }, this.room.others());
    } else for (const [s, x] of Object.entries(m.seeds)) if (typeof x === 'string' && this.room.verifyChain(+s, x)) this.seeds[s] = x;
    this.tryAudit();
  }
  tryAudit() {
    if (this.audited || !this.deck || !this.order.every(s => typeof this.seeds[s] === 'string')) return;
    this.audited = true;
    const r = auditDeck({ n: this.n, order: this.order, seeds: Object.fromEntries(Object.entries(this.seeds).map(([k, x]) => [k, this.tagged(x)])), passes: this.passes, deck: this.deck });
    let why = r.ok ? null : r.why + (r.culprit != null ? ` (${this.room.nameOf(r.culprit)})` : '');
    // cada carta que se mostró en la partida es la que de verdad había en esa posición
    if (r.ok) for (const mv of this.room.log?.moves || []) { const x = this.plugin.reveal(mv.a); if (x && this.types?.[r.cards[x.j]] !== x.k) { why = 'se jugó una carta que no era la de esa posición'; break; } }
    if (!why) why = this.auditTokens();
    this.say({ k: 'deckaudit', ok: !why, why, deck: this.tag });
  }
}
