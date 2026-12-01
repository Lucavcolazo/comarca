// core/crypto/chain.js — azar compartido: nadie lo elige solo y nadie puede torcerlo a su favor (salvo abandonando).
//
// Cada jugador arma una cadena de hashes x_L → x_{L-1} = H(x_L) → … → x_0 y publica solo el ancla x_0 (comprometiéndose a toda la cadena).
// Para la tirada k, todos revelan x_k. Cualquiera comprueba que H(x_k) es el valor anterior de ese jugador, así que nadie puede cambiar
// lo que revela una vez publicada el ancla (no hay otro x_k que encaje) ni calcularlo de antemano a partir de lo ya revelado.
// El azar de la tirada k es H(todas las revelaciones de k). Mientras al menos un jugador sea honesto, el resultado es impredecible.
// Límite conocido: el último en revelar puede negarse a hacerlo si no le conviene (abandono): ahí la partida se cancela (ver audit.js).
//
// Para convertir ese azar en un entero uniforme se usa muestreo con rechazo (sin el sesgo del módulo).
import { sha256, sha256Hex, concat, toHex, fromHex } from '../hash.js';
import { randomBytes } from './commit.js';

/** Cadena de un jugador (la guarda solo él). */
export class HashChain {
  constructor(length = 4096, secret = randomBytes(32)) {
    this.length = length; this.x = new Array(length + 1); this.x[length] = secret;
    for (let k = length; k > 0; k--) this.x[k - 1] = sha256(this.x[k]);
  }
  get anchor() { return toHex(this.x[0]); }
  /** Lo que revela para la tirada k (1 ≤ k ≤ length). */
  reveal(k) { if (!(k >= 1 && k <= this.length)) throw new Error('la cadena se acabó'); return toHex(this.x[k]); }
}

/** Lo que cada compu sabe de la cadena de un jugador: el ancla y la última revelación aceptada. */
export class ChainVerifier {
  constructor(anchorHex) { this.last = anchorHex; this.k = 0; }
  /** Acepta la revelación de la tirada `k` solo si es la siguiente y encadena con la anterior. */
  accept(k, valueHex) {
    if (k !== this.k + 1 || typeof valueHex !== 'string' || !/^[0-9a-f]{64}$/.test(valueHex)) return false;
    if (toHex(sha256(fromHex(valueHex))) !== this.last) return false;
    this.last = valueHex; this.k = k; return true;
  }
}

export class NeedDraw extends Error { constructor(k) { super('falta la tirada ' + k); this.k = k; } }
export class BadReveal extends Error { constructor(player, k) { super(`la revelación del jugador ${player} para la tirada ${k} no encaja con su ancla`); this.player = player; this.k = k; } }

/** Entero uniforme en [0, n) sacado de un hilo de bytes determinista (muestreo con rechazo: sin sesgo). */
export function intFromSeed(seedHex, n) {
  if (!(Number.isInteger(n) && n >= 1 && n <= 2 ** 32)) throw new Error('n inválido');
  if (n === 1) return 0;
  const limit = Math.floor(2 ** 32 / n) * n; // lo que pasa de acá se rechaza
  for (let block = 0; ; block++) {
    const h = sha256(concat(seedHex, '|' + block)), dv = new DataView(h.buffer);
    for (let w = 0; w < 8; w++) { const v = dv.getUint32(w * 4); if (v < limit) return v % n; }
  }
}

/** Semilla del entero número `i` de una tirada. */
export const drawSeed = (seed, i) => seed + '#' + i;
/** La semilla de una tirada: sale de las revelaciones de todos los jugadores, en orden de asiento. */
export const seedOf = (k, reveals) => sha256Hex(concat('comarca/draw|' + k + '|', ...reveals));

/**
 * El azar compartido tal como lo ve una compu: las anclas de todos y las revelaciones aceptadas hasta ahora.
 * `attempt(fn)` corre `fn(rng)` (por ejemplo, aplicar una jugada) con un rng que consume una tirada por cada entero; si falta una
 * revelación tira NeedDraw(k) para que quien lleva la partida la pida y reintente (las reglas son puras, reintentar es seguro).
 */
