// games/nebula/bots.js — lo que la IA necesita saber de Nébula. Sin DOM ni red.
//
// determinize: arma un estado posible desde la vista (qué sectores quedan en cada pila y qué descubrimientos hay boca abajo).
// evaluate: [0,1] qué tan bien va un asiento: puntos ya ganados + lo que va a poder sumar (flujo de créditos contra mantenimiento,
//   sectores que todavía puede tomar) − el riesgo de quiebra.
// policy: fácil (casi azar con sentido) y medio (la mejor jugada de un paso, con prioridades: colonizar, no quebrar).
import * as R from './rules.js';
import * as D from './data.js';
import { shuffle } from '../../core/rng.js';

export function determinize(view, seat, rng) {
  const st = JSON.parse(JSON.stringify(view));
  // pilas: los sectores de cada anillo que no están en el mapa ni descartados; de esos, al azar, tantos como dice la vista
  const onMap = new Set(Object.values(st.map).map(c => c.t)), gone = new Set(st.discarded);
  if (st.pending?.kind === 'explore') onMap.add(st.pending.t);
  st.piles = {};
  for (const ring of [1, 2, 3]) {
    const pool = shuffle(rng, D.sectorsOfRing(ring).map(s => s.id).filter(id => !onMap.has(id) && !gone.has(id)));
    st.piles[ring] = pool.slice(0, view.pileCount?.[ring] ?? 0);
  }
  // descubrimientos: los que no se usaron ni guardé yo, repartidos al azar entre lo que está boca abajo
  const pool = D.DISCOVERIES.flatMap((d, i) => Array(d.n).fill(i));
  const take = d => { const j = pool.indexOf(d); if (j >= 0) pool.splice(j, 1); };
  for (const p of st.players) { for (const d of p.used) take(d); for (const d of p.kept) if (d >= 0) take(d); }
  shuffle(rng, pool);
  for (const c of Object.values(st.map)) if (c.disc === -1) c.disc = pool.pop() ?? 0;
  for (const p of st.players) p.kept = p.kept.map(d => (d >= 0 ? d : pool.pop() ?? 0));
  st.discs = pool;
  delete st.pileCount; delete st.discsLeft; delete st.seat;
  st.log = []; st.events = [];
  return st;
}

// ───────── evaluación ─────────
const sigmoid = x => 1 / (1 + Math.exp(-x));
function metric(st, i) {
  const P = st.players[i], left = Math.max(0, st.rounds - st.round + (st.phase === 'over' ? 0 : 1)), frac = left / st.rounds;
  const nOwned = R.owned(st, i).length, perm = D.UPKEEP[Math.min(D.UPKEEP.length - 1, nOwned)], now = R.upkeep(st, i);
  const prod = R.production(st, i);
  // lo que entra por ronda (metal y ciencia valen como créditos al cambiarlos) menos lo que cuestan los sectores propios;
  // los discos de las acciones vuelven en la limpieza: cuestan solo esta ronda
  const flow = prod.creditos + (prod.metal + prod.ciencia) / D.START.trade - perm;
  const wealth = P.res.creditos + (P.res.metal + P.res.ciencia) / D.START.trade;
  let v = R.vp(st, i) + 0.15 * left * flow - (now - perm) + 0.08 * wealth;
  // lo que está por pasar: un sector recién descubierto, una influencia a medio usar
  const pend = st.pending;
  if (pend && st.cur === i) {
    if (pend.kind === 'explore') { const S = D.SECTOR[pend.t]; if (!S.def) v += 0.8 * (S.vp + 0.7 * S.sq.filter(q => !q.adv).length + (S.disc ? 1 : 0) + (S.art ? 1 : 0)); }
    if (pend.kind === 'influence') v += pend.left * (R.claimTargets(st, i).length && R.discsLeft(st, i) > 0 ? 1.2 : 0);
    if (pend.kind === 'discovery') v += 1.5;
  }
  // lo que todavía puede crecer
  v += frac * (0.6 * Math.min(P.colony - P.colonyUsed, R.colonySpots(st, i).length) + 0.5 * R.claimTargets(st, i).length + 0.3 * Math.min(3, R.exploreTargets(st, i).length));
  if (P.res.creditos + prod.creditos - now < 0) v -= 3; // va a quebrar
  return v;
}
export function evaluate(st, seat) {
  if (st.phase === 'over') return st.winners?.includes(seat) ? 1 : 0;
  const me = metric(st, seat); let rival = -Infinity;
  for (let i = 0; i < st.players.length; i++) if (i !== seat) rival = Math.max(rival, metric(st, i));
  return sigmoid((me - rival) / 4);
}

