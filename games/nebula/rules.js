// games/nebula/rules.js — reglas de Nébula (motor puro, sin DOM): el estado es JSON y cada jugada pasa por applyAction.
//
// Etapa 1 (ver docs/plan-galaxia.md): mapa de hexágonos por anillos, explorar girando el sector, influir, colonizar con naves
// colonia, tres recursos con pistas de población, discos de influencia con mantenimiento creciente, quiebra, 8 rondas y puntaje.
// Todavía sin naves de guerra, combate ni tecnología: los sectores defendidos (Antiguos, Guardianes, el Núcleo) no se pueden tomar.
//
// Una ronda: Acciones (de a una por turno, o pasar) → Mantenimiento (créditos − costo de los discos usados; si no alcanza, quiebra)
// → Producción (ciencia y metal) → Limpieza (vuelven los discos de las acciones y las naves colonia).
import { createRng, defaultRng, shuffle, randomSeed } from '../../core/rng.js';
import * as D from './data.js';

export const { RES, RES_NAME, TRACK, CUBES, UPKEEP, DIRS, key, unkey, ringOf } = D;

let RNG = null;
function withRng(rng, fn) { const prev = RNG; RNG = rng; try { return fn(); } finally { RNG = prev; } }
const clone = x => JSON.parse(JSON.stringify(x));

// ───────── partida nueva ─────────
export function newGame(opts, rng = createRng(opts.seed ?? randomSeed())) { return withRng(rng, () => newGame0(opts)); }
function newGame0({ players, short = false, rounds }) {
  const N = players.length;
  const st = { v: 3, game: 'nebula', short, rounds: rounds ?? (short ? 6 : 8), round: 1, phase: 'actions', map: {}, piles: {}, discs: [], discarded: [], players: [], cur: 0, start: 0, firstPass: null, pending: null, broke: [], log: [], events: [], winner: null };
  st.players = players.map((p, i) => ({ name: p.name, color: p.color, res: { metal: D.START.metal, ciencia: D.START.ciencia, creditos: D.START.creditos }, k: { metal: 0, ciencia: 0, creditos: 0 }, discs: D.START.discs, onActions: 0, colony: D.START.colony, colonyUsed: 0, passed: false, kept: [], used: [], home: null }));
  // el Núcleo en el centro
  addCell(st, 0, 0, 1, 0, null);
  // mundos de origen (anillo II) y Guardianes en los lugares que sobran
  const slots = D.HOME_SLOTS[Math.min(6, N)], guardians = shuffle(RNG, D.SECTORS.filter(s => s.guardian).map(s => s.id));
  D.HOMES.forEach(([q, r], slot) => {
    const i = slots.indexOf(slot);
    if (i >= 0) {
      const c = addCell(st, q, r, 221 + i, 0, i), P = st.players[i]; P.home = key(q, r);
      // un cubo en cada lugar común del mundo de origen (sale de su pista)
      D.SECTOR[221 + i].sq.forEach((s, j) => { if (!s.adv && s.r !== 'gris') { c.pop[j] = { pl: i, r: s.r }; P.k[s.r]++; } });
    } else if (guardians.length) addCell(st, q, r, guardians.pop(), 0, null);
  });
  // las pilas de cada anillo (sin orden: se saca al azar al explorar) y los descubrimientos
  const n = D.PILES[Math.min(6, N)];
  for (const ring of [1, 2, 3]) st.piles[ring] = shuffle(RNG, D.sectorsOfRing(ring).map(s => s.id)).slice(0, short && ring === 3 ? Math.ceil(n[ring] / 2) : n[ring]).sort((a, b) => a - b);
  st.discs = D.DISCOVERIES.flatMap((d, i) => Array(d.n).fill(i));
  for (const c of Object.values(st.map)) if (D.SECTOR[c.t].disc) c.disc = drawDisc(st);
  st.start = st.cur = 0;
  log(st, `Empieza la partida: ${st.rounds} rondas`);
  return st;
}
function addCell(st, q, r, t, rot, owner) {
  const S = D.SECTOR[t];
  return (st.map[key(q, r)] = { t, rot, owner, pop: S.sq.map(() => null), disc: null, def: S.def });
}
const drawDisc = st => (st.discs.length ? st.discs.splice(RNG.int(st.discs.length), 1)[0] : null);
function log(st, t) { st.log.push(t); if (st.log.length > 80) st.log.shift(); }
function ev(st, e) { st.events.push(e); }

