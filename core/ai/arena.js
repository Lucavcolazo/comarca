// core/ai/arena.js — partidas de bots contra bots para medir qué tan fuerte es cada nivel.
import { createRng } from '../rng.js';
import { Session } from '../session.js';
import { chooseMove } from './bot.js';

/** Juega una partida completa; `levels[seat]` es el nivel de cada asiento. Devuelve { winners, points, moves }. */
export function playMatch(game, bots, levels, { seed = 1, opts = game.arenaOpts || game.testOpts || {}, ultraIterations = 120, maxActions = 6000 } = {}) {
  const rng = createRng(seed), br = createRng(seed ^ 0x5bd1e995), s = new Session(game, { rng });
  s.start(opts, levels.map((l, i) => ({ name: `${l}${i}`, color: '#888' })));
  let moves = 0;
  while (!s.isOver() && moves < maxActions) {
    const actors = s.actors(); if (!actors.length) break;
    const seat = actors[0];
    const a = chooseMove({ game, bots, state: s.state, seat, level: levels[seat], rng: br, iterations: levels[seat] === 'ultra' ? ultraIterations : Infinity });
    if (!a) break;
    if (!s.submit(seat, a).ok) { // una jugada rechazada es un bug del bot: se prueba otra legal para no colgar la arena
      const L = game.legalActions(s.state, seat); if (!L.length || !s.submit(seat, L[br.int(L.length)]).ok) break;
    }
    moves++;
  }
  const r = s.result();
  return { over: s.isOver(), winners: r.winners, points: r.ranking.slice().sort((x, y) => x.seat - y.seat).map(x => x.points), moves };
}

/**
 * Enfrenta dos niveles `n` veces rotando los asientos. Cada victoria vale 1 (o 1/k si empatan k).
 * @param mix  arma los niveles de una partida: (i) => ['medio','facil', ...]; el asiento 0..p-1 que juega `A` se anota
 */
export function duel(game, bots, { A, B, seats = 2, nA = 1, games = 20, seed = 1, ...rest }) {
  let scoreA = 0, played = 0, unfinished = 0;
  for (let i = 0; i < games; i++) {
    const levels = Array(seats).fill(B), aSeats = [];
    for (let k = 0; k < nA; k++) { const s = (i + k * Math.floor(seats / nA)) % seats; levels[s] = A; aSeats.push(s); }
    const r = playMatch(game, bots, levels, { seed: seed * 1000 + i, ...rest });
    if (!r.over) { unfinished++; continue; }
    played++;
    const w = r.winners.filter(s => aSeats.includes(s)).length; scoreA += w / r.winners.length;
  }
  return { played, unfinished, winRateA: played ? scoreA / played : 0 };
}
