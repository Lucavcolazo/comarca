// games/isla/bots.js — lo que la IA necesita saber de La Isla. Sin DOM ni red.
//
// determinize(vista, asiento, rng): arma una mesa posible desde lo que ese jugador ve. Las manos ajenas no se ven, pero sí cuántas
//   cartas tiene cada uno y cuántas de cada recurso hay en total fuera de la reserva y de mi mano: se reparten al azar esas cartas
//   (así la mesa es coherente con todo lo que se ve). Lo mismo con las cartas de desarrollo.
// evaluate(estado, asiento): [0,1] qué tan bien va (puntos, producción, mano, ruta).
// policy(estado, asiento, nivel, rng): la jugada de los niveles fácil y medio.
import * as R from './rules.js';
import { shuffle } from '../../core/rng.js';

const TOTAL = { base: { res: 19, dev: { knight: 14, vp: 5, road: 2, plenty: 2, monopoly: 2 } }, grande: { res: 24, dev: { knight: 20, vp: 5, road: 3, plenty: 3, monopoly: 3 } } };

export function determinize(view, seat, rng) {
  const st = JSON.parse(JSON.stringify(view)), T = TOTAL[st.layout] || TOTAL.base, N = st.players.length;
  const mine = seat != null && seat >= 0 ? st.players[seat] : null;
  // recursos escondidos: el total de cada uno menos lo que está en la reserva y en mi mano
  const hidden = []; for (const r of R.RES) for (let k = st.bank[r] + (mine?.res?.[r] ?? 0); k < T.res; k++) hidden.push(r);
  const others = st.players.map((p, i) => i).filter(i => st.players[i].res === null);
  shuffle(rng, hidden);
  for (const i of others) {
    const p = st.players[i], n = p.n ?? 0; p.res = Object.fromEntries(R.RES.map(r => [r, 0]));
    for (let k = 0; k < n; k++) p.res[hidden.length ? hidden.pop() : R.RES[rng.int(5)]]++;
    delete p.n;
  }
  // cartas de desarrollo: se descuentan las mías y los caballeros ya jugados; el resto se reparte entre las ajenas y el mazo
  const pool = Object.entries(T.dev).flatMap(([k, c]) => Array(c).fill(k));
  const take = k => { const j = pool.indexOf(k); if (j >= 0) pool.splice(j, 1); };
  for (const p of st.players) for (let j = 0; j < (p.knights || 0); j++) take('knight');
  if (mine) for (const d of mine.dev) if (d.k) take(d.k);
  shuffle(rng, pool);
  for (const i of others) for (const d of st.players[i].dev) d.k = pool.length ? pool.pop() : 'knight';
  st.devDeck = []; for (let k = 0; k < (st.devDeckCount ?? 0); k++) st.devDeck.push(pool.length ? pool.pop() : 'knight');
  delete st.devDeckCount; delete st.seat;
  if (st.offer?.hidden) st.offer = null;
  return st;
}

// ───────── evaluación ─────────
const sigmoid = x => 1 / (1 + Math.exp(-x));
const PIPS = n => (n ? 6 - Math.abs(7 - n) : 0);
function production(st, i) {
  const T = R.topo(st.layout); let s = 0;
  for (const [v, b] of Object.entries(st.buildings)) {
    if (b.pl !== i) continue;
    for (const h of T.verts[v].hexes) { const x = st.hexes[h]; if (R.TERRAIN[x.t].res && h !== st.robber) s += PIPS(x.n) * (b.city ? 2 : 1); }
  }
  return s;
}
/** Qué tan cerca está de poder pagar lo que más le conviene construir (0 a 1). */
function coverage(p, st) {
  let best = 0;
  for (const [k, cost] of Object.entries({ city: R.COST.city, settlement: R.COST.settlement, dev: R.COST.dev })) {
    const tot = Object.values(cost).reduce((a, b) => a + b, 0), have = Object.entries(cost).reduce((a, [r, c]) => a + Math.min(c, p.res[r]), 0);
    if (k === 'city' && !Object.values(st.buildings).some(b => b.pl === st.players.indexOf(p) && !b.city)) continue;
    best = Math.max(best, have / tot);
  }
  return best;
}
/** El mejor lugar donde podría fundar un pueblo ahora mismo (los caminos que abren lugares valen). */
function reach(st, i) {
  if (st.players[i].left.settlement <= 0) return 0;
  let best = 0; for (const v of R.settlementSpots(st, i)) best = Math.max(best, spot(st, v));
  return best;
}
function metric(st, i) {
  const p = st.players[i];
  return 10 * R.vp(st, i, true) + 0.45 * reach(st, i) + 0.55 * production(st, i) + 0.5 * R.handSize(p) + 2.2 * coverage(p, st) + 0.15 * R.roadLength(st, i) + 0.4 * p.knights + 0.8 * p.dev.filter(d => d.k !== 'vp').length;
}
export function evaluate(st, seat) {
  if (st.phase === 'over') return st.winner === seat ? 1 : 0;
  const me = metric(st, seat); let rival = -Infinity;
  for (let i = 0; i < st.players.length; i++) if (i !== seat) rival = Math.max(rival, metric(st, i));
  return sigmoid((me - rival) / 14);
}