// ───────── consultas ─────────
export const sector = c => D.SECTOR[c.t];
/** ¿El sector de la celda tiene agujero de gusano hacia el lado `dir` (0..5)? Depende de cómo se lo giró. */
export const open = (c, dir) => sector(c).wh[(dir - c.rot + 6) % 6];
export const neighbor = (q, r, d) => [q + DIRS[d][0], r + DIRS[d][1]];
/** ¿Dos celdas vecinas están conectadas (agujero de los dos lados)? */
export function connected(st, q, r, d) {
  const a = st.map[key(q, r)], [q2, r2] = neighbor(q, r, d), b = st.map[key(q2, r2)];
  return !!(a && b && open(a, d) && open(b, (d + 3) % 6));
}
export const owned = (st, i) => Object.entries(st.map).filter(([, c]) => c.owner === i).map(([k]) => k);
/** Discos afuera de la pista (en sectores y en acciones) y los que quedan para usar. */
export const discsOut = (st, i) => owned(st, i).length + st.players[i].onActions;
export const discsLeft = (st, i) => st.players[i].discs - discsOut(st, i);
export const upkeep = (st, i) => D.UPKEEP[Math.min(D.UPKEEP.length - 1, discsOut(st, i))];
export const production = (st, i) => Object.fromEntries(RES.map(r => [r, TRACK[st.players[i].k[r]]]));
const canAfford = (st, i) => discsLeft(st, i) > 0;

/** Lugares vacíos que `i` puede explorar: vecinos de un sector suyo por un lado con agujero, con sectores en la pila de ese anillo. */
export function exploreTargets(st, i) {
  const out = new Set();
  for (const k of owned(st, i)) {
    const [q, r] = unkey(k), c = st.map[k];
    for (let d = 0; d < 6; d++) {
      if (!open(c, d)) continue;
      const [q2, r2] = neighbor(q, r, d), ring = ringOf(q2, r2);
      if (ring < 1 || ring > D.MAX_RING || st.map[key(q2, r2)] || !st.piles[ring]?.length) continue;
      out.add(key(q2, r2));
    }
  }
  return [...out].map(unkey);
}
/** Giros posibles para poner el sector `t` en (q, r): que conecte con al menos un sector de `i`. */
export function validRotations(st, i, t, q, r) {
  const S = D.SECTOR[t], out = [];
  for (let rot = 0; rot < 6; rot++) {
    const fake = { t, rot };
    for (let d = 0; d < 6; d++) {
      const [q2, r2] = neighbor(q, r, d), b = st.map[key(q2, r2)];
      if (b && b.owner === i && open(fake, d) && open(b, (d + 3) % 6)) { out.push(rot); break; }
    }
  }
  return S ? out : [];
}
/** Sectores libres que `i` puede tomar con influencia: sin defensores y conectados a uno suyo. */
export function claimTargets(st, i) {
  const out = [];
  for (const [k, c] of Object.entries(st.map)) {
    if (c.owner != null || c.def) continue;
    const [q, r] = unkey(k);
    for (let d = 0; d < 6; d++) { const [q2, r2] = neighbor(q, r, d), b = st.map[key(q2, r2)]; if (b && b.owner === i && connected(st, q, r, d)) { out.push([q, r]); break; } }
  }
  return out;
}
/** Lugares de población libres en sectores de `i` y qué cubo puede ir en cada uno. */
export function colonySpots(st, i) {
  const out = [], P = st.players[i];
  if (P.colonyUsed >= P.colony) return out;
  for (const k of owned(st, i)) {
    const c = st.map[k], [q, r] = unkey(k);
    sector(c).sq.forEach((s, j) => {
      if (c.pop[j] || s.adv) return; // los lugares avanzados necesitan tecnología (etapa 3)
      for (const res of s.r === 'gris' ? RES : [s.r]) if (P.k[res] < CUBES) out.push({ q, r, i: j, res });
    });
  }
  return out;
}
export function vp(st, i) {
  let s = 0;
  for (const c of Object.values(st.map)) if (c.owner === i) s += sector(c).vp + (sector(c).art ? 1 : 0);
  return s + D.DISC_VP * st.players[i].kept.length;
}
export function breakdown(st, i) {
  const cells = Object.values(st.map).filter(c => c.owner === i);
  return { Sectores: cells.reduce((a, c) => a + sector(c).vp, 0), Artefactos: cells.filter(c => sector(c).art).length, Descubrimientos: D.DISC_VP * st.players[i].kept.length };
}

