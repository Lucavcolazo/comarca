// games/nebula/rules.js — reglas de Nébula (motor puro, sin DOM): el estado es JSON y cada jugada pasa por applyAction.
//
// Una ronda: Acciones (de a una por turno, o pasar) → Combate (donde hay naves enemigas) → Mantenimiento (créditos − costo de los
// discos; si no alcanza, quiebra) → Producción (ciencia y metal) → Limpieza (vuelven los discos y las naves colonia, salen tecnologías).
//
// Acciones (cada una usa un disco de influencia; dentro de una acción se hacen varias "activaciones" según la especie):
//   explorar (dar vuelta sectores) · influir (tomar o soltar sectores) · investigar (comprar tecnología con ciencia) ·
//   mejorar (cambiar piezas de los planos de las naves) · construir (naves y estructuras con metal) · mover (naves por agujeros de gusano)
// Gratis en tu turno: colonizar (naves colonia) y cambiar recursos.
import { createRng, defaultRng, shuffle, randomSeed } from '../../core/rng.js';
import * as D from './data.js';

export const { RES, RES_NAME, TRACK, CUBES, UPKEEP, DIRS, key, unkey, ringOf } = D;

let RNG = null;
function withRng(rng, fn) { const prev = RNG; RNG = rng; try { return fn(); } finally { RNG = prev; } }
const clone = x => JSON.parse(JSON.stringify(x));

// ───────── partida nueva ─────────
export function newGame(opts, rng = createRng(opts.seed ?? randomSeed())) { return withRng(rng, () => newGame0(opts)); }
function newGame0({ players, short = false, rounds, species = [], exp = [], mental = false }) {
  const N = players.length;
  const st = { v: 3, game: 'nebula', short, exp: [...exp], maxRing: exp.includes('grande') ? 4 : D.MAX_RING, treaties: [], alliances: [], traitor: null, proposal: null, retreatQ: [], devPile: [], devMarket: [], warp: [], nova: null, anomaly: null, rounds: rounds ?? (short ? 6 : 8), round: 1, phase: 'actions', map: {}, piles: {}, discs: [], discarded: [], bag: [], market: [], repBag: [...D.REP_BAG], players: [], cur: 0, start: 0, firstPass: null, pending: null, broke: [], log: [], events: [], winner: null, shipSeq: 0 };
  st.players = players.map((p, i) => {
    const spId = D.SPECIES[species[i] ?? p.species] ? (species[i] ?? p.species) : 'humanos', S = D.SPECIES[spId];
    const P = { name: p.name, color: p.color, species: spId, extra: [], asked: [], res: { ...S.res }, k: { metal: 0, ciencia: 0, creditos: 0 }, discs: S.discs, onActions: 0, colony: S.colony, colonyUsed: 0, passed: false, kept: [], used: [], home: null, techs: { militar: [], red: [], nano: [] }, bp: {}, rep: [], queue: [], devs: [], evos: [] };
    for (const t of D.SHIP_TYPES) P.bp[t] = [...D.SHIPS[t].bp];
    for (const t of S.techs) gainTech(P, t);
    return P;
  });
  // el Núcleo en el centro
  addCell(st, 0, 0, 1, 0, null);
  // mundos de origen (anillo II) y Guardianes en los lugares que sobran
  const slots = D.HOME_SLOTS[Math.min(6, N)], guardians = shuffle(RNG, D.SECTORS.filter(s => s.guardian).map(s => s.id));
  D.HOMES.forEach(([q, r], slot) => {
    const i = slots.indexOf(slot);
    if (i >= 0) {
      const c = addCell(st, q, r, 221 + i, 0, i), P = st.players[i]; P.home = key(q, r);
      D.SECTOR[221 + i].sq.forEach((s, j) => { if (!s.adv && s.r !== 'gris') { c.pop[j] = { pl: i, r: s.r }; P.k[s.r]++; } });
      c.ships.push(newShip(st, i, D.SPECIES[P.species].start));
    } else if (guardians.length) addCell(st, q, r, guardians.pop(), 0, null);
  });
  // pilas de cada anillo, descubrimientos, tecnologías y reputación
  const n = D.PILES[Math.min(6, N)];
  for (let ring = 1; ring <= st.maxRing; ring++) st.piles[ring] = shuffle(RNG, D.sectorsOfRing(ring, exp).map(s => s.id)).slice(0, short && ring >= 3 ? Math.ceil(n[ring] / 2) : n[ring]).sort((a, b) => a - b);
  st.discs = D.DISCOVERIES.flatMap((d, i) => Array(d.n).fill(i));
  // mazo oculto (salas online con 2 o más personas, ver core/crypto/mental.js y docs/plan-secretos-nebula.md): los descubrimientos y
  // la reputación son posiciones de dos mazos cifrados por todos; qué es cada una lo sabe solo quien la tiene
  if (mental) { st.mental = true; st.discs = []; st.repBag = []; st.discDeck = D.DISC_TYPES.map((_, j) => j); st.repDeck = D.REP_BAG_MENTAL.map((_, j) => j); }
  for (const P of st.players) if (flags(P).startDisc) { const d = drawDisc(st); if (d != null) P.kept.push(d); }
  for (const c of Object.values(st.map)) if (D.SECTOR[c.t].disc) c.disc = drawDisc(st);
  st.bag = D.TECH_IDS.flatMap(t => Array(D.TECH_COPIES).fill(t));
  drawMarket(st, Math.ceil(D.MARKET_DRAW[Math.min(6, N)] * 1.5));
  if (exp.includes('raras')) { st.market.push(...D.RARE_IDS); st.market.sort(); }
  st.players.forEach(P => { for (let k = 0; k < (D.SPECIES[P.species].rep || 0); k++) gainRep(st, P, 1); });
  // expansiones
  if (exp.includes('desarrollos')) { st.devPile = shuffle(RNG, Object.keys(D.DEVELOPMENTS)); st.devMarket = st.devPile.splice(0, D.DEV_MARKET).sort(); }
  if (exp.includes('distorsion')) st.warp = [2, 3].flatMap(ring => shuffle(RNG, st.piles[ring].slice()).slice(0, D.WARP_SECTORS / 2)).sort((a, b) => a - b);
  if (exp.includes('supernova')) st.nova = { done: false }; // la ronda se tira al empezar cada ronda (no queda guardada: no hay nada que espiar)
  log(st, `Empieza la partida: ${st.rounds} rondas`);
  return st;
}
function addCell(st, q, r, t, rot, owner) {
  const S = D.SECTOR[t];
  const npc = S.def === 'ancient' ? Array.from({ length: D.NPC_COUNT[S.ring] || 1 }, () => ({ type: 'ancient', dmg: 0 })) : S.def === 'ancientHome' ? [{ type: 'ancientHome', dmg: 0 }, { type: 'ancient', dmg: 0 }] : S.def ? [{ type: S.def, dmg: 0 }] : [];
  return (st.map[key(q, r)] = { t, rot, owner, pop: S.sq.map(() => null), disc: null, def: S.def, npc, ships: [], orb: null, mono: null });
}
const newShip = (st, pl, type) => ({ id: ++st.shipSeq, pl, type, dmg: 0 });
const drawDisc = st => (st.mental ? (st.discDeck.length ? { j: st.discDeck.shift() } : null) : st.discs.length ? st.discs.splice(RNG.int(st.discs.length), 1)[0] : null);
/** Fichas de reputación para `P`: sin mazo oculto saca `n`, se queda la mejor y devuelve el resto; con mazo oculto le quedan para elegir (repKeep). */
function gainRep(st, P, n) {
  if (st.mental) { const got = st.repDeck.splice(0, n); if (got.length) (P.repDraw ||= []).push(...got); return; }
  const got = drawRep(st, n); if (!got.length) return;
  const best = Math.max(...got); keepRep(P, best); got.splice(got.indexOf(best), 1); st.repBag.push(...got);
}
/** Lo que vale una ficha de reputación guardada (un número, o { j, v } en el mazo oculto: v recién al mostrarla). */
export const repValue = x => (typeof x === 'number' ? Math.max(0, x) : x?.v ?? 0);
function drawMarket(st, n) { for (let i = 0; i < n && st.bag.length; i++) st.market.push(st.bag.splice(RNG.int(st.bag.length), 1)[0]); st.market.sort(); }
function drawRep(st, n) { const out = []; for (let i = 0; i < n && st.repBag.length; i++) out.push(st.repBag.splice(RNG.int(st.repBag.length), 1)[0]); return out; }
function keepRep(P, v) { if (P.rep.length < D.REP_SLOTS) P.rep.push(v); else { const m = Math.min(...P.rep); if (v > m) P.rep[P.rep.indexOf(m)] = v; } P.rep.sort((a, b) => b - a); }
function gainTech(P, t) {
  P.techs[D.TECHS[t].b].push(t);
  if (t === 'qgrid') P.discs += 2;
  if (t === 'robotics' || t === 'ansible') P.discs += 1;
}
function log(st, t) { st.log.push(t); if (st.log.length > 80) st.log.shift(); }
function ev(st, e) { st.events.push(e); }

