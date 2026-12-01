// core/replay.js — registro de jugadas.
//
// Una partida se puede reconstruir exacta con: las opciones, el azar que salió al armarla y, por cada jugada,
// la acción y el azar que consumió. Con eso `replay()` vuelve a correr las reglas y llega al mismo estado final.
// Es la base de los replays, de la auditoría de la Fase 4 y de las partidas asíncronas.
//
// `game` es cualquier objeto con { newGame(opts, rng), applyAction(st, action, rng) }.
import { recorder, replayer } from './rng.js';

export const LOG_VERSION = 3;

/** Arma una partida nueva anotando el azar. Devuelve { st, log }. */
export function startRecord(game, opts, rng) {
  const rec = recorder(rng);
  const st = game.newGame(opts, rec);
  return { st, log: { v: LOG_VERSION, opts: JSON.parse(JSON.stringify(opts)), setup: rec.trace, moves: [] } };
}
/** ¿Esta jugada no cambió nada? (Las inválidas devuelven el mismo estado o una copia igual; los eventos no cuentan.) */
export function isNoop(before, after) {
  if (before === after) return true;
  // las copias de un mismo estado tienen las claves en el mismo orden: alcanza con JSON.stringify (mucho más rápido)
  const strip = s => JSON.stringify(s, (k, v) => (k === 'events' ? undefined : v));
  return strip(before) === strip(after);
}
/** Aplica una jugada y la anota. Si las reglas la rechazan devuelve null y no anota nada. */
export function recordMove(game, st, action, rng, log) {
  const rec = recorder(rng);
  const next = game.applyAction(st, action, rec);
  if (isNoop(st, next)) return null;
  log.moves.push({ a: action, r: rec.trace });
  return next;
}
/**
 * Reproduce un registro y devuelve el estado final.
 * Falla si alguna jugada es rechazada o si las reglas piden un azar distinto del anotado.
 */
export function replay(game, log) {
  if (log.v !== LOG_VERSION) throw new Error('versión de registro no soportada: ' + log.v);
  const r0 = replayer(log.setup);
  let st = game.newGame(JSON.parse(JSON.stringify(log.opts)), r0);
  r0.finish();
  log.moves.forEach((m, i) => {
    const r = replayer(m.r), next = game.applyAction(st, m.a, r);
    if (isNoop(st, next)) throw new Error(`la jugada ${i + 1} (${m.a.type}) fue rechazada al reproducir`);
    r.finish(); st = next;
  });
  return st;
}
