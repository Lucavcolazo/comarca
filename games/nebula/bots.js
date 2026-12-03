// games/nebula/bots.js — lo que la IA necesita saber de Nébula. Sin DOM ni red.
//
// determinize: arma un estado posible desde la vista (pilas de sectores, bolsa de tecnologías, descubrimientos boca abajo,
//   reputación ajena).
// evaluate: [0,1] qué tan bien va un asiento: puntos + economía (flujo de créditos contra mantenimiento) + flota + tecnología.
// policy: fácil (jugadas razonables con algo de azar) y medio (prioridades: colonizar, atacar lo que se puede ganar —según un
//   simulador de combate—, explorar y tomar sectores mientras la economía aguante, investigar lo que conviene, construir y mejorar).
// fixed: dentro de una acción ya elegida (qué investigar, qué construir, adónde mover…) el ultra usa las decisiones del medio;
//   la búsqueda se gasta en qué acción hacer.
import * as R from './rules.js';
import * as D from './data.js';
import { shuffle, createRng } from '../../core/rng.js';

export function determinize(view, seat, rng) {
  const st = JSON.parse(JSON.stringify(view));
  // con el mazo oculto, lo que se sabe viene como número (la pantalla del bot completa lo suyo) y lo demás como posición: se simula
  // como una partida de siempre, inventando lo que no se ve
  const mental = !!st.mental;
  if (mental) {
    for (const c of Object.values(st.map)) if (c.disc != null && typeof c.disc === 'object') c.disc = -1;
    for (const p of st.players) { p.kept = p.kept.map(x => (typeof x === 'object' ? -1 : x)); p.rep = p.rep.map(x => (typeof x === 'object' ? x.v ?? -1 : x)); delete p.repDraw; }
    delete st.mental; delete st.discDeck; delete st.repDeck;
  }
  const onMap = new Set(Object.values(st.map).map(c => c.t)), gone = new Set(st.discarded);
  if (st.pending?.t != null) onMap.add(st.pending.t);
  st.piles = {};
  for (let ring = 1; ring <= (st.maxRing ?? D.MAX_RING); ring++) st.piles[ring] = shuffle(rng, D.sectorsOfRing(ring, st.exp || []).map(s => s.id).filter(id => !onMap.has(id) && !gone.has(id))).slice(0, view.pileCount?.[ring] ?? 0);
  // desarrollos que quedan en la pila
  if (view.devPileCount != null) { const owned = new Set([...(st.devMarket || []), ...st.players.flatMap(p => p.devs || [])]); st.devPile = shuffle(rng, Object.keys(D.DEVELOPMENTS).filter(d => !owned.has(d))).slice(0, view.devPileCount); }
  // descubrimientos
  const pool = D.DISCOVERIES.flatMap((d, i) => Array(d.n).fill(i));
  const take = (arr, d) => { const j = arr.indexOf(d); if (j >= 0) arr.splice(j, 1); };
  for (const p of st.players) { for (const d of p.used) take(pool, d); for (const d of p.kept) if (d >= 0) take(pool, d); }
  shuffle(rng, pool);
  for (const c of Object.values(st.map)) if (c.disc === -1) c.disc = pool.pop() ?? 0;
  for (const p of st.players) p.kept = p.kept.map(d => (d >= 0 ? d : pool.pop() ?? 0));
  st.discs = pool;
  // tecnologías: todas las copias menos las del mercado y las que ya tiene alguien (las de arranque no salen de la bolsa)
  const bag = D.TECH_IDS.flatMap(t => Array(D.TECH_COPIES).fill(t));
  for (const t of st.market) take(bag, t);
  for (const p of st.players) for (const b of D.BRANCHES) for (const t of p.techs[b]) if (!D.SPECIES[p.species].techs.includes(t)) take(bag, t);
  st.bag = shuffle(rng, bag).slice(0, view.bagCount ?? bag.length);
  // reputación ajena
  const rep = [...(mental ? D.REP_BAG_MENTAL : D.REP_BAG)]; for (const p of st.players) for (const v of p.rep) if (v > 0) take(rep, v);
  shuffle(rng, rep);
  for (const p of st.players) p.rep = p.rep.map(v => (v > 0 ? v : rep.pop() ?? 1));
  st.repBag = rep;
  for (const k of ['pileCount', 'discsLeft', 'bagCount', 'repLeft', 'devPileCount', 'seat']) delete st[k];
  st.log = []; st.events = [];
  return st;
}