// ───────── quién juega ─────────
export function actors(st) {
  if (st.phase === 'over') return [];
  if (st.phase === 'bankrupt') return [...st.broke];
  return [st.cur];
}
export function allowed(st, seat, a) {
  if (st.phase === 'over') return false;
  if (st.phase === 'bankrupt') return st.broke.includes(seat);
  return seat === st.cur;
}

// ───────── jugadas legales ─────────
export function legalActions(st, seat) {
  if (!allowed(st, seat, {})) return [];
  const out = [], P = st.players[seat];
  const trades = gets => { for (const give of RES) if (P.res[give] >= D.START.trade) for (const get of gets) if (get !== give) out.push({ type: 'trade', give, get }); };
  if (st.phase === 'bankrupt') {
    trades(['creditos']);
    for (const k of owned(st, seat)) out.push({ type: 'abandon', ...qr(k) });
    if (!out.length) out.push({ type: 'settle' });
    return out;
  }
  const pend = st.pending;
  if (pend?.kind === 'explore') {
    const def = !!D.SECTOR[pend.t].def;
    for (const rot of validRotations(st, seat, pend.t, pend.q, pend.r)) { out.push({ type: 'place', rot, inf: false }); if (!def && canAfford(st, seat)) out.push({ type: 'place', rot, inf: true }); }
    out.push({ type: 'discardTile' });
    return out;
  }
  if (pend?.kind === 'discovery') return [{ type: 'discovery', use: true }, { type: 'discovery', use: false }];
  for (const s of colonySpots(st, seat)) out.push({ type: 'colonize', ...s });
  trades(RES);
  if (pend?.kind === 'influence') {
    if (pend.left > 0) {
      if (canAfford(st, seat)) for (const [q, r] of claimTargets(st, seat)) out.push({ type: 'claim', q, r });
      for (const k of owned(st, seat)) if (k !== P.home) out.push({ type: 'abandon', ...qr(k) });
    }
    out.push({ type: 'done' });
    return out;
  }
  if (canAfford(st, seat)) {
    for (const [q, r] of exploreTargets(st, seat)) out.push({ type: 'explore', q, r });
    out.push({ type: 'influence' });
  }
  out.push({ type: 'pass' });
  return out;
}
const qr = k => { const [q, r] = unkey(k); return { q, r }; };