// ───────── consultas ─────────
export const sector = c => D.SECTOR[c.t];
export const species = P => D.SPECIES[P.species];
export const flags = P => D.SPECIES[P.species].flags || {};
export const hasTech = (P, t) => D.BRANCHES.some(b => P.techs[b].includes(t));
export const open = (c, dir) => sector(c).wh[(dir - c.rot + 6) % 6];
export const neighbor = (q, r, d) => [q + DIRS[d][0], r + DIRS[d][1]];
/** ¿Dos celdas vecinas están conectadas? Agujero de los dos lados (o de uno solo, con el Generador de agujeros de `pl`). */
export function connected(st, q, r, d, pl = null) {
  const a = st.map[key(q, r)], [q2, r2] = neighbor(q, r, d), b = st.map[key(q2, r2)];
  if (!a || !b) return false;
  const oa = open(a, d), ob = open(b, (d + 3) % 6);
  return pl != null && hasTech(st.players[pl], 'wormgen') ? oa || ob : oa && ob;
}
export const allied = (st, a, b) => a !== b && Number.isInteger(a) && Number.isInteger(b) && (st.treaties || []).some(([x, y]) => (x === a && y === b) || (x === b && y === a));
/** Celdas a las que se llega desde (q, r) en un paso: vecinas conectadas por agujeros de gusano y, con portales, todos los demás portales. */
export function links(st, q, r, pl = null) {
  const out = [];
  for (let d = 0; d < 6; d++) if (connected(st, q, r, d, pl)) out.push(neighbor(q, r, d));
  const c = st.map[key(q, r)];
  if (c && sector(c).portal) for (const [k, o] of Object.entries(st.map)) if (o !== c && sector(o).portal) out.push(unkey(k));
  return out;
}
export const owned = (st, i) => Object.entries(st.map).filter(([, c]) => c.owner === i).map(([k]) => k);
export const discsOut = (st, i) => owned(st, i).length + st.players[i].onActions;
export const discsLeft = (st, i) => st.players[i].discs - discsOut(st, i);
export const upkeep = (st, i) => D.UPKEEP[Math.min(D.UPKEEP.length - 1, discsOut(st, i))];
export function production(st, i) {
  const P = st.players[i], out = Object.fromEntries(RES.map(r => [r, TRACK[Math.min(CUBES, P.k[r])]]));
  for (const x of [...(P.devs || []).map(d => D.DEVELOPMENTS[d]), ...(P.evos || []).map(e => D.EVOLUTIONS[e])]) for (const r of RES) out[r] += x.prod?.[r] || 0;
  return out;
}
/** Lo que suman los desarrollos y la evolución de `P` en un campo (hull, init, cheap…). */
const bonus = (P, k) => (P.devs || []).reduce((a, d) => a + (D.DEVELOPMENTS[d][k] || 0), 0) + (P.evos || []).reduce((a, e) => a + (D.EVOLUTIONS[e][k] || 0), 0);
export const canPay = (P, cost) => RES.every(r => P.res[r] >= (cost[r] || 0));
/** Cuántos sectores quedan en la pila de un anillo (en una vista se ve solo cuántos). */
const pileLeft = (st, ring) => st.piles?.[ring]?.length ?? st.pileCount?.[ring] ?? 0;
export const maxRing = st => st.maxRing ?? D.MAX_RING;
/** ¿El sector tiene distorsión temporal? */
export const isWarp = (st, c) => !!c && (st.warp || []).includes(c.t);
/** La alianza de `i` (o null): [a, b]. */
export const allianceOf = (st, i) => (st.alliances || []).find(t => t.includes(i)) || null;
const canAfford = (st, i) => discsLeft(st, i) > 0;
export const myShips = (c, i) => c.ships.filter(s => s.pl === i);
/** ¿En la celda hay alguien hostil para `i`? (otros jugadores o neutrales; los Vigías de Draco conviven con los Antiguos) */
export function hostiles(st, c, i) {
  const ally = flags(st.players[i]).ancientFriends;
  return c.ships.filter(s => s.pl !== i && !allied(st, s.pl, i)).length + c.npc.filter(n => !(ally && n.type === 'ancient')).length;
}
/** Celdas donde `i` tiene presencia: las que controla y las que tienen naves suyas. */
const presence = (st, i) => Object.entries(st.map).filter(([, c]) => c.owner === i || c.ships.some(s => s.pl === i)).map(([k]) => k);

/** Estadísticas de un plano: energía, iniciativa, movimiento, casco, computadoras, escudos y dados. */
export function blueprint(P, type) {
  const T = D.SHIPS[type], parts = P.bp[type].filter(Boolean).map(p => D.PARTS[p]);
  const sum = k => parts.reduce((a, p) => a + (p[k] || 0), 0);
  return {
    energy: T.e + sum('e'), init: T.init + sum('init') + (flags(P).initBonus || 0) + bonus(P, 'init'), move: T.static ? 0 : sum('move') + (sum('move') > 0 ? flags(P).moveBonus || 0 : 0), hull: sum('hull') + bonus(P, 'hull'), comp: sum('comp'), shield: sum('shield'),
    guns: parts.flatMap(p => p.guns || []), missiles: parts.flatMap(p => p.missiles || []),
  };
}
/** ¿El plano sirve? Energía no negativa y, si la nave se mueve, al menos un motor. */
export function validBlueprint(P, type, bp = P.bp[type]) {
  const tmp = { ...P, bp: { ...P.bp, [type]: bp } }, b = blueprint(tmp, type);
  return b.energy >= 0 && (D.SHIPS[type].static || b.move > 0) && bp.length === D.SHIPS[type].slots;
}
export const partsAvailable = P => Object.keys(D.PARTS).filter(p => (D.PARTS[p].extra ? (P.extra || []).includes(p) : !D.PARTS[p].tech || hasTech(P, D.PARTS[p].tech)));
export const shipCount = (st, i, type) => Object.values(st.map).reduce((a, c) => a + c.ships.filter(s => s.pl === i && s.type === type).length, 0);
export function buildCost(P, what) { const base = D.SHIPS[what]?.cost ?? D.STRUCTS[what].cost; return Math.max(1, base - (flags(P).cheapBuild || 0) - (hasTech(P, 'forge') ? 1 : 0) - bonus(P, 'cheap')); }
export function techCost(P, t) { const T = D.TECHS[t]; return Math.max(T.min, T.cost - P.techs[T.b].length); }

/** Lugares vacíos para explorar: vecinos de una celda con presencia de `i`, por un lado con agujero, con sectores en la pila de ese anillo. */
export function exploreTargets(st, i) {
  const out = new Set(), wg = hasTech(st.players[i], 'wormgen');
  for (const k of presence(st, i)) {
    const [q, r] = unkey(k), c = st.map[k];
    if (c.owner !== i && myShips(c, i).length === 0) continue;
    for (let d = 0; d < 6; d++) {
      if (!open(c, d) && !wg) continue;
      const [q2, r2] = neighbor(q, r, d), ring = ringOf(q2, r2);
      if (ring < 1 || ring > maxRing(st) || st.map[key(q2, r2)] || !pileLeft(st, ring)) continue;
      out.add(key(q2, r2));
    }
  }
  return [...out].map(unkey);
}
/** Giros posibles para poner el sector `t` en (q, r): que conecte con al menos una celda con presencia de `i`. */
export function validRotations(st, i, t, q, r) {
  const out = [], wg = hasTech(st.players[i], 'wormgen');
  for (let rot = 0; rot < 6; rot++) {
    const fake = { t, rot };
    for (let d = 0; d < 6; d++) {
      const [q2, r2] = neighbor(q, r, d), b = st.map[key(q2, r2)];
      if (!b || (b.owner !== i && !myShips(b, i).length)) continue;
      const oa = open(fake, d), ob = open(b, (d + 3) % 6);
      if (wg ? oa || ob : oa && ob) { out.push(rot); break; }
    }
  }
  return out;
}
/** Sectores que `i` puede tomar con influencia: libres, sin enemigos, y conectados a uno suyo o con naves suyas adentro. */
export function claimTargets(st, i) {
  const out = [], ally = flags(st.players[i]).ancientFriends;
  for (const [k, c] of Object.entries(st.map)) {
    if (c.owner != null) continue;
    if (c.npc.length && !(ally && c.npc.every(n => n.type === 'ancient'))) continue;
    if (c.ships.some(s => s.pl !== i)) continue;
    const [q, r] = unkey(k);
    const ok = myShips(c, i).length > 0 || links(st, q, r, i).some(([q2, r2]) => st.map[key(q2, r2)]?.owner === i);
    if (ok) out.push([q, r]);
  }
  return out;
}
/** ¿`i` puede poner población en un lugar así? (los avanzados necesitan su tecnología) */
function squareOk(P, s, res) {
  if (!s.adv) return s.r === 'gris' || s.r === res;
  if (s.r === 'gris') return hasTech(P, 'metasyn') && ({ metal: 'advmine', ciencia: 'advlabs', creditos: 'adveco' }[res] ? true : false);
  return s.r === res && hasTech(P, { metal: 'advmine', ciencia: 'advlabs', creditos: 'adveco' }[res]);
}
/** Lugares de población libres en sectores de `i` y qué cubo puede ir en cada uno (i = -1: el orbital). */
export function colonySpots(st, i) {
  const out = [], P = st.players[i];
  if (P.colonyUsed >= P.colony) return out;
  for (const k of owned(st, i)) {
    const c = st.map[k], [q, r] = unkey(k);
    if (c.ships.some(s => s.pl !== i)) continue; // no se coloniza donde hay naves enemigas
    sector(c).sq.forEach((s, j) => { if (c.pop[j]) return; for (const res of RES) if (squareOk(P, s, res) && P.k[res] < CUBES) out.push({ q, r, i: j, res }); });
    if (c.orb && c.orb.pl === i && !c.orb.pop) for (const res of ['ciencia', 'creditos']) if (P.k[res] < CUBES) out.push({ q, r, i: -1, res });
  }
  return out;
}
export function vp(st, i) { return Object.values(breakdown(st, i)).reduce((a, b) => a + b, 0); }
export function breakdown(st, i) {
  const P = st.players[i], cells = Object.values(st.map).filter(c => c.owner === i), fl = flags(P);
  const out = { Sectores: cells.reduce((a, c) => a + sector(c).vp, 0), Artefactos: cells.filter(c => sector(c).art).length, Descubrimientos: D.DISC_VP * P.kept.length, Reputación: P.rep.reduce((a, b) => a + repValue(b), 0), Monolitos: Object.values(st.map).filter(c => c.mono === i).length * D.STRUCTS.monolith.vp, Tecnología: D.BRANCHES.reduce((a, b) => a + D.BRANCH_VP[Math.min(7, P.techs[b].length)], 0) };
  const amb = (st.treaties || []).filter(t => t.includes(i)).length; if (amb) out.Embajadores = amb * D.AMB_VP;
  if (st.traitor === i) out.Traidor = D.TRAITOR_VP;
  if (fl.sectorVp) out.Especie = cells.length * fl.sectorVp;
  if (fl.ancientFriends) out.Especie = Object.values(st.map).reduce((a, c) => a + c.npc.filter(n => n.type === 'ancient').length, 0);
  if (fl.discVp) out.Especie = (out.Especie || 0) + P.kept.length * fl.discVp;
  if ((P.devs || []).length) out.Desarrollos = P.devs.reduce((a, d) => a + (D.DEVELOPMENTS[d].vp || 0), 0) + (P.devs.some(d => D.DEVELOPMENTS[d].museum) ? out.Artefactos : 0);
  if ((P.evos || []).length) out['Evolución'] = P.evos.reduce((a, e) => a + (D.EVOLUTIONS[e].vp || 0), 0);
  return out;
}
/** Puntaje final: con alianza, el promedio de los dos (redondeado para abajo); si no, los propios. */
export function finalScore(st, i) {
  const al = allianceOf(st, i);
  return al ? Math.floor(al.reduce((a, j) => a + vp(st, j), 0) / al.length) : vp(st, i);
}

