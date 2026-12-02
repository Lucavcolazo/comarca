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
import { initialDeck, pass1, pass2, lockOpener, openCard, validDeck, auditDeck } from './mental.js';
import { toHex } from '../hash.js';

export class HiddenDeck {
  constructor(room, plugin) {
    this.room = room; this.plugin = plugin; this.reset();
  }
  reset() {
    Object.assign(this, { active: false, n: 0, deck: null, passes: null, types: null, known: {}, keys: {}, given: new Set(), mine: { 1: null, 2: null }, replies: new Map(), dealing: new Set(), seeds: {}, unmasked: new Map(), audited: false });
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
      if (s === this.me) cur = (pass === 1 ? pass1 : pass2)(this.seedOf(s), cur);
      else {
        this.net.sendToSeats({ t: 'md-p', pass, deck: cur, n }, [s]);
        const key = pass + ':' + s;
        if (!(await this.room.until(() => this.replies.has(key), this.room.setupMs * 2))) throw new Error('alguien no mezcló a tiempo');
        cur = this.replies.get(key);
        if (!validDeck(cur, n)) throw new Error('un mazo mezclado vino mal formado');
      }
      passes['p' + pass].push(cur);
    }
    this.deck = cur; this.passes = passes; this.active = true;
    this.room.send({ t: 'md-deck', n, passes, deck: cur });
  }
  async on_p(m) {
    if (this.isHost || !this.room.chain || ![1, 2].includes(m.pass) || this.mine[m.pass] || !validDeck(m.deck, m.n)) return;
    const out = (m.pass === 1 ? pass1 : pass2)(this.seedOf(this.me), m.deck);
    this.mine[m.pass] = { in: JSON.stringify(m.deck), out: JSON.stringify(out) };
    this.room.toHost({ t: 'md-pr', pass: m.pass, deck: out });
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
      else this.net.sendToSeats({ t: 'md-need', j, to: owner }, [s]);
    }
    if (this.managed(owner)) this.tryOpen(j, owner);
  }
  /** Anfitrión: una llave que tiene él (la suya o la de alguien recuperado): la anota o se la manda al dueño por su canal. */
  async hostKey(j, owner, s) {
    const key = lockOpener(this.seedOf(s), j);
    if (this.managed(owner)) { (this.keys[j] ||= {})[s] = key; return; }
    const box = await (await this.room.channel(owner)).seal({ j, key });
    this.net.sendToSeats({ t: 'md-key', j, to: owner, rcpt: owner, from: s, via: this.me, box }, [owner]);
  }
  /** Cliente: me piden la llave de mi candado de j para su dueño. Solo si el estado público dice que es de otro. */
  async on_need(m) {
    if (this.isHost || !this.active || !this.room.chain) return;
    const st = this.room.getState(), owner = st && this.plugin.owners(st).get(m.j);
    if (owner !== m.to || owner === this.me) return;
    const rcpt = this.managed(owner) ? this.net.hostSeat : owner;
    if (this.given.has(m.j + '>' + rcpt)) return;
    this.given.add(m.j + '>' + rcpt);
    const box = await (await this.room.channel(rcpt)).seal({ j: m.j, key: lockOpener(this.seedOf(this.me), m.j) });
    this.room.toHost({ t: 'md-key', j: m.j, to: owner, rcpt, from: this.me, box });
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
    const ks = this.order.map(s => this.keys[j]?.[s] ?? (s === owner && this.seedOf(s) ? lockOpener(this.seedOf(s), j) : null));
    if (ks.some(k => k == null)) return;
    const i = openCard(this.deck, j, ks, this.n);
    if (i < 0) return this.say({ k: 'bad', why: 'alguna llave de una carta no abre: alguien mandó una llave falsa' });
    this.known[j] = this.types[i]; (this.keys[j] ||= {}); this.order.forEach((s, x) => (this.keys[j][s] = ks[x]));
    // si es de alguien que volvió sin su secreto, se la cuento (el anfitrión ya la sabe)
    if (this.isHost && owner !== this.me && this.room.recovered.has(owner) && this.net.lobby[owner]?.online !== false) this.net.sendToSeats({ t: 'md-priv', cards: { [j]: this.known[j] } }, [owner]);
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
    const keys = this.order.map(s => this.keys[j]?.[s] ?? (this.seedOf(s) ? lockOpener(this.seedOf(s), j) : null));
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
    if (mi >= 0 && this.seedOf(this.me) && a.keys[mi] !== lockOpener(this.seedOf(this.me), r.j)) return 'la jugada trae una llave mía que no es la mía';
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
    this.net.sendToSeats({ t: 'md-unmask' }, ask);
    await this.room.until(() => ask.every(s => this.unmasked.has(s)), 2500);
    const known = { ...this.known }; for (const v of this.unmasked.values()) Object.assign(known, v);
    this.room.onDeckFallback?.(known);
  }
  async on_unmask(m, seat) {
    if (this.isHost) { if (this.order.includes(seat)) { this.unmasked.set(seat, m.cards || {}); this.room.poke(); } return; }
    this.active = false;
    const st = this.room.getState(), mineJ = st ? [...this.plugin.owners(st)].filter(([, s]) => s === this.me).map(([j]) => j) : [];
    this.room.toHost({ t: 'md-unmask', cards: Object.fromEntries(mineJ.filter(j => this.known[j]).map(j => [j, this.known[j]])) });
  }

  // ───────────── al terminar: todos muestran su secreto y se repiten las mezclas ─────────────
  shareSeed() {
    if (!this.deck || !this.room.chain) return;
    const seed = this.seedOf(this.me); this.seeds[this.me] = seed;
    if (this.isHost) { for (const [s] of this.room.recovered) this.seeds[s] = this.seedOf(s); this.net.sendToSeats({ t: 'md-seed', seeds: this.seeds }, this.room.others()); this.tryAudit(); }
    else this.room.toHost({ t: 'md-seed', seeds: { [this.me]: seed } });
  }
  async on_seed(m, seat) {
    if (!m.seeds || typeof m.seeds !== 'object') return;
    if (this.isHost) {
      if (typeof m.seeds[seat] === 'string' && this.room.verifyChain(seat, m.seeds[seat])) this.seeds[seat] = m.seeds[seat];
      this.net.sendToSeats({ t: 'md-seed', seeds: this.seeds }, this.room.others());
    } else for (const [s, x] of Object.entries(m.seeds)) if (typeof x === 'string' && this.room.verifyChain(+s, x)) this.seeds[s] = x;
    this.tryAudit();
  }
  tryAudit() {
    if (this.audited || !this.deck || !this.order.every(s => typeof this.seeds[s] === 'string')) return;
    this.audited = true;
    const r = auditDeck({ n: this.n, order: this.order, seeds: this.seeds, passes: this.passes, deck: this.deck });
    let why = r.ok ? null : r.why + (r.culprit != null ? ` (${this.room.nameOf(r.culprit)})` : '');
    // cada carta que se mostró en la partida es la que de verdad había en esa posición
    if (r.ok) for (const mv of this.room.log?.moves || []) { const x = this.plugin.reveal(mv.a); if (x && this.types?.[r.cards[x.j]] !== x.k) { why = 'se jugó una carta que no era la de esa posición'; break; } }
    this.say({ k: 'deckaudit', ok: !why, why });
  }
}