// ───────── aplicar una jugada ─────────
export function applyAction(st0, a, rng = defaultRng()) { return withRng(rng, () => applyAction0(st0, a)); }
function applyAction0(st0, a) {
  const st = clone(st0); st.events = [];
  const by = a.by ?? st.cur, fail = () => st0;
  if (!Number.isInteger(by) || by < 0 || by >= st.players.length || !allowed(st, by, a)) return fail();
  const P = st.players[by], pend = st.pending;

  if (a.type === 'trade') {
    if (!RES.includes(a.give) || !RES.includes(a.get) || a.give === a.get || P.res[a.give] < D.START.trade) return fail();
    if (st.phase === 'bankrupt' && a.get !== 'creditos') return fail();
    P.res[a.give] -= D.START.trade; P.res[a.get]++;
    ev(st, { kind: 'trade', pl: by, give: a.give, get: a.get });
    if (st.phase === 'bankrupt') settleCheck(st, by);
    return st;
  }

  // ----- quiebra: hay que dejar los créditos en cero o más (cambiando recursos o abandonando sectores) -----
  if (st.phase === 'bankrupt') {
    if (a.type === 'abandon') {
      const c = st.map[key(a.q, a.r)]; if (!c || c.owner !== by) return fail();
      const before = upkeep(st, by); release(st, c); P.res.creditos += before - upkeep(st, by);
      log(st, `${P.name} abandona un sector por falta de créditos`);
      settleCheck(st, by); return st;
    }
    if (a.type === 'settle') { if (legalActions(st0, by).some(x => x.type !== 'settle')) return fail(); P.res.creditos = 0; settleCheck(st, by); return st; }
    return fail();
  }

  // ----- explorar: se da vuelta un sector del anillo y se decide si se pone (y cómo) -----
  if (pend?.kind === 'explore') {
    if (a.type === 'discardTile') { st.discarded.push(pend.t); log(st, `${P.name} descarta el sector que encontró`); st.pending = null; ev(st, { kind: 'discardTile', t: pend.t }); return nextTurn(st); }
    if (a.type !== 'place' || !validRotations(st, by, pend.t, pend.q, pend.r).includes(a.rot)) return fail();
    const S = D.SECTOR[pend.t];
    if (a.inf && (S.def || !canAfford(st, by))) return fail();
    const c = addCell(st, pend.q, pend.r, pend.t, a.rot, a.inf ? by : null);
    if (S.disc) c.disc = drawDisc(st);
    st.pending = null;
    log(st, `${P.name} descubre un sector nuevo${a.inf ? ' y lo toma' : ''}`);
    ev(st, { kind: 'place', q: pend.q, r: pend.r, t: pend.t, pl: by, inf: !!a.inf });
    if (a.inf && c.disc != null) { st.pending = { kind: 'discovery', q: pend.q, r: pend.r, after: null }; return st; }
    return nextTurn(st);
  }
  if (pend?.kind === 'discovery') {
    if (a.type !== 'discovery') return fail();
    const c = st.map[key(pend.q, pend.r)], d = c.disc; c.disc = null;
    if (a.use) {
      const fx = D.DISCOVERIES[d].fx;
      for (const r of RES) P.res[r] += fx[r] || 0;
      P.colony += fx.colony || 0; P.discs += fx.discs || 0; P.used.push(d);
      log(st, `${P.name} usa un descubrimiento: ${D.DISCOVERIES[d].txt}`);
    } else { P.kept.push(d); log(st, `${P.name} se guarda un descubrimiento (${D.DISC_VP} puntos)`); }
    ev(st, { kind: 'discovery', pl: by, use: !!a.use, d: a.use ? d : null });
    st.pending = pend.after;
    return st.pending ? st : nextTurn(st);
  }

  // ----- naves colonia: llevar un cubo de la pista a un planeta propio (no gasta acción) -----
  if (a.type === 'colonize') {
    const ok = colonySpots(st, by).some(s => s.q === a.q && s.r === a.r && s.i === a.i && s.res === a.res);
    if (!ok) return fail();
    st.map[key(a.q, a.r)].pop[a.i] = { pl: by, r: a.res }; P.k[a.res]++; P.colonyUsed++;
    log(st, `${P.name} coloniza un planeta (${RES_NAME[a.res].toLowerCase()})`);
    ev(st, { kind: 'colonize', pl: by, q: a.q, r: a.r, i: a.i, res: a.res });
    return st;
  }

  // ----- influir: hasta 2 veces poner o sacar un disco de un sector; además se enderezan 2 naves colonia -----
  if (pend?.kind === 'influence') {
    if (a.type === 'done') { st.pending = null; return nextTurn(st); }
    if (pend.left <= 0) return fail();
    if (a.type === 'claim') {
      if (!canAfford(st, by) || !claimTargets(st, by).some(([q, r]) => q === a.q && r === a.r)) return fail();
      const c = st.map[key(a.q, a.r)]; c.owner = by; pend.left--;
      log(st, `${P.name} toma un sector con su influencia`);
      ev(st, { kind: 'claim', pl: by, q: a.q, r: a.r });
      if (c.disc != null) st.pending = { kind: 'discovery', q: a.q, r: a.r, after: pend };
      return st;
    }
    if (a.type === 'abandon') {
      const k = key(a.q, a.r), c = st.map[k]; if (!c || c.owner !== by || k === P.home) return fail();
      release(st, c); pend.left--;
      log(st, `${P.name} retira su influencia de un sector`);
      ev(st, { kind: 'abandon', pl: by, q: a.q, r: a.r });
      return st;
    }
    return fail();
  }
  if (pend) return fail();

  switch (a.type) {
    case 'explore': {
      if (!canAfford(st, by) || !exploreTargets(st, by).some(([q, r]) => q === a.q && r === a.r)) return fail();
      const ring = ringOf(a.q, a.r), pile = st.piles[ring];
      const t = pile.splice(RNG.int(pile.length), 1)[0];
      P.onActions++;
      st.pending = { kind: 'explore', t, q: a.q, r: a.r };
      log(st, `${P.name} explora`);
      ev(st, { kind: 'explore', pl: by, q: a.q, r: a.r, t });
      return st;
    }
    case 'influence': {
      if (!canAfford(st, by)) return fail();
      P.onActions++; P.colonyUsed = Math.max(0, P.colonyUsed - 2);
      st.pending = { kind: 'influence', left: D.START.influence };
      ev(st, { kind: 'influence', pl: by });
      return st;
    }
    case 'pass': {
      if (P.passed) return fail();
      P.passed = true;
      if (st.firstPass == null) { st.firstPass = by; P.res.creditos += D.PASS_BONUS; log(st, `${P.name} pasa primero (+${D.PASS_BONUS} créditos y empieza la próxima ronda)`); }
      else log(st, `${P.name} pasa`);
      ev(st, { kind: 'pass', pl: by });
      return nextTurn(st);
    }
  }
  return fail();
}
/** Saca el disco de un sector: los cubos vuelven a sus pistas. */
function release(st, c) {
  c.pop.forEach((p, j) => { if (p) { st.players[p.pl].k[p.r]--; c.pop[j] = null; } });
  c.owner = null;
}