// ───────── quién juega ─────────
export function actors(st) {
  if (st.phase === 'over') return [];
  if (st.phase === 'reveal') return revealing(st);
  if (st.phase === 'bankrupt') return [...st.broke];
  if (st.phase === 'retreat') return [st.retreatQ[0].pl];
  if (st.proposal) return [st.proposal.to];
  return [st.cur];
}
export function allowed(st, seat, a) {
  if (st.phase === 'over') return false;
  // con el mazo oculto, elegir qué ficha de reputación se queda se hace en cualquier momento (lo hace sola la compu de cada uno)
  if (a?.type === 'repKeep') return !!st.mental && !!st.players[seat]?.repDraw?.length;
  if (st.phase === 'reveal') return revealing(st).includes(seat);
  if (st.phase === 'bankrupt') return st.broke.includes(seat);
  if (st.phase === 'retreat') return seat === st.retreatQ[0]?.pl;
  if (st.proposal) return seat === st.proposal.to;
  return seat === st.cur;
}

// ───────── qué se puede hacer en cada acción ─────────
export function researchOptions(st, i) {
  const P = st.players[i];
  return [...new Set(st.market)].filter(t => !hasTech(P, t) && P.techs[D.TECHS[t].b].length < D.MAX_PER_BRANCH && P.res.ciencia >= techCost(P, t));
}
export function developOptions(st, i) { const P = st.players[i]; return (st.exp || []).includes('desarrollos') ? (st.devMarket || []).filter(d => canPay(P, D.DEVELOPMENTS[d].cost)) : []; }
export function evolveOptions(st, i) { const P = st.players[i]; return (st.exp || []).includes('evolucion') ? Object.keys(D.EVOLUTIONS).filter(e => !(P.evos || []).includes(e) && canPay(P, D.EVOLUTIONS[e].cost)) : []; }
/** ¿Hay algo para hacer con Investigar? (tecnologías, desarrollos o evolución) */
const canStudy = (st, i) => researchOptions(st, i).length + developOptions(st, i).length + evolveOptions(st, i).length > 0;
/** Alianzas (expansión): con quién puede aliarse `i` (ya tienen embajadores y ninguno está aliado). */
export function allianceTargets(st, i) {
  if (!(st.exp || []).includes('alianzas') || st.players.length < 4 || st.phase !== 'actions' || st.pending || st.proposal || st.cur !== i || allianceOf(st, i)) return [];
  const P = st.players[i];
  return st.players.map((_, j) => j).filter(j => j !== i && allied(st, i, j) && !allianceOf(st, j) && !(P.asked || []).includes(100 + j));
}
export function buildOptions(st, i) {
  const P = st.players[i], out = [];
  for (const k of owned(st, i)) {
    const c = st.map[k], [q, r] = unkey(k);
    if (c.ships.some(s => s.pl !== i) || c.npc.length) continue;
    for (const t of D.SHIP_TYPES) { const T = D.SHIPS[t]; if ((!T.tech || hasTech(P, T.tech)) && shipCount(st, i, t) < T.max && P.res.metal >= buildCost(P, t)) out.push({ q, r, what: t }); }
    if (!c.orb && hasTech(P, 'orbital') && P.res.metal >= buildCost(P, 'orbital')) out.push({ q, r, what: 'orbital' });
    if (c.mono == null && hasTech(P, 'monolith') && P.res.metal >= buildCost(P, 'monolith')) out.push({ q, r, what: 'monolith' });
  }
  return out;
}
export function upgradeOptions(st, i) {
  const P = st.players[i], parts = partsAvailable(P), out = [];
  for (const t of D.SHIP_TYPES) {
    if (D.SHIPS[t].tech && !hasTech(P, D.SHIPS[t].tech)) continue;
    P.bp[t].forEach((cur, slot) => {
      for (const p of [...parts, null]) {
        if (p === cur) continue;
        const bp = P.bp[t].slice(); bp[slot] = p;
        if (validBlueprint(P, t, bp)) out.push({ ship: t, slot, part: p });
      }
    });
  }
  return out;
}
/** ¿Las naves de `i` pueden salir de esta celda? Si hay enemigos, tienen que quedar trabadas tantas como enemigos. */
function canLeave(st, c, i) { const h = hostiles(st, c, i); return h === 0 || hasTech(st.players[i], 'cloak') || myShips(c, i).length > h; }
/** Destinos de una nave de tipo `type` de `i` que está en (q, r): por agujeros de gusano, hasta su movimiento, frenando donde hay enemigos. */
export function moveTargets(st, i, q, r, type) {
  const P = st.players[i], mv = blueprint(P, type).move, out = [];
  const c0 = st.map[key(q, r)];
  if (!mv || !c0 || !canLeave(st, c0, i)) return out;
  const seen = new Set([key(q, r)]); let frontier = [[q, r]];
  for (let step = 0; step < mv; step++) {
    const next = [];
    for (const [a, b] of frontier) for (const [q2, r2] of links(st, a, b, i)) {
      const k = key(q2, r2); if (seen.has(k)) continue; seen.add(k);
      out.push([q2, r2]);
      if (!hostiles(st, st.map[k], i)) next.push([q2, r2]); // donde hay enemigos se frena
    }
    frontier = next;
  }
  return out;
}
export function moveOptions(st, i) {
  const out = [];
  for (const k of presence(st, i)) {
    const c = st.map[k], [q, r] = unkey(k);
    for (const t of new Set(myShips(c, i).map(s => s.type))) for (const [q2, r2] of moveTargets(st, i, q, r, t)) out.push({ q, r, ship: t, to: [q2, r2] });
  }
  return out;
}