// ───────── fuerza de una flota y simulador de combate ─────────
const HIT = n => Math.max(1, Math.min(5, 7 - n)) / 6; // probabilidad de pegar con un + n (6 siempre, 1 nunca)
/** Poder de una nave: daño esperado por ronda contra un blanco sin escudo × lo que aguanta. */
export function shipPower(b) {
  const dmg = b.guns.reduce((a, d) => a + D.DIE_DMG[d] * HIT(b.comp), 0) + 0.5 * b.missiles.reduce((a, d) => a + D.DIE_DMG[d] * HIT(b.comp), 0);
  return dmg * (b.hull + 1) * (1 + b.shield * 0.35) * (1 + b.init * 0.04);
}
export function fleetPower(st, i) { return Object.values(st.map).reduce((a, c) => a + R.myShips(c, i).reduce((x, s) => x + shipPower(R.blueprint(st.players[i], s.type)), 0), 0); }
/** Grupos para simular: { guns, missiles, comp, shield, hull, init, n }. */
function groups(st, c, side, extra = []) {
  if (side === 'N') return [...new Set(c.npc.map(n => n.type))].map(t => ({ ...D.NPC[t], missiles: [], n: c.npc.filter(n => n.type === t).length, def: true }));
  const P = st.players[side], ships = [...R.myShips(c, side).map(s => s.type), ...extra];
  return [...new Set(ships)].map(t => ({ ...R.blueprint(P, t), n: ships.filter(x => x === t).length }));
}
/** Probabilidad de que ganen los grupos A contra los grupos B (simulación rápida, `n` veces). */
export function winChance(A, B, rng, n = 40) {
  if (!B.length) return 1;
  if (!A.some(g => g.guns.length || g.missiles.length)) return 0;
  let wins = 0;
  for (let k = 0; k < n; k++) {
    const side = [A.map(g => ({ ...g, hp: Array(g.n).fill(0) })), B.map(g => ({ ...g, hp: Array(g.n).fill(0), def: true }))];
    const order = [...side[0].map(g => [0, g]), ...side[1].map(g => [1, g])].sort((x, y) => y[1].init - x[1].init || (y[0] - x[0]));
    const aliveN = s => side[s].reduce((a, g) => a + g.hp.filter(h => h <= g.hull).length, 0);
    const shoot = (s, g, dice) => {
      const foes = side[1 - s];
      for (const d of dice) {
        const v = 1 + rng.int(6); const t = foes.find(f => f.hp.some(h => h <= f.hull) && (v === 6 || (v !== 1 && v + g.comp - f.shield >= 6)));
        if (!t) continue; const j = t.hp.findIndex(h => h <= t.hull); t.hp[j] += D.DIE_DMG[d];
      }
    };
    for (const [s, g] of order) { const live = g.hp.filter(h => h <= g.hull).length; if (live) shoot(s, g, Array.from({ length: live }, () => g.missiles).flat()); }
    for (let round = 0; round < 12 && aliveN(0) && aliveN(1); round++) for (const [s, g] of order) { const live = g.hp.filter(h => h <= g.hull).length; if (live && aliveN(1 - s)) shoot(s, g, Array.from({ length: live }, () => g.guns).flat()); }
    if (aliveN(0) && !aliveN(1)) wins++;
  }
  return wins / n;
}

