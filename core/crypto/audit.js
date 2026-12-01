// core/crypto/audit.js — auditoría de una partida con azar compartido, y la sesión que la usa.
//
// Al terminar (o cuando alguien lo pide) cualquier jugador puede comprobar con su propia copia:
//   1. que cada revelación de cada tirada encadena con el ancla de su jugador (nadie cambió lo que había prometido),
//   2. que cada entero que usaron las reglas es el que sale de esas revelaciones (el anfitrión no inventó ninguna tirada),
//   3. que el registro de la partida usa exactamente esos enteros, en ese orden, y que reproducirlo da el estado final que se anunció.
// Si algo no cierra, el informe dice cuál tirada y, cuando se puede saber, quién.
import { stateHash } from '../hash.js';
import { replay } from '../replay.js';
import { Session } from '../session.js';
import { ChainVerifier, SharedRandom, intFromSeed, withShared, seedOf, drawSeed } from './chain.js';

/** @returns {{ok:true, draws:number}|{ok:false, culprit?:number, draw?:number, why:string}} */
export function auditGame({ game, log, anchors, draws, finalHash = null, finalCheck = null }) {
  // 1 y 2: las tiradas
  const ver = anchors.map(a => new ChainVerifier(a));
  for (let i = 0; i < draws.length; i++) {
    const d = draws[i];
    if (d.k !== i + 1) return { ok: false, draw: d.k, why: `falta o sobra la tirada ${i + 1}` };
    if (d.reveals.length !== anchors.length) return { ok: false, draw: d.k, why: 'faltan revelaciones' };
    for (let p = 0; p < ver.length; p++) if (!ver[p].accept(d.k, d.reveals[p])) return { ok: false, culprit: p, draw: d.k, why: `la revelación del jugador ${p} no encadena con su ancla` };
    const seed = seedOf(d.k, d.reveals);
    if (!Array.isArray(d.ns) || !Array.isArray(d.vs) || d.ns.length !== d.vs.length) return { ok: false, draw: d.k, why: `la tirada ${d.k} está mal formada` };
    for (let j = 0; j < d.vs.length; j++) if (intFromSeed(drawSeed(seed, j), d.ns[j]) !== d.vs[j]) return { ok: false, draw: d.k, why: `la tirada ${d.k} no es la que sale de las revelaciones (el anfitrión puso otro número)` };
  }
  // 3: el registro usa esos enteros, en orden: el armado de la partida y cada jugada que pidió azar gastan una tirada
  const used = [...(log.setup.length ? [log.setup] : []), ...log.moves.filter(m => m.r?.length).map(m => m.r)];
  if (used.length !== draws.length) return { ok: false, why: `el registro gasta ${used.length} tiradas y hay ${draws.length}` };
  for (let i = 0; i < used.length; i++) if (JSON.stringify(used[i]) !== JSON.stringify(draws[i].vs)) return { ok: false, draw: i + 1, why: `la jugada que usó la tirada ${i + 1} no usó los números que salieron` };
  let st;
  try { st = replay(game.adapter ?? adapterOf(game), log); } catch (e) { return { ok: false, why: 'el registro no se puede reproducir: ' + e.message }; }
  if (finalHash && stateHash(st) !== finalHash) return { ok: false, why: 'el estado final anunciado no es el que sale de reproducir el registro' };
  const bad = finalCheck?.(st); if (bad) return { ok: false, why: bad };
  return { ok: true, draws: draws.length };
}
const adapterOf = g => ({ newGame: (o, rng) => g.newGame(o.opts, o.players, rng), applyAction: (st, a, rng) => g.applyAction(st, a, rng) });

/**
 * Sesión con azar compartido. Es una Session de siempre cuyo rng sale de las revelaciones de todos.
 * `fetch(k)` pide a cada jugador su revelación de la tirada k (por la red) y devuelve [revelación de cada asiento].
 */
export class SecureSession {
  constructor(game, anchors, fetch) { this.game = game; this.shared = new SharedRandom(anchors); this.fetch = fetch; this.session = new Session(game, { rng: { int() { throw new Error('sin azar'); } } }); }
  get state() { return this.session.state; }
  get log() { return this.session.log; }
  start(opts, players) { return withShared(this.shared, this.fetch, rng => { this.session.rng = rng; return this.session.start(opts, players); }); }
  async submit(seat, action) { return withShared(this.shared, this.fetch, rng => { this.session.rng = rng; return this.session.submit(seat, action); }); }
  async system(action) { return withShared(this.shared, this.fetch, rng => { this.session.rng = rng; return this.session.system(action); }); }
  /** Lo que se le da a un auditor: todo lo público. */
  evidence() { return { log: JSON.parse(JSON.stringify(this.session.log)), anchors: this.shared.anchors, draws: this.shared.draws, finalHash: this.session.hash() }; }
  audit() { return auditGame({ game: this.game, ...this.evidence() }); }
}