// ───────── jugadas legales ─────────
export function legalActions(st, seat) {
  if (!allowed(st, seat, {})) return [];
  const out = [], P = st.players[seat], rate = species(P).trade;
  const trades = gets => { for (const give of RES) if (P.res[give] >= rate) for (const get of gets) if (get !== give) out.push({ type: 'trade', give, get }); };
  if (st.phase === 'bankrupt') {
    trades(['creditos']);
    for (const k of owned(st, seat)) if (k !== P.home) out.push({ type: 'abandon', ...qr(k) }); // el mundo de origen no se pierde por deudas
    if (!out.length) out.push({ type: 'settle' });
    return out;
  }
  if (st.phase === 'reveal') return [...(P.repDraw?.length ? [{ type: 'repKeep', keep: P.repDraw[0] }] : []), ...P.rep.filter(x => x.v == null).map(x => ({ type: 'repShow', j: x.j }))];
  if (st.phase === 'retreat') {
    const it = st.retreatQ[0], [q, r] = unkey(it.k);
    return [...retreatTargets(st, seat, q, r).map(to => ({ type: 'retreat', to })), { type: 'stay' }];
  }
  if (st.proposal) return [{ type: 'treatyYes' }, { type: 'treatyNo' }];
  const pend = st.pending;
  if (pend?.kind === 'discovery') return [{ type: 'discovery', use: true }, { type: 'discovery', use: false }];
  if (pend?.kind === 'explore' && pend.t != null) {
    const def = !!D.SECTOR[pend.t].def;
    for (const rot of validRotations(st, seat, pend.t, pend.q, pend.r)) { out.push({ type: 'place', rot, inf: false }); if (!def && canAfford(st, seat)) out.push({ type: 'place', rot, inf: true }); }
    out.push({ type: 'discardTile' });
    return out;
  }
  for (const s of colonySpots(st, seat)) out.push({ type: 'colonize', ...s });
  trades(RES);
  if (pend) {
    if (pend.left > 0) {
      if (pend.kind === 'explore') for (const [q, r] of exploreTargets(st, seat)) out.push({ type: 'explore', q, r });
      if (pend.kind === 'influence') {
        if (canAfford(st, seat)) for (const [q, r] of claimTargets(st, seat)) out.push({ type: 'claim', q, r });
        for (const k of owned(st, seat)) if (k !== P.home) out.push({ type: 'abandon', ...qr(k) });
      }
      if (pend.kind === 'research') { for (const t of researchOptions(st, seat)) out.push({ type: 'research', tech: t }); for (const d of developOptions(st, seat)) out.push({ type: 'develop', id: d }); for (const e of evolveOptions(st, seat)) out.push({ type: 'evolve', id: e }); }
      if (pend.kind === 'build') for (const b of buildOptions(st, seat)) out.push({ type: 'build', ...b });
      if (pend.kind === 'upgrade') for (const u of upgradeOptions(st, seat)) out.push({ type: 'setPart', ...u });
      if (pend.kind === 'move') for (const m of moveOptions(st, seat)) out.push({ type: 'move', ...m });
    }
    out.push({ type: 'done' });
    return out;
  }
  for (const to of treatyTargets(st, seat)) out.push({ type: 'treaty', to });
  for (const to of allianceTargets(st, seat)) out.push({ type: 'alliance', to });
  if (P.passed) { // ya pasó: puede reaccionar (construir, mejorar o mover una vez) o seguir pasando
    if (canAfford(st, seat)) for (const [w, f] of [['upgrade', upgradeOptions], ['build', buildOptions], ['move', moveOptions]]) if (f(st, seat).length) out.push({ type: 'react', what: w });
    out.push({ type: 'pass' });
    return out;
  }
  if (canAfford(st, seat)) {
    for (const [q, r] of exploreTargets(st, seat)) out.push({ type: 'explore', q, r });
    out.push({ type: 'influence' });
    if (canStudy(st, seat)) out.push({ type: 'action', what: 'research' });
    if (upgradeOptions(st, seat).length) out.push({ type: 'action', what: 'upgrade' });
    if (buildOptions(st, seat).length) out.push({ type: 'action', what: 'build' });
    if (moveOptions(st, seat).length) out.push({ type: 'action', what: 'move' });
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
  const P = st.players[by], pend = st.pending, rate = species(P).trade;

  // ----- mazo oculto: quedarse con una ficha de reputación (y soltar otra si ya hay 4) -----
  if (a.type === 'repKeep') {
    const draw = P.repDraw || [];
    if (!draw.includes(a.keep)) return fail();
    if (P.rep.length >= D.REP_SLOTS) { // con 4 guardadas: suelta una (o descarta la nueva)
      if (a.drop !== a.keep) { const i = P.rep.findIndex(x => x.j === a.drop); if (i < 0) return fail(); P.rep.splice(i, 1); P.rep.push({ j: a.keep }); }
    } else P.rep.push({ j: a.keep });
    P.repDraw = []; // las demás quedan descartadas boca abajo
    ev(st, { kind: 'repKeep', pl: by });
    return st.phase === 'reveal' && !revealing(st).length ? finalize(st) : st;
  }
  // ----- al final, con el mazo oculto: cada uno muestra su reputación (la jugada trae las llaves: la sala comprueba qué era) -----
  if (st.phase === 'reveal') {
    if (a.type !== 'repShow') return fail();
    const x = P.rep.find(y => y.j === a.j);
    if (!x || x.v != null || !D.REP_BAG_MENTAL.includes(a.k)) return fail();
    x.v = a.k;
    ev(st, { kind: 'repShow', pl: by, v: a.k });
    return revealing(st).length ? st : finalize(st);
  }

  if (a.type === 'trade') {
    if (!RES.includes(a.give) || !RES.includes(a.get) || a.give === a.get || P.res[a.give] < rate) return fail();
    if (st.phase === 'bankrupt' && a.get !== 'creditos') return fail();
    if (pend && (pend.kind === 'discovery' || (pend.kind === 'explore' && pend.t != null))) return fail();
    P.res[a.give] -= rate; P.res[a.get]++;
    ev(st, { kind: 'trade', pl: by, give: a.give, get: a.get });
    if (st.phase === 'bankrupt') settleCheck(st, by);
    return st;
  }

  // ----- quiebra -----
  if (st.phase === 'bankrupt') {
    if (a.type === 'abandon') {
      const c = st.map[key(a.q, a.r)]; if (!c || c.owner !== by || key(a.q, a.r) === P.home) return fail();
      const before = upkeep(st, by); release(st, c); P.res.creditos += before - upkeep(st, by);
      log(st, `${P.name} abandona un sector por falta de créditos`);
      settleCheck(st, by); return st;
    }
    if (a.type === 'settle') { if (legalActions(st0, by).some(x => x.type !== 'settle')) return fail(); P.res.creditos = 0; settleCheck(st, by); return st; }
    return fail();
  }

  // ----- retirada antes del combate: la flota sale a un sector propio vecino, pero recibe una andanada al irse -----
  if (st.phase === 'retreat') {
    const it = st.retreatQ[0], [q, r] = unkey(it.k), c = st.map[it.k];
    if (a.type === 'retreat') {
      if (!Array.isArray(a.to) || !retreatTargets(st, by, q, r).some(([x, y]) => x === a.to[0] && y === a.to[1])) return fail();
      const shots = [];
      const mine = groupsOf(st, c, by);
      for (const side of factionsIn(st, c).filter(s => s !== by && isHostile(st, s, by))) for (const g of groupsOf(st, c, side)) { const dice = alive(g).flatMap(() => g.guns); if (dice.length) fire(g, mine, dice, shots); }
      const lost = { [by]: [] };
      for (const g of mine) for (const u of g.units) if (u.dmg > g.hull) lost[by].push(g.type);
      const leaving = c.ships.filter(s => s.pl === by && s.dmg <= blueprint(P, s.type).hull);
      c.ships = c.ships.filter(s => s.pl !== by);
      for (const s of leaving) s.dmg = 0;
      st.map[key(a.to[0], a.to[1])].ships.push(...leaving);
      log(st, `${P.name} retira su flota antes del combate${lost[by].length ? ` (pierde ${lost[by].length} nave${lost[by].length > 1 ? 's' : ''})` : ''}`);
      ev(st, { kind: 'battle', q, r, att: by, def: 'retirada', shots, lost, retreat: true, to: a.to });
    } else if (a.type !== 'stay') return fail();
    st.retreatQ.shift();
    while (st.retreatQ.length && !retreatTargets(st, st.retreatQ[0].pl, ...unkey(st.retreatQ[0].k)).length) st.retreatQ.shift();
    if (!st.retreatQ.length) { st.phase = 'actions'; return combatPhase(st); }
    return st;
  }
  // ----- diplomacia: responder una propuesta de embajadores -----
  if (st.proposal) {
    const pr = st.proposal;
    const al = pr.kind === 'alliance';
    if (a.type === 'treatyYes') {
      if (al) { st.alliances.push([pr.from, pr.to]); log(st, `${st.players[pr.from].name} y ${P.name} forman una alianza`); ev(st, { kind: 'alliance', a: pr.from, b: pr.to }); }
      else { st.treaties.push([pr.from, pr.to]); log(st, `${st.players[pr.from].name} y ${P.name} intercambian embajadores`); ev(st, { kind: 'treaty', a: pr.from, b: pr.to }); }
    } else if (a.type === 'treatyNo') { log(st, `${P.name} rechaza ${al ? 'la alianza' : 'los embajadores'} de ${st.players[pr.from].name}`); ev(st, { kind: 'treatyNo', a: pr.from, b: pr.to, alliance: al }); }
    else return fail();
    st.proposal = null; return st;
  }
  if (a.type === 'alliance') {
    if (!allianceTargets(st, by).includes(a.to)) return fail();
    P.asked.push(100 + a.to); st.proposal = { from: by, to: a.to, kind: 'alliance' };
    log(st, `${P.name} le propone una alianza a ${st.players[a.to].name}`); ev(st, { kind: 'allianceAsk', a: by, b: a.to });
    return st;
  }
  if (a.type === 'treaty') {
    if (!treatyTargets(st, by).includes(a.to)) return fail();
    P.asked.push(a.to); st.proposal = { from: by, to: a.to };
    log(st, `${P.name} le propone embajadores a ${st.players[a.to].name}`); ev(st, { kind: 'treatyAsk', a: by, b: a.to });
    return st;
  }

  // ----- descubrimiento: usarlo o guardarlo (2 puntos) -----
  if (pend?.kind === 'discovery') {
    if (a.type !== 'discovery') return fail();
    const c = st.map[key(pend.q, pend.r)];
    // con el mazo oculto el descubrimiento es una posición: para usarlo, la jugada dice cuál era (y la sala comprueba las llaves)
    if (st.mental && c.disc && a.use && (a.j !== c.disc.j || !D.DISCOVERIES[a.k])) return fail();
    const d = st.mental && c.disc ? (a.use ? a.k : c.disc) : c.disc; c.disc = null;
    if (d != null) {
      if (a.use) {
        const fx = D.DISCOVERIES[d].fx;
        for (const r of RES) P.res[r] += fx[r] || 0;
        P.colony += fx.colony || 0; P.discs += fx.discs || 0; P.used.push(d);
        if (fx.ship && shipCount(st, by, fx.ship) < D.SHIPS[fx.ship].max) c.ships.push(newShip(st, by, fx.ship));
        if (fx.part) (P.extra ||= []).push(fx.part);
        if (fx.tech) { const t = [...new Set(st.market)].filter(x => !hasTech(P, x) && P.techs[D.TECHS[x].b].length < D.MAX_PER_BRANCH).sort((x, y) => techCost(P, x) - techCost(P, y))[0]; if (t) { st.market.splice(st.market.indexOf(t), 1); gainTech(P, t); log(st, `y aprende ${D.TECHS[t].name}`); } }
        log(st, `${P.name} usa un descubrimiento: ${D.DISCOVERIES[d].txt}`);
      } else { P.kept.push(d); log(st, `${P.name} se guarda un descubrimiento (${D.DISC_VP} puntos)`); }
      ev(st, { kind: 'discovery', pl: by, use: !!a.use, d: a.use ? d : null });
    }
    st.pending = pend.after;
    return st.pending ? st : nextTurn(st);
  }

  // ----- explorar: elegir un lugar y dar vuelta un sector; girarlo y ponerlo (tomándolo o no) o descartarlo -----
  if (pend?.kind === 'explore' && pend.t != null) {
    if (a.type === 'discardTile') { st.discarded.push(pend.t); log(st, `${P.name} descarta el sector que encontró`); ev(st, { kind: 'discardTile', t: pend.t }); return afterActivation(st, { kind: 'explore', left: pend.left }); }
    if (a.type !== 'place' || !validRotations(st, by, pend.t, pend.q, pend.r).includes(a.rot)) return fail();
    const S = D.SECTOR[pend.t];
    if (a.inf && (S.def || !canAfford(st, by))) return fail();
    const c = addCell(st, pend.q, pend.r, pend.t, a.rot, a.inf ? by : null);
    if (S.disc) c.disc = drawDisc(st);
    log(st, `${P.name} descubre un sector nuevo${a.inf ? ' y lo toma' : ''}`);
    ev(st, { kind: 'place', q: pend.q, r: pend.r, t: pend.t, pl: by, inf: !!a.inf });
    const rest = { kind: 'explore', left: pend.left };
    if (a.inf && c.disc != null) { st.pending = { kind: 'discovery', q: pend.q, r: pend.r, after: rest.left > 0 && exploreTargets(st, by).length ? rest : null }; return st; }
    return afterActivation(st, rest);
  }

  // ----- colonizar (gratis) -----
  if (a.type === 'colonize') {
    const ok = colonySpots(st, by).some(s => s.q === a.q && s.r === a.r && s.i === a.i && s.res === a.res);
    if (!ok) return fail();
    const c = st.map[key(a.q, a.r)];
    if (a.i === -1) c.orb.pop = { pl: by, r: a.res }; else c.pop[a.i] = { pl: by, r: a.res };
    P.k[a.res]++; P.colonyUsed++;
    log(st, `${P.name} coloniza un planeta (${RES_NAME[a.res].toLowerCase()})`);
    ev(st, { kind: 'colonize', pl: by, q: a.q, r: a.r, i: a.i, res: a.res });
    return st;
  }

  // ----- activaciones dentro de una acción -----
  if (pend) {
    if (a.type === 'done') { st.pending = null; return nextTurn(st); }
    if (!(pend.left > 0)) return fail();
    const used = () => { pend.left--; return st; };
    switch (pend.kind) {
      case 'explore': {
        if (a.type !== 'explore' || !exploreTargets(st, by).some(([q, r]) => q === a.q && r === a.r)) return fail();
        return startExplore(st, by, a.q, a.r, pend.left - 1);
      }
      case 'influence': {
        if (a.type === 'claim') {
          if (!canAfford(st, by) || !claimTargets(st, by).some(([q, r]) => q === a.q && r === a.r)) return fail();
          const c = st.map[key(a.q, a.r)]; c.owner = by; used();
          log(st, `${P.name} toma un sector con su influencia`); ev(st, { kind: 'claim', pl: by, q: a.q, r: a.r });
          if (c.disc != null && !c.npc.length) st.pending = { kind: 'discovery', q: a.q, r: a.r, after: pend };
          return st;
        }
        if (a.type === 'abandon') {
          const k = key(a.q, a.r), c = st.map[k]; if (!c || c.owner !== by || k === P.home) return fail();
          release(st, c); used();
          log(st, `${P.name} retira su influencia de un sector`); ev(st, { kind: 'abandon', pl: by, q: a.q, r: a.r });
          return st;
        }
        return fail();
      }
      case 'research': {
        if (a.type === 'develop' || a.type === 'evolve') {
          const dev = a.type === 'develop', X = dev ? D.DEVELOPMENTS[a.id] : D.EVOLUTIONS[a.id];
          if (!(dev ? developOptions : evolveOptions)(st, by).includes(a.id)) return fail();
          for (const r of RES) P.res[r] -= X.cost[r] || 0;
          if (dev) { (P.devs ||= []).push(a.id); st.devMarket.splice(st.devMarket.indexOf(a.id), 1); if (st.devPile.length) { st.devMarket.push(st.devPile.shift()); st.devMarket.sort(); } }
          else (P.evos ||= []).push(a.id);
          P.colony += X.colony || 0; P.discs += X.discs || 0;
          if (X.rep) gainRep(st, P, X.rep);
          used();
          log(st, `${P.name} ${dev ? 'completa el desarrollo' : 'evoluciona:'} ${X.name}`); ev(st, { kind: dev ? 'develop' : 'evolve', pl: by, id: a.id });
          return st;
        }
        if (a.type !== 'research' || !researchOptions(st, by).includes(a.tech)) return fail();
        P.res.ciencia -= techCost(P, a.tech); st.market.splice(st.market.indexOf(a.tech), 1); gainTech(P, a.tech); used();
        log(st, `${P.name} investiga ${D.TECHS[a.tech].name}`); ev(st, { kind: 'research', pl: by, tech: a.tech });
        return st;
      }
      case 'upgrade': {
        if (a.type !== 'setPart' || !D.SHIPS[a.ship] || !(a.slot >= 0 && a.slot < D.SHIPS[a.ship].slots)) return fail();
        if (!upgradeOptions(st, by).some(u => u.ship === a.ship && u.slot === a.slot && u.part === (a.part ?? null))) return fail();
        P.bp[a.ship][a.slot] = a.part ?? null; used();
        log(st, `${P.name} mejora los planos de sus ${({ interceptor: 'interceptores', cruiser: 'cruceros', dreadnought: 'acorazados', starbase: 'bases estelares' })[a.ship]}`); ev(st, { kind: 'upgrade', pl: by, ship: a.ship });
        return st;
      }
      case 'build': {
        if (a.type !== 'build' || !buildOptions(st, by).some(b => b.q === a.q && b.r === a.r && b.what === a.what)) return fail();
        const c = st.map[key(a.q, a.r)];
        P.res.metal -= buildCost(P, a.what);
        if (D.SHIPS[a.what]) c.ships.push(newShip(st, by, a.what));
        else if (a.what === 'orbital') c.orb = { pl: by, pop: null };
        else c.mono = by;
        used();
        log(st, `${P.name} construye ${D.SHIPS[a.what]?.name ?? D.STRUCTS[a.what].name}`); ev(st, { kind: 'build', pl: by, q: a.q, r: a.r, what: a.what });
        return st;
      }
      case 'move': {
        if (a.type !== 'move' || !Array.isArray(a.to)) return fail();
        return moveShip(st, by, a.q, a.r, a.ship, a.to, used) || fail();
      }
    }
    return fail();
  }

  // ----- ya pasó: reaccionar (una construcción, mejora o movimiento) o seguir pasando -----
  if (P.passed) {
    if (a.type === 'pass') { ev(st, { kind: 'pass', pl: by, again: true }); return nextTurn(st); }
    if (a.type !== 'react') return fail();
    const opts = { upgrade: upgradeOptions, build: buildOptions, move: moveOptions }[a.what];
    if (!opts || !canAfford(st, by) || !opts(st, by).length) return fail();
    P.onActions++; st.pending = { kind: a.what, left: 1, react: true };
    log(st, `${P.name} reacciona`); ev(st, { kind: 'action', pl: by, what: a.what, react: true });
    return st;
  }
  // ----- empezar una acción (usa un disco) -----
  switch (a.type) {
    case 'explore': {
      if (!canAfford(st, by) || !exploreTargets(st, by).some(([q, r]) => q === a.q && r === a.r)) return fail();
      P.onActions++;
      return startExplore(st, by, a.q, a.r, species(P).acts.explore - 1);
    }
    case 'influence': {
      if (!canAfford(st, by)) return fail();
      P.onActions++; P.colonyUsed = Math.max(0, P.colonyUsed - 2);
      st.pending = { kind: 'influence', left: species(P).acts.influence + (hasTech(P, 'ansible') ? 1 : 0) };
      ev(st, { kind: 'influence', pl: by });
      return st;
    }
    case 'action': {
      const opts = { research: (s2, i) => (canStudy(s2, i) ? [1] : []), upgrade: upgradeOptions, build: buildOptions, move: moveOptions }[a.what];
      if (!opts || !canAfford(st, by) || !opts(st, by).length) return fail();
      P.onActions++;
      st.pending = { kind: a.what, left: species(P).acts[a.what] + (a.what === 'build' && hasTech(P, 'nanobots') ? 1 : 0) };
      ev(st, { kind: 'action', pl: by, what: a.what });
      return st;
    }
    case 'pass': {
      P.passed = true;
      if (st.firstPass == null) { st.firstPass = by; P.res.creditos += D.PASS_BONUS; log(st, `${P.name} pasa primero (+${D.PASS_BONUS} créditos y empieza la próxima ronda)`); }
      else log(st, `${P.name} pasa`);
      ev(st, { kind: 'pass', pl: by });
      return nextTurn(st);
    }
  }
  return fail();
}
function startExplore(st, by, q, r, leftAfter) {
  const ring = ringOf(q, r), pile = st.piles[ring];
  const t = pile.splice(RNG.int(pile.length), 1)[0];
  st.pending = { kind: 'explore', t, q, r, left: leftAfter };
  log(st, `${st.players[by].name} explora`);
  ev(st, { kind: 'explore', pl: by, q, r, t });
  return st;
}
/** Después de una activación de explorar: si quedan y hay dónde, se sigue; si no, termina el turno. */
function afterActivation(st, rest) {
  if (rest.left > 0 && exploreTargets(st, st.cur).length) { st.pending = { kind: 'explore', left: rest.left }; return st; }
  st.pending = null; return nextTurn(st);
}
function moveShip(st, by, q, r, type, to, used) {
  const c = st.map[key(q, r)]; if (!c || !D.SHIPS[type]) return null;
  if (!moveTargets(st, by, q, r, type).some(([a, b]) => a === to[0] && b === to[1])) return null;
  const j = c.ships.findIndex(s => s.pl === by && s.type === type); if (j < 0) return null;
  const dest = st.map[key(to[0], to[1])];
  const betrayed = [...new Set([dest.owner, ...dest.ships.map(x => x.pl)])].filter(x => allied(st, by, x));
  for (const b of betrayed) { st.treaties = st.treaties.filter(t => !(t.includes(by) && t.includes(b))); st.alliances = (st.alliances || []).filter(t => !(t.includes(by) && t.includes(b))); st.traitor = by; log(st, `¡${st.players[by].name} traiciona a ${st.players[b].name}! (rompe los embajadores: −2 puntos)`); ev(st, { kind: 'traitor', pl: by, b }); }
  const [s] = c.ships.splice(j, 1); dest.ships.push(s); used();
  log(st, `${st.players[by].name} mueve un ${D.SHIPS[type].name.toLowerCase()}`);
  ev(st, { kind: 'move', pl: by, from: [q, r], to, ship: type, id: s.id });
  return st;
}
/** Saca el disco de un sector: los cubos vuelven a sus pistas. */
function release(st, c) {
  c.pop.forEach((p, j) => { if (p) { st.players[p.pl].k[p.r]--; c.pop[j] = null; } });
  if (c.orb?.pop) { st.players[c.orb.pop.pl].k[c.orb.pop.r]--; c.orb.pop = null; }
  c.owner = null;
}

// ───────── turnos y rondas ─────────
function nextTurn(st) {
  const N = st.players.length;
  if (st.players.every(P => P.passed)) return retreatPhase(st); // pasaron todos
  for (let k = 1; k <= N; k++) {
    const i = (st.cur + k) % N, P = st.players[i];
    // a quien ya pasó le toca solo si puede reaccionar (le queda un disco y tiene algo para construir, mejorar o mover)
    if (!P.passed || (discsLeft(st, i) > 0 && (buildOptions(st, i).length || moveOptions(st, i).length))) { st.cur = i; offerQueued(st); return st; }
  }
  return retreatPhase(st);
}
/** Sectores propios, vecinos y sin enemigos adonde puede retirarse la flota de `pl` que está en (q, r). */
export function retreatTargets(st, pl, q, r) {
  const c = st.map[key(q, r)]; if (!c || !hostiles(st, c, pl) || !myShips(c, pl).some(s => !D.SHIPS[s.type].static)) return [];
  return links(st, q, r, pl).filter(([x, y]) => { const o = st.map[key(x, y)]; return o && o.owner === pl && !hostiles(st, o, pl); });
}
/** Antes del combate: cada flota en un sector disputado puede retirarse (empezando por quien empieza la ronda). */
function retreatPhase(st) {
  const N = st.players.length, order = Array.from({ length: N }, (_, k) => (st.start + k) % N);
  st.retreatQ = [];
  for (const pl of order) for (const [k, c] of Object.entries(st.map)) if (myShips(c, pl).length && retreatTargets(st, pl, ...unkey(k)).length) st.retreatQ.push({ pl, k });
  if (!st.retreatQ.length) return combatPhase(st);
  st.phase = 'retreat';
  return st;
}
/** Quiénes con quién puede intercambiar embajadores (4 o más jugadores): vecinos (sectores conectados), sin naves en sectores del otro. */
export function treatyTargets(st, i) {
  const N = st.players.length, P = st.players[i];
  if (N < 4 || st.phase !== 'actions' || st.pending || st.proposal || st.cur !== i) return [];
  const mine = (st.treaties || []).filter(t => t.includes(i)).length; if (mine >= D.MAX_TREATIES) return [];
  const out = [];
  for (let j = 0; j < N; j++) {
    if (j === i || allied(st, i, j) || (P.asked || []).includes(j) || (st.treaties || []).filter(t => t.includes(j)).length >= D.MAX_TREATIES) continue;
    const hostileIn = (a, b) => owned(st, b).some(k => st.map[k].ships.some(s => s.pl === a));
    if (hostileIn(i, j) || hostileIn(j, i)) continue;
    const near = owned(st, i).some(k => links(st, ...unkey(k), i).some(([x, y]) => st.map[key(x, y)]?.owner === j));
    if (near) out.push(j);
  }
  return out;
}
/** Si al jugador le quedó un descubrimiento por elegir (de una batalla), se le ofrece al empezar su turno. */
function offerQueued(st) {
  const P = st.players[st.cur];
  while (!st.pending && P.queue.length) { const k = P.queue.shift(), c = st.map[k]; if (c && c.disc != null && c.owner === st.cur) { const [q, r] = unkey(k); st.pending = { kind: 'discovery', q, r, after: null }; } }
}

// ═════════════ combate ═════════════
/** Los grupos de una facción en una celda: un grupo por tipo de nave, con sus estadísticas. side: número de jugador o 'N' (neutrales). */
function groupsOf(st, c, side) {
  if (side === 'N') return [...new Set(c.npc.map(n => n.type))].map(t => ({ side, type: t, ...D.NPC[t], missiles: [], units: c.npc.filter(n => n.type === t) }));
  const P = st.players[side];
  return [...new Set(myShips(c, side).map(s => s.type))].map(t => ({ side, type: t, ...blueprint(P, t), units: myShips(c, side).filter(s => s.type === t) }));
}
const alive = g => g.units.filter(u => u.dmg <= g.hull);
function factionsIn(st, c) { const out = []; if (c.npc.length) out.push('N'); for (const s of c.ships) if (!out.includes(s.pl)) out.push(s.pl); return out; }
const isHostile = (st, a, b) => {
  if (a === b) return false;
  if (allied(st, a, b)) return false;
  const ally = s => s !== 'N' && flags(st.players[s]).ancientFriends;
  if (a === 'N' && ally(b)) return false; if (b === 'N' && ally(a)) return false;
  return true;
};
/** Tira los dados de un grupo contra los grupos enemigos y reparte los impactos (quien tira elige: primero lo que puede destruir, lo más grande). */
function fire(g, enemies, dice, shots) {
  // con distorsión temporal, el dueño del sector repite una vez cada dado que no pega a nadie
  const hitsAny = v => v === 6 || (v !== 1 && enemies.some(e => alive(e).length && v + g.comp - e.shield >= 6));
  const roll = () => { const v = 1 + RNG.int(6); return g.reroll && !hitsAny(v) ? 1 + RNG.int(6) : v; };
  const rolls = dice.map(d => ({ d, v: roll() })).sort((x, y) => D.DIE_DMG[y.d] - D.DIE_DMG[x.d]);
  for (const { d, v } of rolls) {
    const dmg = D.DIE_DMG[d], targets = [];
    for (const e of enemies) for (const u of alive(e)) if (v === 6 || (v !== 1 && v + g.comp - e.shield >= 6)) targets.push({ e, u });
    const shot = { side: g.side, type: g.type, die: d, v, hit: false };
    if (targets.length) {
      const big = x => (x.e.side === 'N' ? D.NPC[x.e.type].rep : D.SHIPS[x.e.type].rep);
      targets.sort((x, y) => { const kx = x.u.dmg + dmg > x.e.hull ? 1 : 0, ky = y.u.dmg + dmg > y.e.hull ? 1 : 0; return ky - kx || big(y) - big(x) || y.u.dmg - x.u.dmg; });
      const t = targets[0]; t.u.dmg += dmg; Object.assign(shot, { hit: true, target: t.e.side, ttype: t.e.type, tid: t.u.id ?? null, dmg, kill: t.u.dmg > t.e.hull });
    }
    shots.push(shot);
  }
}
/** Una batalla entre dos facciones en una celda. Devuelve la lista de disparos (para la animación) y las bajas de cada lado. */
function battle(st, c, att, def) {
  const warp = isWarp(st, c) ? c.owner : null, W = g => (g.side === warp ? { ...g, init: g.init + D.WARP_INIT, reroll: true } : g);
  const G = [...groupsOf(st, c, def).map(g => W({ ...g, def: true })), ...groupsOf(st, c, att).map(g => W({ ...g, def: false }))];
  const order = G.slice().sort((x, y) => y.init - x.init || (y.def ? 1 : 0) - (x.def ? 1 : 0));
  const foes = g => G.filter(e => e.side !== g.side && alive(e).length);
  const shots = [];
  // misiles: una sola vez
  for (const g of order) { if (!alive(g).length || !foes(g).length) continue; const dice = alive(g).flatMap(() => g.missiles); if (dice.length) fire(g, foes(g), dice, shots); }
  const anyGuns = G.some(g => g.guns.length);
  for (let round = 0; round < 40 && anyGuns; round++) {
    let fought = false;
    for (const g of order) {
      if (!alive(g).length || !foes(g).length) continue;
      const dice = alive(g).flatMap(() => g.guns); if (!dice.length) continue;
      fire(g, foes(g), dice, shots); fought = true;
    }
    if (!fought || [att, def].some(s => !G.some(g => g.side === s && alive(g).length))) break;
  }
  // bajas
  const lost = { [att]: [], [def]: [] };
  for (const g of G) for (const u of g.units) if (u.dmg > g.hull) lost[g.side].push(g.type);
  c.ships = c.ships.filter(s => s.dmg <= blueprint(st.players[s.pl], s.type).hull);
  c.npc = c.npc.filter(n => n.dmg <= D.NPC[n.type].hull);
  return { shots, lost };
}
function combatPhase(st) {
  const cells = Object.entries(st.map).sort(([, a], [, b]) => b.t - a.t); // de mayor a menor número de sector
  for (const [k, c] of cells) {
    const factions = () => {
      const out = [];
      if (c.owner != null && myShips(c, c.owner).length) out.push(c.owner);
      if (c.npc.length) out.push('N');
      for (const s of c.ships) if (!out.includes(s.pl)) out.push(s.pl);
      return out;
    };
    const kills = {}; const fought = new Set(); let guard = 0;
    for (; ;) {
      const F = factions();
      let pair = null;
      for (let x = F.length - 1; x > 0 && !pair; x--) for (let y = x - 1; y >= 0; y--) if (isHostile(st, F[x], F[y])) { pair = [F[x], F[y]]; break; }
      if (!pair || ++guard > 12) break;
      const [att, def] = pair, [q, r] = unkey(k);
      const { shots, lost } = battle(st, c, att, def);
      for (const [side, list] of Object.entries(lost)) {
        const other = side === String(att) ? def : att;
        if (other !== 'N') kills[other] = (kills[other] || 0) + list.reduce((a, t) => a + (D.SHIPS[t]?.rep ?? D.NPC[t]?.rep ?? 1), 0);
      }
      for (const s of [att, def]) if (s !== 'N') fought.add(s);
      const name = s => (s === 'N' ? 'los neutrales' : st.players[s].name);
      log(st, `Batalla en un sector: ${name(att)} contra ${name(def)}`);
      ev(st, { kind: 'battle', q, r, att, def, shots, lost });
      if (!shots.length) break; // nadie puede dañar a nadie: quedan como están
    }
    // reputación: cada uno saca fichas (1 por pelear + según lo que destruyó, hasta 5) y se queda la mejor
    for (const s of fought) gainRep(st, st.players[s], Math.min(5, 1 + (kills[s] || 0)));
    if (!c.npc.length && c.def) c.def = null;
  }
  // atacar población y tomar sectores
  for (const [k, c] of Object.entries(st.map)) {
    const sides = [...new Set(c.ships.map(s => s.pl))];
    if (c.owner != null && !myShips(c, c.owner).length && sides.length === 1 && !c.npc.length) {
      const att = sides[0], A = st.players[att], D0 = st.players[c.owner];
      const cubes = [...c.pop.map((p, j) => (p ? j : null)).filter(j => j != null), ...(c.orb?.pop ? [-1] : [])];
      let hits = 0;
      if (hasTech(A, 'bombs') || flags(D0).frail) hits = cubes.length;
      else for (const g of groupsOf(st, c, att)) for (const d of alive(g).flatMap(() => g.guns)) { const v = 1 + RNG.int(6); if (v === 6 || (v !== 1 && v + g.comp >= 6)) hits++; }
      for (const j of cubes.slice(0, hits)) { const p = j === -1 ? c.orb.pop : c.pop[j]; st.players[p.pl].k[p.r]--; if (j === -1) c.orb.pop = null; else c.pop[j] = null; }
      if (hits) { log(st, `${A.name} destruye población de ${D0.name}`); ev(st, { kind: 'bomb', q: unkey(k)[0], r: unkey(k)[1], pl: att, n: Math.min(hits, cubes.length) }); }
      if (!c.pop.some(Boolean) && !c.orb?.pop) { log(st, `${D0.name} pierde el control de un sector`); c.owner = null; }
    }
    // un sector sin dueño, sin neutrales y con naves de un solo jugador: lo toma (si le queda un disco)
    const only = [...new Set(c.ships.map(s => s.pl))];
    if (c.owner == null && !c.npc.length && only.length === 1 && discsLeft(st, only[0]) > 0) {
      c.owner = only[0]; const [q, r] = unkey(k);
      log(st, `${st.players[only[0]].name} toma un sector con sus naves`); ev(st, { kind: 'claim', pl: only[0], q, r });
      if (c.disc != null) st.players[only[0]].queue.push(k);
    }
  }
  for (const c of Object.values(st.map)) { for (const s of c.ships) s.dmg = 0; for (const n of c.npc) n.dmg = 0; }
  if (st.anomaly && !st.map[st.anomaly]?.npc.some(n => n.type === 'anomaly')) { log(st, '¡La anomalía fue destruida!'); ev(st, { kind: 'anomalyDead', k: st.anomaly }); st.anomaly = false; }
  return upkeepPhase(st);
}

// ───────── mantenimiento, producción y limpieza ─────────
function upkeepPhase(st) {
  st.broke = [];
  st.players.forEach((P, i) => {
    const inc = production(st, i).creditos + D.AMB_INCOME * (st.treaties || []).filter(t => t.includes(i)).length + (flags(P).income || 0), cost = upkeep(st, i);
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
  for (const P of st.players) { P.onActions = 0; P.colonyUsed = 0; P.passed = false; P.asked = []; }
  st.start = st.firstPass ?? st.start; st.firstPass = null; st.cur = st.start; st.phase = 'actions';
  st.round++;
  ev(st, { kind: 'round', round: st.round });
  if (st.round > st.rounds) return finish(st);
  drawMarket(st, D.MARKET_DRAW[Math.min(6, st.players.length)]);
  log(st, `Ronda ${st.round}`);
  roundStart(st);
  offerQueued(st);
  return st;
}
/** Un cubo de población menos en la celda (el primero que haya). Devuelve si había alguno. */
function killCube(st, c) {
  const j = c.pop.findIndex(Boolean);
  if (j >= 0) { const p = c.pop[j]; st.players[p.pl].k[p.r]--; c.pop[j] = null; }
  else if (c.orb?.pop) { const p = c.orb.pop; st.players[p.pl].k[p.r]--; c.orb.pop = null; }
  else return false;
  if (c.owner != null && !c.pop.some(Boolean) && !c.orb?.pop && !myShips(c, c.owner).length && !sector(c).home) c.owner = null;
  return true;
}
const near6 = (st, q, r) => DIRS.map((_, d) => neighbor(q, r, d)).filter(([a, b]) => st.map[key(a, b)]);
/** Al empezar una ronda: la anomalía aparece o se mueve, y en su ronda explota la supernova (expansiones). */
function roundStart(st) {
  if ((st.exp || []).includes('anomalias') && st.anomaly !== false) {
    const ok = k => { const c = st.map[k], S = sector(c); return ringOf(...unkey(k)) >= 1 && !S.home && !S.core && !c.npc.some(n => n.type !== 'anomaly'); };
    let from = st.anomaly, to = null;
    if (from == null && st.round >= 2) { const opts = Object.keys(st.map).filter(ok).sort(); if (opts.length) to = opts[RNG.int(opts.length)]; }
    else if (from) { const opts = near6(st, ...unkey(from)).map(([a, b]) => key(a, b)).filter(ok); if (opts.length) to = opts[RNG.int(opts.length)]; }
    if (to) {
      if (from) { const c0 = st.map[from]; c0.npc = c0.npc.filter(n => n.type !== 'anomaly'); }
      const c = st.map[to]; c.npc.push({ type: 'anomaly', dmg: 0 }); st.anomaly = to;
      const hit = killCube(st, c);
      log(st, from ? `La anomalía se mueve${hit ? ' y destruye población' : ''}` : `¡Aparece una anomalía en la galaxia!${hit ? ' Destruye población' : ''}`);
      ev(st, { kind: 'anomaly', from, to, hit });
    }
  }
  // supernova: desde la ronda 3, al empezar cada ronda se tira si explota; la chance sube para que siempre explote antes de la última
  // (es lo mismo que sortear al empezar una ronda entre la 3 y la anteúltima, pero sin dejar la ronda escrita en el estado)
  const novaNow = st.nova && !st.nova.done && (st.nova.round != null ? st.round >= st.nova.round : st.round >= 3 && st.round < st.rounds && RNG.int(st.rounds - st.round) === 0);
  if (novaNow) {
    st.nova.done = true;
    const opts = Object.keys(st.map).filter(k => { const S = sector(st.map[k]); return ringOf(...unkey(k)) >= 1 && !S.home && !S.nova && !S.guardian; }).sort();
    if (opts.length) {
      const k = opts[RNG.int(opts.length)], c = st.map[k], [q, r] = unkey(k);
      const lost = {}; for (const s of c.ships) (lost[s.pl] ||= []).push(s.type);
      if (c.npc.some(n => n.type === 'anomaly')) st.anomaly = false;
      release(st, c);
      st.map[k] = { t: 900, rot: c.rot, owner: null, pop: [null], disc: null, def: null, npc: [], ships: [], orb: null, mono: null };
      const hurt = near6(st, q, r).filter(([a, b]) => killCube(st, st.map[key(a, b)])).length;
      log(st, `¡Supernova! Explota una estrella: el sector desaparece${hurt ? ` y ${hurt} vecino${hurt > 1 ? 's pierden' : ' pierde'} población` : ''}`);
      ev(st, { kind: 'supernova', q, r, lost });
    }
  }
}
/** Quiénes tienen que terminar algo de la reputación antes de contar los puntos (fichas sin elegir o sin mostrar). */
function revealing(st) { return st.players.map((P, i) => i).filter(i => st.players[i].repDraw?.length || st.players[i].rep.some(x => typeof x === 'object' && x.v == null)); }
function finish(st) {
  st.round = st.rounds; st.pending = null;
  if (st.mental && revealing(st).length) { st.phase = 'reveal'; log(st, 'Fin de la partida: se muestra la reputación de cada uno'); ev(st, { kind: 'reveal' }); return st; }
  return finalize(st);
}
function finalize(st) {
  st.phase = 'over'; st.round = st.rounds; st.pending = null;
  const score = st.players.map((_, i) => finalScore(st, i)), best = Math.max(...score);
  const tied = score.map((s, i) => i).filter(i => score[i] === best);
  // desempate por recursos guardados; una alianza cuenta junta (suma los de los dos) y, si gana, ganan los dos
  const team = i => allianceOf(st, i) || [i];
  const tot = i => team(i).reduce((x, j) => x + RES.reduce((a, r) => a + st.players[j].res[r], 0), 0), bt = Math.max(...tied.map(tot));
  st.winners = [...new Set(tied.filter(i => tot(i) === bt).flatMap(team))].sort((a, b) => a - b); st.winner = st.winners[0];
  log(st, `Fin de la partida: ${st.winners.length > 1 ? 'ganan' : 'gana'} ${st.winners.map(i => st.players[i].name).join(' y ')}`);
  ev(st, { kind: 'over' });
  return st;
}

/**
 * Mazo oculto: de quién es cada posición en el estado público (las llaves se reparten según esto).
 * 'disc': el descubrimiento que alguien tiene que elegir (al tomar el sector o en la cola de las batallas) y los que guardó.
 * 'rep': las fichas que sacó y todavía no eligió, y las que guardó.
 */
export function mentalOwners(st, deck) {
  const out = new Map(); if (!st?.mental) return out;
  st.players.forEach((P, i) => {
    if (deck === 'disc') {
      for (const x of P.kept) if (typeof x === 'object') out.set(x.j, i);
      for (const k of P.queue || []) { const c = st.map[k]; if (c?.disc && typeof c.disc === 'object') out.set(c.disc.j, i); }
    } else { for (const j of P.repDraw || []) out.set(j, i); for (const x of P.rep) if (typeof x === 'object') out.set(x.j, i); }
  });
  if (deck === 'disc' && st.pending?.kind === 'discovery') { const c = st.map[key(st.pending.q, st.pending.r)]; if (c?.disc && typeof c.disc === 'object') out.set(c.disc.j, st.cur); }
  return out;
}

// ───────── si se cae el mazo oculto ─────────
/**
 * Pasa una partida con mazo oculto al modo de siempre: `known` = { disc: {j: tipo}, rep: {j: valor} } con lo que cada uno sabía.
 * Lo que nadie sabía (en el mapa, en los mazos) se sortea de lo que queda, con `rng`.
 */
export function unmental(st0, known = {}, rng = defaultRng()) {
  if (!st0.mental) return st0;
  const st = clone(st0), kd = known.disc || {}, kr = known.rep || {};
  const left = (all, seen) => { const pool = [...all]; for (const v of seen) { const i = pool.indexOf(v); if (i >= 0) pool.splice(i, 1); } return pool; };
  // descubrimientos: los que se saben salen del total; el resto se reparte al azar
  const seenD = [...Object.values(kd), ...st.players.flatMap(P => P.used)];
  const poolD = left(D.DISC_TYPES, seenD), takeD = j => kd[j] ?? (poolD.length ? poolD.splice(rng.int(poolD.length), 1)[0] : 0);
  for (const c of Object.values(st.map)) if (c.disc && typeof c.disc === 'object') c.disc = takeD(c.disc.j);
  for (const P of st.players) P.kept = P.kept.map(x => (typeof x === 'object' ? takeD(x.j) : x));
  st.discs = poolD; delete st.discDeck;
  // reputación: lo mismo; las que estaban por elegir, se queda la mejor
  const seenR = [...Object.values(kr), ...st.players.flatMap(P => P.rep.filter(x => typeof x === 'object' && x.v != null).map(x => x.v))];
  const poolR = left(D.REP_BAG_MENTAL, seenR), takeR = j => kr[j] ?? (poolR.length ? poolR.splice(rng.int(poolR.length), 1)[0] : 1);
  for (const P of st.players) {
    P.rep = P.rep.map(x => (typeof x === 'object' ? x.v ?? takeR(x.j) : x));
    if (P.repDraw?.length) keepRep(P, Math.max(...P.repDraw.map(takeR))); // de las que estaba por elegir, la mejor (como sin mazo oculto)
    delete P.repDraw;
  }
  st.repBag = poolR; delete st.repDeck; delete st.mental;
  if (st.phase === 'reveal') return withRng(rng, () => finalize(st));
  return st;
}

// ───────── lo que ve cada uno ─────────
/** No se ven: qué sectores quedan en las pilas, qué tecnologías quedan en la bolsa, los descubrimientos boca abajo ni la reputación ajena. */
export function view(st, seat) {
  const v = clone(st);
  if (st.phase !== 'over') {
    v.pileCount = Object.fromEntries(Object.entries(st.piles).map(([r, p]) => [r, p.length])); delete v.piles;
    v.discsLeft = st.mental ? st.discDeck.length : st.discs.length; delete v.discs;
    v.bagCount = st.bag.length; delete v.bag;
    v.repLeft = st.mental ? st.repDeck.length : st.repBag.length; delete v.repBag;
    v.devPileCount = (st.devPile || []).length; delete v.devPile;
    const mine = st.pending?.kind === 'discovery' && st.cur === seat ? key(st.pending.q, st.pending.r) : null;
    for (const [k, c] of Object.entries(v.map)) if (c.disc != null && k !== mine) c.disc = -1;
    v.players.forEach((p, i) => { if (i !== seat) { p.kept = p.kept.map(() => -1); p.rep = p.rep.map(() => -1); } });
  }
  v.seat = seat;
  return v;
}