// ───────── evaluación ─────────
const sigmoid = x => 1 / (1 + Math.exp(-x));
function metric(st, i) {
  const P = st.players[i], left = Math.max(0, st.rounds - st.round + (st.phase === 'over' ? 0 : 1)), frac = left / st.rounds;
  const nOwned = R.owned(st, i).length, perm = D.UPKEEP[Math.min(D.UPKEEP.length - 1, nOwned)], now = R.upkeep(st, i);
  const prod = R.production(st, i), rate = R.species(P).trade;
  const flow = prod.creditos + (prod.metal + prod.ciencia) / rate - perm;
  const wealth = P.res.creditos + (P.res.metal + P.res.ciencia) / rate;
  let v = R.vp(st, i) + 0.15 * left * flow - (now - perm) + 0.08 * wealth;
  v += 0.25 * Math.sqrt(fleetPower(st, i)) * (0.5 + frac); // flota: para conquistar y defenderse
  v += 0.35 * D.BRANCHES.reduce((a, b) => a + P.techs[b].length, 0) * frac;
  const pend = st.pending;
  if (pend && st.cur === i) {
    if (pend.kind === 'explore' && pend.t != null) { const S = D.SECTOR[pend.t]; if (!S.def) v += 0.8 * (S.vp + 0.7 * S.sq.filter(q => !q.adv).length + (S.disc ? 1 : 0) + (S.art ? 1 : 0)); }
    if (pend.kind === 'influence') v += pend.left * (R.claimTargets(st, i).length && R.discsLeft(st, i) > 0 ? 1.2 : 0);
    if (pend.kind === 'discovery') v += 1.5;
    if (['research', 'build', 'upgrade', 'move'].includes(pend.kind)) v += pend.left * 0.6;
  }
  v += frac * (0.6 * Math.min(P.colony - P.colonyUsed, R.colonySpots(st, i).length) + 0.5 * R.claimTargets(st, i).length + 0.3 * Math.min(3, R.exploreTargets(st, i).length));
  if (P.res.creditos + prod.creditos - now < 0) v -= 3;
  return v;
}
export function evaluate(st, seat) {
  if (st.phase === 'over') return st.winners?.includes(seat) ? 1 : 0;
  const me = metric(st, seat); let rival = -Infinity;
  for (let i = 0; i < st.players.length; i++) if (i !== seat) rival = Math.max(rival, metric(st, i));
  return sigmoid((me - rival) / 5);
}

/** Las jugadas que mira la búsqueda: las acciones principales (lo de adentro lo decide `fixed`) y sin cambios de recursos salvo en quiebra. */
function choices(st, seat) {
  const L = R.legalActions(st, seat);
  if (st.phase === 'bankrupt') return L;
  const squeezed = R.upkeep(st, seat) > R.production(st, seat).creditos + st.players[seat].res.creditos / 3;
  const keep = L.filter(a => a.type !== 'trade' && (a.type !== 'abandon' || squeezed));
  return keep.length ? keep : L;
}