export const legal = (st, seat) => R.legalActions(st, seat, { offers: false }).filter(a => a.type !== 'undo');

// ───────── jugadas ─────────
const spot = (st, v) => { const T = R.topo(st.layout), rs = new Set(); let s = 0; for (const h of T.verts[v].hexes) { const x = st.hexes[h]; s += PIPS(x.n); if (R.TERRAIN[x.t].res) rs.add(R.TERRAIN[x.t].res); } return s + rs.size * 1.5; };

/** Jugada rápida y razonable (sirve para simular y para los niveles de la IA). */
export function quickMove(st, seat, rng, { greedy = true } = {}) {
  const L = legal(st, seat); if (!L.length) return null;
  const by = t => L.filter(a => a.type === t);
  const rnd = l => l[rng.int(l.length)];
  switch (st.phase) {
    case 'setup': {
      if (by('settlement').length) return by('settlement').reduce((b, a) => (spot(st, a.v) + rng.int(100) * 1e-3 > spot(st, b.v) ? a : b));
      return rnd(by('road'));
    }
    case 'robber': {
      const h = L.filter(a => a.type === 'robber'), score = a => { let s = 0; for (const v of R.topo(st.layout).hexes[a.h].verts) { const b = st.buildings[v]; if (b) s += (b.pl === seat ? -3 : 1) * (b.city ? 2 : 1); } return s * PIPS(st.hexes[a.h].n) + rng.int(100) * 1e-3; };
      return h.reduce((b, a) => (score(a) > score(b) ? a : b));
    }
    case 'discard': return rnd(L);
    case 'steal': return rnd(L);
    case 'roll': return L.find(a => a.type === 'roll') || rnd(L);
    case 'order': return L.find(a => a.type === 'roll') || rnd(L);
  }
  // reacción a un trato (si lo propuso una persona): aceptar si deja mejor parado
  if (by('accept').length) return by('accept')[0];
  const buildC = by('build').filter(a => a.what === 'city'), buildS = by('build').filter(a => a.what === 'settlement'), buildR = by('build').filter(a => a.what === 'road');
  if (buildC.length) return rnd(buildC);
  if (buildS.length) return buildS.reduce((b, a) => (spot(st, a.v) > spot(st, b.v) ? a : b));
  const dev = by('buyDev'); if (dev.length && st.players[seat].res.trigo + st.players[seat].res.piedra + st.players[seat].res.lana >= 4) return dev[0];
  const play = by('playDev'); if (play.length) { const k = play.find(a => a.k === 'knight'); if (k) return k; }
  if (buildR.length && st.players[seat].left.settlement > 0 && !R.settlementSpots(st, seat).length && R.roadLength(st, seat) < 9) return rnd(buildR);
  // cambiar con la reserva cuando falta una sola carta para algo que se puede pagar
  if (greedy) {
    const P = st.players[seat];
    for (const [need, cost] of [['city', R.COST.city], ['settlement', R.COST.settlement], ['dev', R.COST.dev]]) {
      if (need === 'city' && !R.citySpots(st, seat).length) continue; if (need === 'settlement' && !R.settlementSpots(st, seat).length) continue;
      const miss = Object.entries(cost).filter(([r, c]) => P.res[r] < c);
      if (miss.length === 1 && miss[0][1] - P.res[miss[0][0]] === 1) { const t = by('bank').find(a => a.get === miss[0][0] && P.res[a.give] - (cost[a.give] || 0) >= R.ratios(st, seat)[a.give]); if (t) return t; }
    }
  }
  return L.find(a => a.type === 'end') || rnd(L);
}

export function policy(st, seat, level, rng) {
  const L = legal(st, seat); if (!L.length) return null;
  if (L.length === 1) return L[0];
  // fácil: casi azar (3 de cada 10 jugadas son un error cualquiera; el resto, jugadas de las que construyen, pero sin comerciar)
  if (level === 'facil') {
    if (rng.int(10) < 3) return L[rng.int(L.length)];
    const noTrade = L.filter(a => !['bank', 'offer', 'counter'].includes(a.type));
    return noTrade[rng.int(noTrade.length)];
  }
  // medio: la mejor jugada de un paso según la evaluación
  let bv = -Infinity, ba = L[0];
  for (const a of L) {
    if (a.type === 'end' && L.length > 1 && st.phase !== 'discard') { /* terminar vale lo que vale el estado actual */ }
    const next = R.applyAction(st, { ...a, by: seat }, rng);
    if (!next || next === st) continue;
    const v = evaluate(next, seat) + rng.int(1000) * 1e-7 + (a.type === 'end' ? -1e-4 : 0);
    if (v > bv) { bv = v; ba = a; }
  }
  return ba;
}

/** Simulaciones del nivel ultra: unas tres rondas con jugadas rápidas y se evalúa. */
export const rolloutDepth = st => 9 * st.players.length;
export const rolloutPolicy = (st, seat, rng) => quickMove(st, seat, rng);
// Casi todo lo que importa es público: de lo pensado mientras juegan los demás se conserva bastante.
export const reuse = 0.6;
