// npm run arena -- [--game isla|comarca] [--games 20] [--ultra-its 120]
// Mide cada nivel contra el de abajo y deja la tabla. Metas del plan: medio>fácil ≥75 %, ultra>medio ≥80 %, 1 ultra vs 3 medio ≥45 %.
import { GAMES } from '../games/index.js';
import { duel } from '../core/ai/arena.js';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const ids = arg('game', 'comarca,isla').split(','), games = +arg('games', 20), ultraIterations = +arg('ultra-its', 120), only = arg('only', '');
const rows = [];
for (const id of ids) {
  const game = GAMES.find(g => g.id === id), bots = await game.bots();
  const tests = [
    { name: 'medio vs fácil (2 jugadores)', A: 'medio', B: 'facil', seats: 2, nA: 1, goal: 0.75 },
    { name: 'medio vs fácil (4 jugadores, 2 vs 2)', A: 'medio', B: 'facil', seats: 4, nA: 2, goal: 0.75 },
    { name: 'ultra vs medio (2 jugadores)', A: 'ultra', B: 'medio', seats: 2, nA: 1, goal: 0.8 },
    { name: '1 ultra vs 3 medio', A: 'ultra', B: 'medio', seats: 4, nA: 1, goal: 0.45 },
  ].filter(t => !only || t.name.includes(only));
  for (const t of tests) {
    const t0 = Date.now(), r = duel(game, bots, { ...t, games, ultraIterations, seed: 7 });
    // con 4 jugadores y 2 de cada nivel, "ganar" es que gane alguno del nivel A: la meta es cuota de victorias
    rows.push({ juego: id, prueba: t.name, partidas: r.played, 'sin terminar': r.unfinished, 'gana A': (r.winRateA * 100).toFixed(0) + ' %', meta: (t.goal * 100) + ' %', ok: r.winRateA >= t.goal ? 'sí' : 'NO', s: ((Date.now() - t0) / 1000).toFixed(0) });
    console.table(rows.slice(-1));
  }
}
console.table(rows);