// ───────── decisiones del nivel medio ─────────
const healthy = (st, i, extra = 0) => R.production(st, i).creditos + st.players[i].res.creditos / 2 > D.UPKEEP[Math.min(D.UPKEEP.length - 1, R.discsOut(st, i) + 1 + extra)] + 2;
const cellValue = c => { const S = D.SECTOR[c.t]; return S.vp + (S.art ? 1 : 0) + 0.6 * S.sq.length + (c.disc != null ? 1.5 : 0); };
/** Qué tan buena es una tecnología para `i` ahora (puntos que da, piezas que mejora, población que abre), por cada punto de ciencia. */
function techValue(st, i, t) {
  const P = st.players[i], T = D.TECHS[t]; let v = 1;
  const n = P.techs[T.b].length; v += (D.BRANCH_VP[Math.min(7, n + 1)] - D.BRANCH_VP[n]) * 1.5 + 0.3;
  if (['plasma', 'antimat', 'positron', 'gluon', 'phase', 'gauss', 'hull2', 'missile', 'fsource', 'fdrive'].includes(t)) v += 1.2 + (fleetPower(st, i) > 0 ? 0.6 : 0);
  if (['advmine', 'advlabs', 'adveco', 'metasyn'].includes(t)) v += 0.8 * R.owned(st, i).reduce((a, k) => a + R.sector(st.map[k]).sq.filter(s => s.adv).length, 0);
  if (['qgrid', 'robotics'].includes(t)) v += 2;
  if (t === 'nanobots' || t === 'starbase') v += 0.6;
  if (t === 'monolith') v += st.rounds - st.round >= 2 ? 1.5 : 0;
  return v / R.techCost(P, t);
}
/** Qué tan bueno es un desarrollo o una evolución para `i` ahora, por cada recurso que cuesta (comparable con techValue). */
function studyValue(st, i, a) {
  const X = a.type === 'develop' ? D.DEVELOPMENTS[a.id] : D.EVOLUTIONS[a.id], left = Math.max(0, st.rounds - st.round), frac = left / st.rounds;
  const cost = Object.values(X.cost).reduce((x, y) => x + y, 0);
  let v = (X.vp || 0) * (1.8 + 1.6 * (1 - frac)) + (X.colony || 0) * 0.8 * frac + (X.discs || 0) * 1.6 * frac + (X.rep ? 1.5 : 0) + (X.cheap || 0) * 2 * frac;
  v += Object.values(X.prod || {}).reduce((x, y) => x + y, 0) * left * 0.35;
  if (X.museum) v += R.owned(st, i).filter(k => R.sector(st.map[k]).art).length + 0.5;
  if (X.hull || X.init) v += (fleetPower(st, i) > 0 ? 1.6 : 0.6) * frac + 0.4;
  return v / cost;
}
/** Objetivos militares: celdas con enemigos o neutrales al alcance, con la flota que puede llegar y la chance de ganar. */
function attackPlans(st, i, rng) {
  const P = st.players[i], plans = [];
  const reach = new Map();
  for (const m of R.moveOptions(st, i)) { const k = D.key(...m.to); if (!reach.has(k)) reach.set(k, []); reach.get(k).push(m); }
  for (const [k, moves] of reach) {
    const c = st.map[k]; if (!R.hostiles(st, c, i)) continue;
    const extra = []; const used = new Map();
    for (const m of moves) { const src = st.map[D.key(m.q, m.r)], n = R.myShips(src, i).filter(s => s.type === m.ship).length; const ku = D.key(m.q, m.r) + m.ship; if ((used.get(ku) || 0) < n) { used.set(ku, (used.get(ku) || 0) + 1); extra.push(m.ship); } }
    const enemies = [...(c.npc.length && !(R.flags(P).ancientFriends && c.npc.every(n => n.type === 'ancient')) ? groups(st, c, 'N') : []), ...[...new Set(c.ships.filter(s => s.pl !== i).map(s => s.pl))].flatMap(pl => groups(st, c, pl))];
    const mine = groups(st, c, i, extra.slice(0, R.species(P).acts.move));
    const p = winChance(mine, enemies, rng, 30);
    plans.push({ k, p, value: cellValue(c) + (c.owner != null && c.owner !== i ? 2 : 0) + c.npc.reduce((a, n) => a + D.NPC[n.type].rep * 0.5, 0), moves });
  }
  return plans.sort((a, b) => b.p * b.value - a.p * a.value);
}
/** La mejor mejora de pieza: la que más sube el poder de su nave (o null), sobre todo de las naves que ya tiene. */
function bestUpgrade(st, i) {
  const P = st.players[i]; let best = null, bv = 0.05;
  for (const u of R.upgradeOptions(st, i)) {
    const before = shipPower(R.blueprint(P, u.ship)), bp = P.bp[u.ship].slice(); bp[u.slot] = u.part;
    const after = shipPower(R.blueprint({ ...P, bp: { ...P.bp, [u.ship]: bp } }, u.ship));
    const weight = R.shipCount(st, i, u.ship) || (R.buildOptions(st, i).some(b => b.what === u.ship) ? 0.3 : 0.05); const gain = (after - before) / Math.max(0.3, before) * weight;
    if (gain > bv) { bv = gain; best = u; }
  }
  return best;
}
function bestBuild(st, i, rng) {
  const P = st.players[i], opts = R.buildOptions(st, i); if (!opts.length) return null;
  const home = P.home, plans = attackPlans(st, i, rng);
  const prefer = ['dreadnought', 'cruiser', 'interceptor', 'starbase'].filter(t => opts.some(o => o.what === t));
  const mono = opts.find(o => o.what === 'monolith'); if (mono && st.round >= st.rounds - 3) return mono;
  const orb = opts.find(o => o.what === 'orbital'); if (orb && st.round <= st.rounds - 3 && rng.int(2)) return orb;
  const want = fleetPower(st, i) < 6 || plans.some(p => p.p < 0.7 && p.value >= 3) || threat(st, i) > 0;
  if (!want || !prefer.length) return null;
  const t = prefer[0]; const at = opts.filter(o => o.what === t);
  return at.find(o => D.key(o.q, o.r) === home) || at[0];
}
/** Cuántas naves enemigas hay al lado de los sectores propios. */
function threat(st, i) {
  let t = 0;
  for (const k of R.owned(st, i)) { const [q, r] = D.unkey(k); for (let d = 0; d < 6; d++) { const c = st.map[D.key(...R.neighbor(q, r, d))]; if (c) t += c.ships.filter(s => s.pl !== i).length; } }
  return t;
}

