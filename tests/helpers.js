// tests/helpers.js — conductores de partidas al azar, compartidos por los tests de todas las fases.
// Eligen siempre entre las jugadas legales (legalActions), así también prueban que la lista alcanza para terminar.
import assert from 'node:assert/strict';
import * as C from '../games/comarca/rules.js';
import * as I from '../games/isla/rules.js';
import { createRng } from '../core/rng.js';
import { startRecord, recordMove } from '../core/replay.js';

export const COLORS = ['#c8372d', '#2f6fd0', '#2e9d58', '#e0a92b', '#3a3a3a', '#d65aa0'];
export const players = n => Array.from({ length: n }, (_, i) => ({ name: `J${i + 1}`, color: COLORS[i] }));
export const comarca = { newGame: C.newGame, applyAction: C.applyAction };
export const isla = { newGame: I.newGame, applyAction: I.applyAction };

// ───────────────────────── conductores de partidas al azar ─────────────────────────
// Eligen siempre entre las jugadas legales (legalActions), así este archivo también prueba que la lista alcanza para terminar.
export function comarcaMove(st, r) {
  const seat = C.actor(st);
  let L = C.legalActions(st, seat); const noUndo = L.filter(a => a.type !== 'undo'); if (noUndo.length) L = noUndo;
  return { seat, action: L[r.int(L.length)] };
}
export function islaMove(st, r) {
  if (st.phase === 'discard') { const seat = I.actors(st)[0]; const L = I.legalActions(st, seat); return { seat, action: L[r.int(L.length)] }; }
  // a veces responde el otro jugador de un trato pendiente
  if (st.offer && st.phase === 'main') {
    const resp = I.offerResponder(st), L = I.legalActions(st, resp).filter(a => ['accept', 'reject', 'counter'].includes(a.type));
    if (L.length && r.int(10) < 9) { const a = L.filter(x => x.type !== 'counter'); return { seat: resp, action: (a.length ? a : L)[r.int((a.length ? a : L).length)] }; }
  }
  const L = I.legalActions(st, st.cur);
  const builds = L.filter(a => a.type === 'build' && a.what !== 'road' || a.type === 'buyDev');
  if (builds.length && r.int(10) < 7) return { seat: st.cur, action: builds[r.int(builds.length)] };
  const nonTrade = L.filter(a => !['offer', 'counter', 'cancelOffer'].includes(a.type) || r.int(40) === 0);
  const ended = nonTrade.filter(a => a.type !== 'end');
  const pool = ended.length && r.int(10) < 8 ? ended : nonTrade;
  return { seat: st.cur, action: pool[r.int(pool.length)] };
}
export const withBy = (a, seat) => (a.by == null && ['discard', 'accept', 'reject', 'counter'].includes(a.type) ? { ...a, by: seat } : a);

export function comarcaOpts(seed) {
  const EXPS = ['inns', 'traders', 'king', 'dragon', 'abbey', 'flier', 'messages', 'ferries', 'gold', 'magic', 'robbers', 'crop'];
  return { players: players(2 + (seed % 5)), exp: EXPS.filter((_, i) => ((seed * 2654435761) >>> i) & 1 && (seed % 3 !== 0 || i < 5)), river: seed % 3 !== 0, size: ['short', 'short', 'medium', 'short', 'short', 'full'][seed % 6], timer: 0 };
}
export function islaOpts(seed) {
  return { players: players(2 + (seed % 5)), mode: seed % 4 === 0 ? 'beginner' : 'normal', ext: seed % 7 === 0, target: 4, randomColors: seed % 2 === 0, friendlyRobber: seed % 5 === 0 };
}
/** Juega una partida completa anotando el azar y devuelve { st, log }. */
export function playRecorded(game, opts, move, seed, cap = 6000) {
  const rng = createRng(seed), r = createRng(seed ^ 0x5bd1e995);
  let { st, log } = startRecord(game, opts, rng);
  for (let i = 0; i < cap && st.phase !== 'over'; i++) {
    const { seat, action } = move(st, r);
    const next = recordMove(game, st, withBy(action, seat), rng, log);
    assert.ok(next, `la jugada ${action.type} de la lista fue rechazada (paso ${i})`);
    st = next;
  }
  return { st, log };
}