/** Las jugadas que mira la IA: sin cambios de recursos salvo cuando hacen falta (quiebra), para no llenar el árbol de vueltas. */
export function legal(st, seat) {
  const L = R.legalActions(st, seat);
  if (st.phase === 'bankrupt') return L;
  // soltar un sector propio solo si el mantenimiento ya supera lo que entra (si no, es ir y venir)
  const squeezed = R.upkeep(st, seat) > R.production(st, seat).creditos + st.players[seat].res.creditos / 3;
  const keep = L.filter(a => a.type !== 'trade' && (a.type !== 'abandon' || squeezed));
  return keep.length ? keep : L;
}

/** Jugada rápida y razonable (para simular y para el nivel fácil). */
export function quickMove(st, seat, rng) {
  const L = legal(st, seat); if (!L.length) return null;
  const by = t => L.filter(a => a.type === t), rnd = l => l[rng.int(l.length)];
  if (st.phase === 'bankrupt') return by('trade')[0] || by('abandon')[0] || L[0];
  if (st.pending?.kind === 'explore') { const p = by('place'); const inf = p.filter(a => a.inf); return (inf.length && R.upkeep(st, seat) < R.production(st, seat).creditos ? rnd(inf) : p.length ? rnd(p) : L[0]); }
  if (st.pending?.kind === 'discovery') return { type: 'discovery', use: st.round <= st.rounds - 3 };
  const col = by('colonize'); if (col.length) return rnd(col);
  if (st.pending?.kind === 'influence') { const c = by('claim'); return c.length && R.upkeep(st, seat) + 2 < R.production(st, seat).creditos + st.players[seat].res.creditos / 3 ? rnd(c) : by('done')[0]; }
  const healthy = R.production(st, seat).creditos + st.players[seat].res.creditos / 2 > R.upkeep(st, seat) + 3;
  if (healthy) { const ex = by('explore'); if (ex.length && rng.int(3)) return rnd(ex); if (R.claimTargets(st, seat).length && by('influence').length) return by('influence')[0]; }
  return by('pass')[0] || rnd(L);
}

export function policy(st, seat, level, rng) {
  const L = legal(st, seat); if (!L.length) return null;
  if (L.length === 1) return L[0];
  if (level === 'facil') return rng.int(10) < 3 ? L[rng.int(L.length)] : quickMove(st, seat, rng);
  // medio: colonizar siempre conviene (más producción); el resto, la mejor de un paso
  const col = L.filter(a => a.type === 'colonize');
  if (col.length) return col.reduce((b, a) => (score(a) > score(b) ? a : b));
  let bv = -Infinity, ba = L[0];
  for (const a of L) {
    const next = R.applyAction(st, { ...a, by: seat }, rng);
    if (!next || next === st) continue;
    const v = evaluate(next, seat) + rng.int(1000) * 1e-7 + (a.type === 'pass' ? -2e-3 : 0);
    if (v > bv) { bv = v; ba = a; }
  }
  return ba;
  // la pista que más sube con un cubo más (los créditos pesan más: pagan el mantenimiento)
  function score(a) { const k = st.players[seat].k[a.res]; return (D.TRACK[k + 1] - D.TRACK[k]) * (a.res === 'creditos' ? 1.5 : 1); }
}

export const rolloutDepth = st => 3 * st.players.length;
export const rolloutPolicy = (st, seat, rng) => quickMove(st, seat, rng);
export const reuse = 0.3;