/** Jugada rápida (para simular y para el nivel fácil): prioridades simples con algo de azar. */
export function quickMove(st, seat, rng) {
  const L = choices(st, seat); if (!L.length) return null;
  const by = t => L.filter(a => a.type === t), rnd = l => l[rng.int(l.length)];
  if (st.phase === 'bankrupt') return by('trade')[0] || by('abandon')[0] || L[0];
  if (st.phase === 'retreat') return by('stay')[0] || L[0];
  if (st.proposal) return { type: rng.int(2) ? 'treatyYes' : 'treatyNo' };
  if (st.players[seat].passed && !st.pending) return by('pass')[0] || L[0];
  const p = st.pending;
  if (p?.kind === 'explore' && p.t != null) { const pl = by('place'); const inf = pl.filter(a => a.inf); return inf.length && healthy(st, seat) ? rnd(inf) : pl.length ? rnd(pl) : L[0]; }
  if (p?.kind === 'discovery') return { type: 'discovery', use: st.round <= st.rounds - 3 };
  const col = by('colonize'); if (col.length) return rnd(col);
  if (p) {
    const sub = L.filter(a => !['done', 'colonize', 'trade', 'abandon'].includes(a.type));
    if (p.kind === 'influence') { const c = by('claim'); return c.length && healthy(st, seat) ? rnd(c) : by('done')[0]; }
    return sub.length && rng.int(4) ? rnd(sub) : by('done')[0];
  }
  const acts = L.filter(a => a.type !== 'pass' && a.type !== 'colonize' && a.type !== 'treaty' && a.type !== 'alliance');
  if (acts.length && healthy(st, seat) && rng.int(4)) return rnd(acts);
  return by('pass')[0] || rnd(L);
}