export class SharedRandom {
  constructor(anchors) {
    this.anchors = [...anchors]; this.verifiers = anchors.map(a => new ChainVerifier(a));
    this.accepted = 0;            // tiradas con todas las revelaciones ya verificadas
    this.pool = new Map();        // k → { reveals, seed }
    this.cursor = 1;              // próxima tirada a consumir
    this.draws = [];              // lo consumido: { k, n, v, reveals } — el registro que se audita
  }
  /** Suma las revelaciones de la tirada siguiente (una por jugador, en orden de asiento). Tira BadReveal con el culpable si alguna no encaja. */
  feed(k, reveals) {
    if (k !== this.accepted + 1) throw new Error(`se esperaba la tirada ${this.accepted + 1}`);
    const stage = this.verifiers.map(v => ({ last: v.last, k: v.k }));
    for (let i = 0; i < this.verifiers.length; i++) {
      if (!this.verifiers[i].accept(k, reveals[i])) { this.verifiers.forEach((v, j) => { v.last = stage[j].last; v.k = stage[j].k; }); throw new BadReveal(i, k); }
    }
    this.pool.set(k, { reveals: [...reveals], seed: seedOf(k, reveals) });
    this.accepted = k;
  }
  /**
   * Una jugada (o el armado de la partida) gasta UNA tirada compartida, la que toque, por muy larga que sea: de su semilla salen todos los
   * enteros que las reglas pidan, en orden (`int(n)` = intFromSeed(semilla#i, n)). Así tirar los dados, robar una carta o mezclar el mazo
   * entero cuestan una sola vuelta de revelaciones por la red. Si la jugada no pide azar, no gasta tirada.
   */
  /**
   * Para quien no lleva la partida pero la sigue de cerca: da por buena una tirada que gastó el anfitrión, verificándola entera
   * (que las revelaciones encadenen con las anclas y que cada entero sea el que sale de ellas). Tira si algo no cierra.
   */
  mirror(d) {
    if (!d || d.k !== this.cursor) throw new Error(`se esperaba la tirada ${this.cursor}`);
    if (this.accepted < d.k) this.feed(d.k, d.reveals);
    else if (JSON.stringify(this.pool.get(d.k).reveals) !== JSON.stringify(d.reveals)) throw new Error(`la tirada ${d.k} cambió de revelaciones`);
    const seed = this.pool.get(d.k).seed;
    if (!Array.isArray(d.ns) || !Array.isArray(d.vs) || d.ns.length !== d.vs.length) throw new Error(`la tirada ${d.k} está mal formada`);
    for (let j = 0; j < d.vs.length; j++) if (intFromSeed(drawSeed(seed, j), d.ns[j]) !== d.vs[j]) throw new Error(`la tirada ${d.k} no es la que sale de las revelaciones`);
    this.cursor = d.k + 1; this.draws.push({ k: d.k, ns: [...d.ns], vs: [...d.vs], reveals: [...d.reveals] });
  }
  /** Deshace la última tirada gastada (una jugada rechazada no cuenta). Las revelaciones quedan: la próxima jugada usa las mismas. */
  undoLast() { const d = this.draws.pop(); if (d) this.cursor = d.k; }
  attempt(fn) {
    const k = this.cursor, ns = [], vs = []; let e = null;
    const rng = { int: n => { e ||= this.pool.get(k); if (!e) throw new NeedDraw(k); const v = intFromSeed(drawSeed(e.seed, vs.length), n); ns.push(n); vs.push(v); return v; } };
    const result = fn(rng);
    if (e) { this.cursor = k + 1; this.draws.push({ k, ns, vs, reveals: e.reveals }); }
    return result;
  }
}

/** Un participante simulado (para tests y para partidas locales con "mesa honesta"): guarda su cadena y revela a pedido. */
export class Party { constructor(length) { this.chain = new HashChain(length); } get anchor() { return this.chain.anchor; } reveal(k) { return this.chain.reveal(k); } }

/** Corre `fn(rng)` pidiendo las revelaciones que falten con `fetch(k) → [revelación de cada jugador]`. */
export async function withShared(shared, fetch, fn) {
  for (let guard = 0; guard < 10000; guard++) {
    try { return shared.attempt(fn); }
    catch (e) { if (!(e instanceof NeedDraw)) throw e; shared.feed(e.k, await fetch(e.k)); }
  }
  throw new Error('demasiadas tiradas en una jugada');
}