// ───────── turnos y rondas ─────────
function nextTurn(st) {
  const N = st.players.length;
  for (let k = 1; k <= N; k++) { const i = (st.cur + k) % N; if (!st.players[i].passed) { st.cur = i; return st; } }
  return upkeepPhase(st); // pasaron todos
}
function upkeepPhase(st) {
  st.broke = [];
  st.players.forEach((P, i) => {
    const inc = production(st, i).creditos, cost = upkeep(st, i);
    P.res.creditos += inc - cost;
    ev(st, { kind: 'upkeep', pl: i, income: inc, cost });
    if (P.res.creditos < 0) st.broke.push(i);
  });
  if (st.broke.length) { st.phase = 'bankrupt'; log(st, 'Quiebra: ' + st.broke.map(i => st.players[i].name).join(', ') + ' no llega a pagar el mantenimiento'); return st; }
  return production2(st);
}
function settleCheck(st, i) {
  if (st.players[i].res.creditos >= 0) st.broke = st.broke.filter(x => x !== i);
  if (!st.broke.length) production2(st);
}
function production2(st) {
  st.players.forEach((P, i) => { const p = production(st, i); P.res.ciencia += p.ciencia; P.res.metal += p.metal; });
  // limpieza
  for (const P of st.players) { P.onActions = 0; P.colonyUsed = 0; P.passed = false; }
  st.start = st.firstPass ?? st.start; st.firstPass = null; st.cur = st.start; st.phase = 'actions';
  st.round++;
  ev(st, { kind: 'round', round: st.round });
  if (st.round > st.rounds) return finish(st);
  log(st, `Ronda ${st.round}`);
  return st;
}
function finish(st) {
  st.phase = 'over'; st.round = st.rounds;
  const score = st.players.map((_, i) => vp(st, i)), best = Math.max(...score);
  const tied = score.map((s, i) => i).filter(i => score[i] === best);
  const tot = i => RES.reduce((a, r) => a + st.players[i].res[r], 0), bt = Math.max(...tied.map(tot));
  st.winners = tied.filter(i => tot(i) === bt); st.winner = st.winners[0];
  log(st, `Fin de la partida: gana ${st.winners.map(i => st.players[i].name).join(' y ')}`);
  ev(st, { kind: 'over' });
  return st;
}

// ───────── lo que ve cada uno ─────────
/** Las pilas (qué sectores quedan sin salir) y los descubrimientos guardados de los demás no se ven: solo cuántos hay. */
export function view(st, seat) {
  const v = clone(st);
  if (st.phase !== 'over') {
    v.pileCount = Object.fromEntries(Object.entries(st.piles).map(([r, p]) => [r, p.length])); delete v.piles;
    v.discsLeft = st.discs.length; delete v.discs;
    for (const c of Object.values(v.map)) if (c.disc != null) c.disc = -1; // hay un descubrimiento, pero boca abajo
    v.players.forEach((p, i) => { if (i !== seat) p.kept = p.kept.map(() => -1); });
  }
  v.seat = seat;
  return v;
}