export function policy(st, seat, level, rng) {
  const L = choices(st, seat); if (!L.length) return null;
  if (L.length === 1) return L[0];
  if (level === 'facil') return rng.int(10) < 3 ? L[rng.int(L.length)] : quickMove(st, seat, rng);
  return medio(st, seat, L, rng);
}
function medio(st, seat, L, rng) {
  const by = t => L.filter(a => a.type === t), P = st.players[seat], p = st.pending;
  if (st.phase === 'bankrupt') return by('trade')[0] || by('abandon').sort((a, b) => cellValue(st.map[D.key(a.q, a.r)]) - cellValue(st.map[D.key(b.q, b.r)]))[0] || L[0];
  if (st.phase === 'retreat') {
    // retirarse si quedarse da poca chance de ganar
    const it = st.retreatQ[0], c = st.map[it.k], enemies = [...(c.npc.length ? groups(st, c, 'N') : []), ...[...new Set(c.ships.filter(s => s.pl !== seat && !R.allied(st, s.pl, seat)).map(s => s.pl))].flatMap(pl => groups(st, c, pl))];
    const pWin = winChance(groups(st, c, seat), enemies, rng, 40);
    return pWin < 0.35 && by('retreat').length ? by('retreat')[0] : { type: 'stay' };
  }
  if (st.proposal) {
    const from = st.proposal.from, best = Math.max(...st.players.map((_, i) => R.vp(st, i)));
    // alianza: conviene si el otro no está muy por debajo (se suma el promedio)
    if (st.proposal.kind === 'alliance') return { type: R.vp(st, from) >= R.vp(st, seat) - 2 ? 'treatyYes' : 'treatyNo' };
    // aceptar embajadores de quien no va ganando
    return { type: R.vp(st, from) < best || R.vp(st, from) <= R.vp(st, seat) ? 'treatyYes' : 'treatyNo' };
  }
  if (p?.kind === 'discovery') return { type: 'discovery', use: st.round <= st.rounds - 2 };
  if (p?.kind === 'explore' && p.t != null) return bestByEval(st, seat, L, rng);
  const col = by('colonize');
  if (col.length) return col.reduce((b, a) => (score(a) > score(b) ? a : b));
  if (p) {
    const done = { type: 'done' };
    if (!(p.left > 0)) return done; // ya no quedan activaciones en esta acción
    switch (p.kind) {
      case 'explore': return healthy(st, seat) && by('explore').length ? by('explore')[0] : done;
      case 'influence': { const c = by('claim').sort((a, b) => cellValue(st.map[D.key(b.q, b.r)]) - cellValue(st.map[D.key(a.q, a.r)])); return c.length && healthy(st, seat) ? c[0] : done; }
      case 'research': {
        const r = [...by('research').map(a => [techValue(st, seat, a.tech), a]), ...[...by('develop'), ...by('evolve')].map(a => [studyValue(st, seat, a), a])].sort((a, b) => b[0] - a[0]);
        return r.length && r[0][0] > 0.12 ? r[0][1] : done;
      }
      case 'upgrade': { const u = bestUpgrade(st, seat); return u ? { type: 'setPart', ...u } : done; }
      case 'build': { const b = bestBuild(st, seat, rng); return b ? { type: 'build', ...b } : done; }
      case 'move': {
        const plan = attackPlans(st, seat, rng).find(x => x.p >= 0.6);
        if (!plan) return done;
        const m = plan.moves[0]; return { type: 'move', q: m.q, r: m.r, ship: m.ship, to: m.to };
      }
    }
    return done;
  }
  // proponer embajadores (gratis) a un vecino que no va ganando
  const tr = by('treaty').filter(a => R.vp(st, a.to) <= R.vp(st, seat) + 2);
  if (tr.length) return tr[0];
  // alianza con un aliado que va igual o mejor (se gana con el promedio)
  const al = by('alliance').filter(a => R.vp(st, a.to) >= R.vp(st, seat) - 1);
  if (al.length) return al[0];
  const plans = attackPlans(st, seat, rng);
  // ya pasó: reaccionar solo si hay un ataque bueno o una amenaza
  if (P.passed) {
    const rx = w => by('react').find(a => a.what === w);
    if (plans.some(x => x.p >= 0.75) && rx('move')) return rx('move');
    if (threat(st, seat) && rx('build') && bestBuild(st, seat, rng)) return rx('build');
    return by('pass')[0] || L[0];
  }
  // acción principal: puntuar cada opción
  const opts = [];
  const good = plans.find(x => x.p >= 0.7);
  if (good && by('action').some(a => a.what === 'move')) opts.push([3 + good.value * good.p, { type: 'action', what: 'move' }]);
  if (healthy(st, seat)) {
    if (by('explore').length) opts.push([2.6 + (st.round <= 4 ? 1 : 0), by('explore')[0]]);
    if (R.claimTargets(st, seat).length && by('influence').length) opts.push([2.4 + Math.max(...R.claimTargets(st, seat).map(([q, r]) => cellValue(st.map[D.key(q, r)]))) * 0.5, by('influence')[0]]);
  }
  const rs = R.researchOptions(st, seat);
  const study = [...R.developOptions(st, seat).map(id => studyValue(st, seat, { type: 'develop', id })), ...R.evolveOptions(st, seat).map(id => studyValue(st, seat, { type: 'evolve', id }))];
  if ((rs.length || study.length) && by('action').some(a => a.what === 'research') && healthy(st, seat)) { const tv = Math.max(0, ...rs.map(t => techValue(st, seat, t)), ...study); if (tv > 0.3) opts.push([1.2 + tv * 3, { type: 'action', what: 'research' }]); }
  const bb = bestBuild(st, seat, rng);
  if (bb && by('action').some(a => a.what === 'build') && (healthy(st, seat) || threat(st, seat))) opts.push([2.1 + (threat(st, seat) ? 1.5 : 0) + (plans.some(x => x.p < 0.7 && x.value >= 3) ? 0.6 : 0), { type: 'action', what: 'build' }]);
  const up = bestUpgrade(st, seat);
  if (up && by('action').some(a => a.what === 'upgrade') && (healthy(st, seat) || threat(st, seat))) opts.push([1.6 + Math.min(1.5, fleetPower(st, seat) / 10), { type: 'action', what: 'upgrade' }]);
  if (!opts.length) return by('pass')[0] || L[0];
  if (!healthy(st, seat, 0) && !good && !threat(st, seat)) return by('pass')[0] || opts[0][1];
  opts.sort((a, b) => b[0] - a[0]);
  return opts[0][1];
  function score(a) { const k = P.k[a.res]; return (D.TRACK[Math.min(D.CUBES, k + 1)] - D.TRACK[Math.min(D.CUBES, k)]) * (a.res === 'creditos' ? 1.5 : 1); }
}
function bestByEval(st, seat, L, rng) {
  let bv = -Infinity, ba = L[0];
  for (const a of L) {
    const next = R.applyAction(st, { ...a, by: seat }, rng);
    if (!next || next === st) continue;
    const v = evaluate(next, seat) + rng.int(1000) * 1e-7;
    if (v > bv) { bv = v; ba = a; }
  }
  return ba;
}
/** El ultra no busca dentro de una acción ya elegida: ahí decide como el medio. */
export function fixed(st, seat, rng) {
  if (st.phase === 'bankrupt' || st.phase === 'retreat' || st.proposal || (st.pending && !(st.pending.kind === 'explore' && st.pending.t != null))) return medio(st, seat, choices(st, seat), rng);
  return null;
}

