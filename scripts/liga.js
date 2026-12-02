// npm run liga -- [--game isla|comarca] [--games 40] [--ultra-its 120 | --ultra-ms 2000] [--workers 8] [--mix medio,ultra] [--opts '{"size":"full"}']
// Liga de bots: cuenta victorias por nivel y qué jugadas hace cada uno (tratos con la reserva, ofertas entre jugadores, etc.).
// Corre las partidas en paralelo (worker_threads) y deja un resumen con tablas.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { GAMES } from '../games/index.js';
import { createRng } from '../core/rng.js';
import { Session } from '../core/session.js';
import { chooseMove } from '../core/ai/bot.js';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };

async function playOne({ id, levels, seed, ultraIterations, ultraMs, opts }) {
  const game = GAMES.find(g => g.id === id), bots = await game.bots();
  const rng = createRng(seed), br = createRng(seed ^ 0x5bd1e995), s = new Session(game, { rng });
  s.start(opts || game.arenaOpts || game.testOpts || {}, levels.map((l, i) => ({ name: `${l}${i}`, color: '#888' })));
  const acts = levels.map(() => ({})); let moves = 0;
  while (!s.isOver() && moves < 6000) {
    const actors = s.actors(); if (!actors.length) break;
    const seat = actors[0];
    const a = chooseMove({ game, bots, state: s.state, seat, level: levels[seat], rng: br, iterations: levels[seat] === 'ultra' && !ultraMs ? ultraIterations : Infinity, maxMs: ultraMs || 8000 });
    if (!a) break;
    const key = a.type === 'build' ? 'build:' + a.what : a.type;
    if (!s.submit(seat, a).ok) { const L = game.legalActions(s.state, seat); if (!L.length || !s.submit(seat, L[br.int(L.length)]).ok) break; acts[seat].invalid = (acts[seat].invalid || 0) + 1; }
    else acts[seat][key] = (acts[seat][key] || 0) + 1;
    moves++;
  }
  const r = s.result();
  return { over: s.isOver(), winners: r.winners, points: r.ranking.slice().sort((x, y) => x.seat - y.seat).map(x => x.points), moves, acts, levels };
}

if (!isMainThread) {
  const out = []; for (const j of workerData.jobs) out.push(await playOne(j)); parentPort.postMessage(out);
} else {
  const ids = arg('game', 'isla,comarca').split(','), games = +arg('games', 40), ultraIterations = +arg('ultra-its', 120), ultraMs = +arg('ultra-ms', 0), W = +arg('workers', 8);
  const opts = arg('opts', '') ? JSON.parse(arg('opts', '')) : null, mix = arg('mix', '');
  const mixes = {
    '4 niveles mezclados (facil, medio, medio, ultra)': ['facil', 'medio', 'medio', 'ultra'],
    '4 medios': ['medio', 'medio', 'medio', 'medio'],
    '4 ultras': ['ultra', 'ultra', 'ultra', 'ultra'],
    '4 faciles': ['facil', 'facil', 'facil', 'facil'],
  };
  if (mix) { for (const k of Object.keys(mixes)) delete mixes[k]; mixes[mix] = mix.split(','); }
  for (const id of ids) for (const [name, base] of Object.entries(mixes)) {
    const jobs = []; for (let i = 0; i < games; i++) { const k = i % base.length, levels = base.map((_, j) => base[(j + k) % base.length]); jobs.push({ id, levels, seed: 9000 + i, ultraIterations, ultraMs, opts }); }
    const chunks = Array.from({ length: W }, () => []); jobs.forEach((j, i) => chunks[i % W].push(j));
    const t0 = Date.now();
    const res = (await Promise.all(chunks.filter(c => c.length).map(jobs => new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url), { workerData: { jobs } }); w.on('message', ok); w.on('error', no); })))).flat();
    const by = {}; let unfinished = 0, moves = 0;
    for (const r of res) {
      if (!r.over) { unfinished++; continue; } moves += r.moves;
      r.levels.forEach((l, seat) => {
        const b = by[l] ??= { asientos: 0, victorias: 0, puntos: 0 };
        b.asientos++; b.victorias += r.winners.includes(seat) ? 1 / r.winners.length : 0; b.puntos += r.points[seat] ?? 0;
        for (const [k, v] of Object.entries(r.acts[seat])) b[k] = (b[k] || 0) + v;
      });
    }
    const n = res.length - unfinished;
    console.log(`\n=== ${id} · ${name} · ${n} partidas (${unfinished} sin terminar) · ${((Date.now() - t0) / 1000).toFixed(0)} s · ${(moves / Math.max(1, n)).toFixed(0)} jugadas/partida ===`);
    const keys = new Set(); Object.values(by).forEach(b => Object.keys(b).forEach(k => keys.add(k)));
    const tab = {};
    for (const [l, b] of Object.entries(by)) {
      const row = { 'gana %': (100 * b.victorias / b.asientos).toFixed(0), 'puntos prom': (b.puntos / b.asientos).toFixed(1) };
      for (const k of [...keys].filter(k => !['asientos', 'victorias', 'puntos'].includes(k)).sort()) row[k + '/partida'] = ((b[k] || 0) / b.asientos).toFixed(2);
      tab[l] = row;
    }
    if (arg('compact', '')) { const cols = [...new Set(Object.values(tab).flatMap(Object.keys))]; console.log(['nivel', ...cols].join(' | ')); for (const [l, row] of Object.entries(tab)) console.log([l, ...cols.map(c => row[c] ?? '-')].join(' | ')); }
    else console.table(tab);
  }
}