/** ¿Es una decisión de adentro de algo ya elegido? (qué investigar, construir o mover, dónde poner el sector, quiebra, retirada…) */
const inner = st => st.phase === 'bankrupt' || st.phase === 'retreat' || !!st.proposal || !!st.pending;
const srng = createRng(77);
/**
 * Las jugadas que mira la búsqueda. En las decisiones de adentro de una acción hay una sola: la del medio. Así la búsqueda
 * compara acciones bien ejecutadas (si las hiciera al azar, investigar o construir parecerían malas y el ultra pasaría de más)
 * y gasta el tiempo en lo que importa: qué acción hacer y cuándo pasar.
 */
export function legal(st, seat) {
  const L = choices(st, seat);
  if (L.length <= 1 || !inner(st)) return L;
  const a = medio(st, seat, L, srng); return a ? [a] : L;
}
export const rolloutDepth = st => 8 * st.players.length;
export const rolloutPolicy = (st, seat, rng) => (inner(st) ? medio(st, seat, choices(st, seat), rng) : quickMove(st, seat, rng));
export const reuse = 0.3;

// ───────── primera opinión para la búsqueda del ultra ─────────
// La jugada que elegiría el medio arranca con ventaja y las demás según cómo queda la evaluación después de hacerlas.
// Con eso la búsqueda gasta el tiempo mirando adelante las jugadas buenas (como en Comarca y La Isla) y, aunque tenga poco
// tiempo para pensar, no juega peor que el medio.
let priorCache = { st: null, key: null };
const actKey = a => { const { by, ...r } = a; return JSON.stringify(r); };
export function prior(st, a, seat, rng) {
  if (priorCache.st !== st) { const m = medio(st, seat, choices(st, seat), rng); priorCache = { st, key: m ? actKey(m) : null }; }
  if (actKey(a) === priorCache.key) return 0.97;
  const next = R.applyAction(st, { ...a, by: seat }, rng);
  return !next || next === st ? 0 : 0.85 * evaluate(next, seat);
}
export const priorVisits = 30;
export const rootWidth = 8;
