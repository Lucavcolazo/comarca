// games/isla/rules.js — reglas de "La Isla": colonizar una isla de hexágonos, juntar recursos, comerciar y construir.
// Motor puro (sin DOM): el estado es JSON y cada jugada pasa por applyAction, igual que rules.js.

import { createRng, defaultRng, shuffle, draw, randomSeed } from '../../core/rng.js';
import { sha256Hex } from '../../core/hash.js';

export const RES = ['madera', 'ladrillo', 'lana', 'trigo', 'piedra'];
export const RES_NAME = { madera: 'Madera', ladrillo: 'Ladrillo', lana: 'Lana', trigo: 'Trigo', piedra: 'Piedra' };
export const TERRAIN = {
  bosque: { res: 'madera', name: 'Bosque' },
  cerro: { res: 'ladrillo', name: 'Cerro de arcilla' },
  pradera: { res: 'lana', name: 'Pradera' },
  campo: { res: 'trigo', name: 'Campo de trigo' },
  montana: { res: 'piedra', name: 'Montaña' },
  desierto: { res: null, name: 'Desierto' },
};
export const COST = {
  road: { madera: 1, ladrillo: 1 },
  settlement: { madera: 1, ladrillo: 1, lana: 1, trigo: 1 },
  city: { trigo: 2, piedra: 3 },
  dev: { lana: 1, trigo: 1, piedra: 1 },
};
export const PIECES = { road: 15, settlement: 5, city: 4 };
export const DEV_NAME = { knight: 'Caballero', vp: 'Punto de victoria', road: 'Constructor de caminos', plenty: 'Buena cosecha', monopoly: 'Monopolio' };
export const DEV_TEXT = {
  knight: 'Se puede jugar en cualquier momento de tu turno, incluso antes de tirar. Mové al bandido a otro hexágono y robale una carta a alguien que tenga un pueblo o ciudad al lado. El primero con 3 caballeros jugados se lleva el Ejército más grande (+2 puntos); si otro juega más, se lo saca.',
  vp: 'Vale 1 punto. Queda escondida: nadie más sabe que la tenés. Cuenta sola y se da vuelta cuando llegás a los puntos para ganar.',
  road: 'Construí 2 caminos gratis.',
  plenty: 'Tomá 2 recursos cualquiera del banco.',
  monopoly: 'Elegí un recurso: todos te dan todas las cartas que tengan de ese recurso.',
};

// ---------- tableros ----------
// Filas de hexágonos (de arriba a abajo). Hexágonos "en punta": vecinos a √3 de distancia.
const LAYOUTS = {
  base: { rows: [3, 4, 5, 4, 3], terrain: { bosque: 4, pradera: 4, campo: 4, cerro: 3, montana: 3, desierto: 1 }, numbers: [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12], harbors: ['3', '3', '3', '3', 'madera', 'ladrillo', 'lana', 'trigo', 'piedra'], bank: 19, dev: { knight: 14, vp: 5, road: 2, plenty: 2, monopoly: 2 } },
  grande: { rows: [3, 4, 5, 6, 5, 4, 3], terrain: { bosque: 6, pradera: 6, campo: 6, cerro: 5, montana: 5, desierto: 2 }, numbers: [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12], harbors: ['3', '3', '3', '3', '3', 'madera', 'ladrillo', 'lana', 'lana', 'trigo', 'piedra'], bank: 24, dev: { knight: 20, vp: 5, road: 3, plenty: 3, monopoly: 3 } },
};
const S3 = Math.sqrt(3);
const r4 = v => Math.round(v * 1000) / 1000;

/** Posiciones de los hexágonos de tierra de un tablero (radio de hexágono = 1). */
export function hexPositions(layout) {
  const rows = LAYOUTS[layout].rows, out = [];
  rows.forEach((L, r) => { for (let i = 0; i < L; i++) out.push({ x: r4((i - (L - 1) / 2) * S3), z: r4((r - (rows.length - 1) / 2) * 1.5) }); });
  return out;
}
/** Esquina k (0..5) de un hexágono en punta. */
export function corner(h, k) { const a = Math.PI / 180 * (60 * k - 90); return { x: r4(h.x + Math.cos(a)), z: r4(h.z + Math.sin(a)) }; }

// Topología: esquinas (vértices) y lados (aristas). Solo depende del tablero, así que se calcula una vez.
const topoCache = {};
export function topo(layout) {
  if (topoCache[layout]) return topoCache[layout];
  const hexes = hexPositions(layout), vkey = {}, verts = [], edges = [], ekey = {};
  const vid = p => { const k = p.x + ',' + p.z; if (vkey[k] == null) { vkey[k] = verts.length; verts.push({ x: p.x, z: p.z, hexes: [], edges: [], adj: [] }); } return vkey[k]; };
  hexes.forEach((h, hi) => {
    h.verts = []; h.edges = [];
    for (let k = 0; k < 6; k++) { const v = vid(corner(h, k)); h.verts.push(v); verts[v].hexes.push(hi); }
    for (let k = 0; k < 6; k++) {
      const a = h.verts[k], b = h.verts[(k + 1) % 6], key = Math.min(a, b) + '-' + Math.max(a, b);
      if (ekey[key] == null) { ekey[key] = edges.length; edges.push({ a: Math.min(a, b), b: Math.max(a, b), hexes: [] }); verts[a].edges.push(ekey[key]); verts[b].edges.push(ekey[key]); verts[a].adj.push(b); verts[b].adj.push(a); }
      edges[ekey[key]].hexes.push(hi); h.edges.push(ekey[key]);
    }
  });
  // vecinos entre hexágonos
  hexes.forEach(h => { h.near = hexes.map((o, j) => j).filter(j => { const o = hexes[j]; const d = Math.hypot(o.x - h.x, o.z - h.z); return d > 0.1 && d < S3 + 0.01; }); });
  // costa: lados que tocan un solo hexágono, ordenados alrededor de la isla
  const coast = edges.map((e, i) => i).filter(i => edges[i].hexes.length === 1);
  const mid = i => { const e = edges[i]; return { x: (verts[e.a].x + verts[e.b].x) / 2, z: (verts[e.a].z + verts[e.b].z) / 2 }; };
  coast.sort((i, j) => { const a = mid(i), b = mid(j); return Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x); });
  // mar: anillo de hexágonos de agua alrededor (solo para dibujar)
  const sea = [], seen = new Set(hexes.map(h => h.x + ',' + h.z));
  for (const h of hexes) for (let k = 0; k < 6; k++) {
    const a = Math.PI / 180 * (60 * k), p = { x: r4(h.x + Math.cos(a) * S3), z: r4(h.z + Math.sin(a) * S3) }, key = p.x + ',' + p.z;
    if (!seen.has(key)) { seen.add(key); sea.push(p); }
  }
  return (topoCache[layout] = { hexes, verts, edges, coast, sea, mid });
}

// ---------- azar ----------
// Las reglas no guardan semilla: el generador entra por parámetro (applyAction(st, a, rng), newGame(opts, rng)).
// Mientras se aplica una jugada queda en RNG. El mazo de desarrollo no está ordenado: se roba al azar de lo que queda.
let RNG = null;
function withRng(rng, fn) { const prev = RNG; RNG = rng; try { return fn(); } finally { RNG = prev; } }
/** Número para los detalles que solo se dibujan (paisaje, caída del armado): sale de la isla, no del azar de la partida. */
export function visualSeed(st) {
  let h = 2166136261;
  for (const c of st.hexes.map(x => x.t[0] + x.n).join('') + st.harbors.map(x => x.e + x.k).join(',')) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ---------- partida nueva ----------
// Mapas fijos del modo principiante: siempre la misma isla, pensada para que sea pareja (sin 6 ni 8 pegados,
// recursos repartidos), y los pueblos iniciales ya puestos en buenos lugares.
const BEGINNER_SEED = { base: 20240611, grande: 31415926 };
function buildBoard(st, L, T, rng) {
  const terr = shuffle(rng, Object.entries(L.terrain).flatMap(([t, n]) => Array(n).fill(t)));
  let nums;
  for (let tries = 0; tries < 2000; tries++) {
    const ns = shuffle(rng, L.numbers.slice());
    let k = 0; nums = terr.map(t => (t === 'desierto' ? 0 : ns[k++]));
    const hot = n => n === 6 || n === 8;
    if (!T.hexes.some((h, i) => hot(nums[i]) && h.near.some(j => hot(nums[j])))) break;
  }
  st.hexes = T.hexes.map((h, i) => ({ t: terr[i], n: nums[i] }));
  // puertos: en los lugares de la costa donde corresponde, con su barquito; el tipo de cada uno, al azar
  const types = shuffle(rng, L.harbors.slice()), nC = T.coast.length;
  st.harbors = types.map((k, i) => ({ e: T.coast[Math.floor((i * nC) / types.length + 1) % nC], k }));
}
/** Partida nueva. `rng` pone el azar (los tests pasan `seed` para tener siempre la misma). */
export function newGame(opts, rng = createRng(opts.seed ?? randomSeed())) {
  return withRng(rng, () => newGame0(opts));
}
function newGame0({ players, ext = false, mode = 'normal', paired = true, target = 10, friendlyRobber = false, randomColors = true, mental = false }) {
  const N = players.length, layout = ext || N > 4 ? 'grande' : 'base';
  const L = LAYOUTS[layout], T = topo(layout);
  const st = { v: 3, layout, target, friendlyRobber, mode, ext: layout === 'grande', paired: layout === 'grande' && N >= 5 && paired };
  buildBoard(st, L, T, mode === 'beginner' ? createRng(BEGINNER_SEED[layout]) : RNG); // el mapa de principiantes es siempre el mismo
  st.robber = st.hexes.findIndex(h => h.t === 'desierto');
  // colores al azar
  const cols = players.map(p => p.color);
  if (randomColors) shuffle(RNG, cols);
  st.players = players.map((p, i) => ({ name: p.name, color: cols[i], res: Object.fromEntries(RES.map(r => [r, 0])), dev: [], knights: 0, left: { ...PIECES } }));
  st.bank = Object.fromEntries(RES.map(r => [r, L.bank]));
  st.devDeck = Object.entries(L.dev).flatMap(([k, n]) => Array(n).fill(k)); // sin orden: se roba al azar
  // mazo oculto (salas online con 2 o más personas, ver core/crypto/mental.js): el mazo son posiciones de un mazo cifrado que ya
  // viene mezclado; nadie (ni quien lleva la partida) sabe qué carta hay en cada una. Se roba la de arriba.
  if (mental) { st.mental = true; st.devDeck = st.devDeck.map((_, j) => j); }
  st.buildings = {}; st.roads = {};
  // quién empieza: todos tiran los dos dados; el orden es de mayor a menor (los empatados vuelven a tirar entre ellos)
  st.turn = 0; st.phase = N > 1 ? 'order' : 'setup';
  st.order = { groups: [players.map((_, i) => i)], rolls: {}, shown: {} };
  st.turnOrder = players.map((_, i) => i); st.k = 0;
  st.cur = N > 1 ? 0 : 0;
  st.setup = { i: 0, need: 'settlement', last: null };
  st.dice = null; st.rolled = false; st.devPlayed = false;
  st.discard = null; st.afterRobber = null; st.freeRoads = 0;
  st.longest = null; st.army = null; st.offer = null; st.pairedTurn = false;
  st.log = []; st.events = []; st.winner = null;
  return st;
}
const n = st => st.players.length;
const setupSeat = st => { const i = st.setup.i, N = n(st); return st.turnOrder[i < N ? i : 2 * N - 1 - i]; };
/** El que juega como segundo de la pareja (ampliación 5-6): tres lugares después en el orden de juego. */
export const pairOf = (st, k = st.k) => st.turnOrder[(k + 3) % n(st)];

// ---------- consultas ----------
export const handSize = p => (p.res ? RES.reduce((s, r) => s + p.res[r], 0) + (p.tok?.length || 0) : p.n ?? 0); // en una vista ajena solo se sabe cuántas

// ───────── cartas tapadas (modo oculto: salas online con 2 o más personas) ─────────
// Cuando el bandido le roba a alguien, nadie más que el ladrón y la víctima tiene que saber qué carta fue. Para eso la víctima
// "tapa" toda su mano: cada carta pasa a ser un compromiso c = H(id, recurso, nonce) que solo ella sabe abrir (`tok`), y el ladrón
// se lleva una al azar (el azar compartido elige cuál, después de que la víctima se comprometió). La víctima le pasa en privado
// cómo abrirla. Una carta tapada se destapa (se muestra) cuando su dueño la usa: la jugada trae `reveal: [{id, r, n}]`.
// El nonce sale del secreto de quien tapó la carta (`mk`): al terminar, con los secretos de todos, se audita cada carta tapada.
export const tokCommit = (id, r, n) => sha256Hex(`isla/carta|${id}|${r}|${n}`);
const tokOk = (t, o) => !!o && RES.includes(o.r) && typeof o.n === 'string' && tokCommit(t.id, o.r, o.n) === t.c;
/** Destapa las cartas de `by` que trae la jugada (pasan a su mano a la vista). false si alguna no es suya o no abre. */
function applyReveals(st, by, list) {
  if (list == null) return true;
  if (!st.mental || !Array.isArray(list)) return false;
  const p = st.players[by];
  for (const o of list) {
    const i = (p.tok || []).findIndex(t => t.id === o?.id);
    if (i < 0 || !tokOk(p.tok[i], o)) return false;
    p.tok.splice(i, 1); p.res[o.r]++;
  }
  if (list.length) ev(st, { kind: 'reveal', pl: by, n: list.length });
  return true;
}
/** Robo en modo oculto: se espera a que la víctima tape su mano. */
function startStealWait(st, from) {
  st.wait = { kind: 'steal', from, to: st.cur, back: st.afterRobber || 'main' };
  st.afterRobber = null; st.phase = 'stealWait';
  return st;
}
function doMonopoly(st, r) {
  const P = st.players[st.cur]; let tot = 0;
  st.players.forEach((p, i) => { if (i !== st.cur && p.res[r]) { tot += p.res[r]; ev(st, { kind: 'move', from: i, to: st.cur, r, k: p.res[r] }); P.res[r] += p.res[r]; p.res[r] = 0; } });
  log(st, `y se queda con ${tot} de ${RES_NAME[r].toLowerCase()}`);
}
export const canPay = (p, cost) => Object.entries(cost).every(([r, k]) => p.res[r] >= k);
export function vp(st, i, hidden = true) {
  let s = 0;
  for (const b of Object.values(st.buildings)) if (b.pl === i) s += b.city ? 2 : 1;
  if (st.longest?.pl === i) s += 2;
  if (st.army?.pl === i) s += 2;
  s += st.players[i].dev.filter(d => d.k === 'vp' && (hidden || d.shown)).length; // las mostradas las ve cualquiera
  return s;
}
/** Qué carta es cada número del mazo de partida (el orden de core/crypto/mental.js: la carta i es devTypes[i]). */
export const devTypes = layout => Object.entries(LAYOUTS[layout].dev).flatMap(([k, n]) => Array(n).fill(k));
export const layoutFor = ({ ext = false } = {}, nPlayers) => (ext || nPlayers > 4 ? 'grande' : 'base');
/**
 * Deja el mazo oculto y sigue con el de siempre (cuando ya no se puede seguir con él: por ejemplo, se fue alguien y no hay respaldo).
 * `known` = { posición: carta } de lo que se sabe; lo que no se sabe se sortea entre las cartas que faltan.
 */
export function unmental(st0, known, rng) {
  if (!st0.mental) return st0;
  const st = JSON.parse(JSON.stringify(st0)), pool = devTypes(st.layout);
  const take = k => { const i = pool.indexOf(k); if (i >= 0) pool.splice(i, 1); };
  const all = st.players.flatMap(p => p.dev);
  for (const d of all) { if (d.k == null && known?.[d.j] != null) d.k = known[d.j]; }
  // las que están en alguna mano (sabidas) y las ya jugadas ya salieron del mazo
  for (const d of all) if (d.k != null) take(d.k);
  for (const k of st.playedDev || []) take(k);
  shuffle(rng, pool);
  for (const d of all) { if (d.k == null) d.k = pool.pop() ?? 'knight'; delete d.j; delete d.shown; }
  st.devDeck = pool.slice(0, st.devDeck.length);
  // cartas tapadas: las que se saben se destapan; las otras se sortean entre los recursos que faltan
  const TOT = LAYOUTS[st.layout].bank, rest = [];
  for (const r of RES) { let k = TOT - st.bank[r]; for (const p of st.players) k -= p.res[r]; for (const p of st.players) for (const t of p.tok || []) if (known?.tok?.[t.id] === r) k--; for (let i = 0; i < k; i++) rest.push(r); }
  shuffle(rng, rest);
  for (const p of st.players) { for (const t of p.tok || []) p.res[known?.tok?.[t.id] ?? rest.pop() ?? 'madera']++; delete p.tok; }
  if (st.phase === 'stealWait' || st.phase === 'monoWait') { st.phase = st.wait.back; st.wait = null; }
  delete st.mental;
  return st;
}
/** Comercio marítimo: 4:1 siempre; 3:1 con un puerto genérico; 2:1 del recurso de su puerto. */
export function ratios(st, i) {
  const T = topo(st.layout), out = Object.fromEntries(RES.map(r => [r, 4]));
  for (const h of st.harbors) {
    const e = T.edges[h.e];
    if ([e.a, e.b].some(v => st.buildings[v]?.pl === i)) {
      if (h.k === '3') for (const r of RES) out[r] = Math.min(out[r], 3); else out[h.k] = 2;
    }
  }
  return out;
}
function freeVertex(st, v) {
  const T = topo(st.layout);
  if (!Number.isInteger(v) || !T.verts[v]) return false; // un vértice que no existe se rechaza, no rompe
  return !st.buildings[v] && T.verts[v].adj.every(w => !st.buildings[w]);
}
function roadTouches(st, i, v) {
  const T = topo(st.layout), b = st.buildings[v];
  if (b && b.pl !== i) return false; // un pueblo ajeno corta el camino
  return T.verts[v].edges.some(e => st.roads[e] === i);
}
export function settlementSpots(st, i = st.cur) {
  const T = topo(st.layout);
  if (st.players[i].left.settlement <= 0) return [];
  return T.verts.map((_, v) => v).filter(v => freeVertex(st, v) && (st.phase === 'setup' || T.verts[v].edges.some(e => st.roads[e] === i)));
}
export function citySpots(st, i = st.cur) {
  if (st.players[i].left.city <= 0) return [];
  return Object.entries(st.buildings).filter(([, b]) => b.pl === i && !b.city).map(([v]) => +v);
}
export function roadSpots(st, i = st.cur) {
  const T = topo(st.layout);
  if (st.players[i].left.road <= 0) return [];
  if (st.phase === 'setup') {
    const v = st.setup.last; if (v == null) return [];
    return T.verts[v].edges.filter(e => st.roads[e] == null);
  }
  return T.edges.map((_, e) => e).filter(e => {
    if (st.roads[e] != null) return false;
    const { a, b } = T.edges[e];
    return [a, b].some(v => st.buildings[v]?.pl === i || roadTouches(st, i, v));
  });
}
export function robberSpots(st) { return st.hexes.map((_, h) => h).filter(h => h !== st.robber && !(st.friendlyRobber && protectedHex(st, h))); }
// Bandido amable (opcional): no se puede poner donde solo hay jugadores con 2 puntos o menos
function protectedHex(st, h) {
  const T = topo(st.layout), owners = new Set(T.hexes[h].verts.map(v => st.buildings[v]?.pl).filter(p => p != null && p !== st.cur));
  return owners.size > 0 && [...owners].every(p => vp(st, p, false) <= 2);
}
export function stealTargets(st, h = st.robber) {
  const T = topo(st.layout), s = new Set();
  for (const v of T.hexes[h].verts) { const b = st.buildings[v]; if (b && b.pl !== st.cur && handSize(st.players[b.pl]) > 0) s.add(b.pl); }
  return [...s];
}
/** Se puede jugar una carta por turno, nunca la que se compró en este mismo turno; el caballero también antes de tirar. */
export function canPlayDev(st, k) {
  if (st.devPlayed || k === 'vp') return false;
  if (st.phase === 'roll') { if (k !== 'knight') return false; }
  else if (st.phase !== 'main' && st.phase !== 'paired') return false;
  return st.players[st.cur].dev.some(d => d.k === k && d.t < st.turn);
}
/** Quién responde la oferta ahora (el que no hizo la última propuesta). */
export const offerResponder = st => (st.offer ? (st.offer.by === st.cur ? st.offer.to : st.cur) : null);
/** Quién puede hacer algo ahora. */
export function allowed(st, seat, a) {
  if (st.phase === 'over') return false;
  if (st.phase === 'stealWait') return a.type === 'handCommit' && seat === st.wait?.from;
  if (st.phase === 'monoWait') return a.type === 'monoReveal' && !!st.wait?.left.includes(seat);
  if (st.phase === 'discard') return a.type === 'discard' && st.discard?.[seat] > 0;
  if (['accept', 'counter'].includes(a.type)) return !!st.offer && seat === offerResponder(st);
  if (a.type === 'reject') return !!st.offer && (seat === st.cur || seat === st.offer.to);
  return seat === st.cur;
}
export function actors(st) {
  if (st.phase === 'discard') return Object.keys(st.discard || {}).filter(k => st.discard[k] > 0).map(Number);
  if (st.phase === 'stealWait') return [st.wait.from];
  if (st.phase === 'monoWait') return [...st.wait.left];
  return [st.cur];
}

// ---------- camino más largo ----------
export function roadLength(st, i) {
  const T = topo(st.layout), mine = Object.keys(st.roads).filter(e => st.roads[e] === i).map(Number);
  let best = 0;
  const used = new Set();
  const dfs = (v, len) => {
    best = Math.max(best, len);
    const b = st.buildings[v]; if (len > 0 && b && b.pl !== i) return;
    for (const e of T.verts[v].edges) if (st.roads[e] === i && !used.has(e)) {
      used.add(e); const E = T.edges[e]; dfs(E.a === v ? E.b : E.a, len + 1); used.delete(e);
    }
  };
  const starts = new Set(mine.flatMap(e => [T.edges[e].a, T.edges[e].b]));
  for (const v of starts) dfs(v, 0);
  return best;
}
function updateLongest(st) {
  const lens = st.players.map((_, i) => roadLength(st, i));
  const h = st.longest?.pl, max = Math.max(...lens);
  if (h != null && lens[h] >= 5 && lens[h] >= max) { st.longest.len = lens[h]; return; }
  const top = lens.map((l, i) => i).filter(i => lens[i] === max);
  const prev = h;
  st.longest = max >= 5 && top.length === 1 ? { pl: top[0], len: max } : null;
  if ((st.longest?.pl ?? null) !== (prev ?? null)) {
    if (st.longest) { log(st, `${st.players[st.longest.pl].name} tiene la Ruta comercial más larga (${max})`); ev(st, { kind: 'award', what: 'longest', pl: st.longest.pl, from: prev ?? null }); }
    else if (prev != null) { log(st, `${st.players[prev].name} perdió la Ruta comercial más larga`); ev(st, { kind: 'award', what: 'longest', pl: null, from: prev }); }
  }
}
function updateArmy(st, i) {
  const k = st.players[i].knights;
  if (k >= 3 && (!st.army || (st.army.pl !== i && k > st.army.n))) { const from = st.army?.pl ?? null; st.army = { pl: i, n: k }; log(st, `${st.players[i].name} tiene el Ejército más grande (${k})`); ev(st, { kind: 'award', what: 'army', pl: i, from }); }
  else if (st.army?.pl === i) st.army.n = k;
}

// ---------- helpers de estado ----------
function log(st, t) { st.log.push(t); if (st.log.length > 60) st.log.shift(); }
function ev(st, e) { st.events.push(e); }
// línea del registro que solo ven algunos jugadores (los tratos son privados): "@a,b|texto"
function logFor(st, who, t) { log(st, `@${who.join(',')}|${t}`); }
/** El texto de una línea del registro para un jugador (null si no la puede ver). */
export function logLine(line, seat) { if (!line.startsWith('@')) return line; const k = line.indexOf('|'); return seat == null || seat < 0 || line.slice(1, k).split(',').map(Number).includes(seat) ? line.slice(k + 1) : null; }
function pay(st, i, cost, secret = false) { const p = st.players[i]; for (const [r, k] of Object.entries(cost)) { p.res[r] -= k; st.bank[r] += k; } ev(st, { kind: 'pay', pl: i, res: { ...cost }, secret }); }
function give(st, i, r, k) { const g = Math.min(k, st.bank[r]); st.players[i].res[r] += g; st.bank[r] -= g; return g; }
function win(st, i) { st.phase = 'over'; st.winner = i; st.offer = null; log(st, `🏆 ¡${st.players[i].name} gana con ${vp(st, i)} puntos!`); ev(st, { kind: 'win', pl: i }); }
// Solo se gana en el turno propio (las cartas de punto escondidas cuentan: se dan vuelta al ganar)
function checkWin(st) { if (vp(st, st.cur) >= st.target) { win(st, st.cur); return true; } return false; }
function produce(st, roll) {
  const T = topo(st.layout), owed = {}, list = [];
  st.hexes.forEach((h, hi) => {
    if (h.n !== roll || hi === st.robber || !TERRAIN[h.t].res) return;
    const r = TERRAIN[h.t].res;
    for (const v of T.hexes[hi].verts) { const b = st.buildings[v]; if (!b) continue; const k = b.city ? 2 : 1; ((owed[r] ||= {})[b.pl] = (owed[r][b.pl] || 0) + k); list.push({ h: hi, v, pl: b.pl, r, k }); }
  });
  const got = st.players.map(() => ({}));
  for (const [r, who] of Object.entries(owed)) {
    const total = Object.values(who).reduce((a, b) => a + b, 0), ids = Object.keys(who);
    // reserva finita: si no alcanza para todos, nadie cobra ese recurso (si es uno solo, se lleva lo que queda)
    if (total > st.bank[r] && ids.length > 1) { log(st, `No alcanza la ${RES_NAME[r].toLowerCase()} de la reserva: nadie la cobra`); continue; }
    for (const p of ids) { const g = give(st, +p, r, who[p]); if (g) got[p][r] = g; }
  }
  for (const pr of list) if (got[pr.pl][pr.r]) ev(st, { kind: 'prod', ...pr });
  got.forEach((g, i) => { const s = Object.entries(g).map(([r, k]) => `${k} ${RES_NAME[r].toLowerCase()}`).join(', '); if (s) log(st, `${st.players[i].name} recibe ${s}`); });
}
function startRobber(st, after) {
  st.afterRobber = after;
  st.phase = robberSpots(st).length ? 'robber' : after;
}
function beginTurn(st) {
  st.turn++; st.devPlayed = false; st.offer = null; st.freeRoads = 0; st.tries = [];
  // si ya tiene los puntos (por ejemplo con cartas de punto escondidas), gana al empezar su turno
  if (vp(st, st.cur) >= st.target) win(st, st.cur);
}
function nextTurn(st) {
  if (st.paired && !st.pairedTurn) {
    // ampliación 5-6, turno en pareja: ahora juega el segundo de la pareja (sin tirar y sin comerciar con jugadores)
    st.pairedTurn = true; st.cur = pairOf(st); st.phase = 'paired';
    log(st, `Turno en pareja: ${st.players[st.cur].name} puede cambiar con la reserva, construir y jugar una carta`);
    beginTurn(st); return;
  }
  st.pairedTurn = false;
  st.k = (st.k + 1) % n(st); st.cur = st.turnOrder[st.k];
  st.phase = 'roll'; st.rolled = false; st.dice = null;
  beginTurn(st);
}
// Puntaje de una esquina: cuánto produce (puntitos de los números) y cuántos recursos distintos toca
const PIPS = n => (n ? 6 - Math.abs(7 - n) : 0);
function spotScore(st, v) {
  const T = topo(st.layout), rs = new Set();
  let s = 0;
  for (const h of T.verts[v].hexes) { const x = st.hexes[h]; s += PIPS(x.n); if (TERRAIN[x.t].res) rs.add(TERRAIN[x.t].res); }
  return s + rs.size * 1.5;
}
/** Modo principiante: las mejores esquinas libres para fundar (solo una sugerencia, el jugador elige). */
export function recommendedSpots(st, k = 3) {
  if (st.phase !== 'setup' || st.setup.need !== 'settlement') return [];
  return settlementSpots(st, st.cur).sort((a, b) => spotScore(st, b) - spotScore(st, a) || a - b).slice(0, k);
}
// (no se usa en el juego: pone los pueblos iniciales solos; queda para los tests y para jugadores automáticos)
export function autoSetup(st) {
  const T = topo(st.layout);
  while (st.phase === 'setup') {
    const sp = settlementSpots(st, st.cur);
    const v = sp.reduce((b, x) => (spotScore(st, x) > spotScore(st, b) ? x : b), sp[0]);
    applySetup(st, { type: 'settlement', v });
    const es = roadSpots(st, st.cur);
    const e = es.reduce((b, x) => { const o = y => { const E = T.edges[y]; const w = E.a === v ? E.b : E.a; return Math.max(0, ...T.verts[w].adj.filter(u => freeVertex(st, u)).map(u => spotScore(st, u))); }; return o(x) > o(b) ? x : b; }, es[0]);
    applySetup(st, { type: 'road', e });
  }
}
function applySetup(st, a) {
  const T = topo(st.layout), P = st.players[st.cur];
  if (a.type === 'settlement' && st.setup.need === 'settlement') {
    if (!freeVertex(st, a.v)) return false;
    st.buildings[a.v] = { pl: st.cur, city: false }; P.left.settlement--;
    st.setup.need = 'road'; st.setup.last = a.v;
    ev(st, { kind: 'build', what: 'settlement', v: a.v, pl: st.cur });
    if (st.setup.i >= n(st)) { // segundo pueblo: cobra una carta de cada terreno que toca
      const got = [];
      for (const h of T.verts[a.v].hexes) { const r = TERRAIN[st.hexes[h].t].res; if (r && give(st, st.cur, r, 1)) { got.push(RES_NAME[r].toLowerCase()); ev(st, { kind: 'prod', h, v: a.v, pl: st.cur, r, k: 1 }); } }
      log(st, `${P.name} funda su segundo pueblo${got.length ? ' y recibe ' + got.join(', ') : ''}`);
    } else log(st, `${P.name} funda un pueblo`);
    return true;
  }
  if (a.type === 'road' && st.setup.need === 'road') {
    if (!roadSpots(st).includes(a.e)) return false;
    st.roads[a.e] = st.cur; P.left.road--;
    ev(st, { kind: 'build', what: 'road', e: a.e, pl: st.cur });
    st.setup.i++; st.setup.need = 'settlement'; st.setup.last = null;
    if (st.setup.i >= 2 * n(st)) { st.phase = 'roll'; st.k = 0; st.cur = st.turnOrder[0]; st.turn = 1; log(st, 'Termina la fundación: ¡a tirar los dados!'); }
    else st.cur = setupSeat(st);
    return true;
  }
  return false;
}

// ---------- aplicar una jugada ----------
export function applyAction(st0, a, rng = defaultRng()) {
  return withRng(rng, () => applyAction0(st0, a));
}
function applyAction0(st0, a) {
  const st = JSON.parse(JSON.stringify(st0)); st.events = []; // (el estado es JSON: copiarlo así es más rápido que structuredClone)
  const by = a.by ?? st.cur, P = st.players[st.cur], T = topo(st.layout);
  const fail = () => st0; // jugada inválida: no cambia nada
  if (!Number.isInteger(by) || by < 0 || by >= st.players.length) return fail(); // quién la hace tiene que ser un asiento de verdad
  if (st.phase === 'over') return fail();
  // cartas tapadas que la jugada destapa (las usa: paga, ofrece, descarta…)
  if (!applyReveals(st, by, a.reveal)) return fail();

  // ----- modo oculto: la víctima del bandido tapa su mano y el ladrón se lleva una al azar -----
  if (st.phase === 'stealWait') {
    const w = st.wait, V = st.players[w.from], T2 = st.players[w.to];
    const n0 = RES.reduce((x, r) => x + V.res[r], 0);
    if (a.type !== 'handCommit' || by !== w.from || !Array.isArray(a.commits) || a.commits.length !== n0 || !a.commits.every(c => typeof c === 'string' && /^[0-9a-f]{64}$/.test(c))) return fail();
    const mk = Number.isInteger(a.mk) && a.mk >= 0 && a.mk < st.players.length ? a.mk : by;
    V.tok ||= []; T2.tok ||= [];
    for (const c of a.commits) V.tok.push({ id: (st.tokSeq = (st.tokSeq || 0) + 1), c, mk });
    for (const r of RES) V.res[r] = 0;
    V.tok.sort((x, y) => x.id - y.id);
    if (V.tok.length) { const t = V.tok.splice(RNG.int(V.tok.length), 1)[0]; T2.tok.push(t); }
    log(st, `${T2.name} le roba una carta a ${V.name}`);
    ev(st, { kind: 'steal', from: w.from, to: w.to, hidden: true });
    st.phase = w.back; st.wait = null;
    return st;
  }
  if (st.phase === 'monoWait') {
    const w = st.wait;
    if (a.type !== 'monoReveal' || !w.left.includes(by)) return fail();
    if ((a.reveal || []).some(o => o.r !== w.r)) return fail(); // solo se muestran las de ese recurso
    w.left = w.left.filter(x => x !== by);
    if (!w.left.length) { doMonopoly(st, w.r); st.phase = w.back; st.wait = null; checkWin(st); }
    return st;
  }

  // ----- quién empieza: cada uno tira los dos dados; orden de mayor a menor -----
  if (st.phase === 'order') {
    if (a.type !== 'roll' || by !== st.cur) return fail();
    const O = st.order, d = [1 + RNG.int(6), 1 + RNG.int(6)];
    const s = d[0] + d[1];
    O.rolls[st.cur] = s; (O.shown[st.cur] ||= []).push(s); st.dice = d;
    log(st, `${P.name} saca ${s}`);
    ev(st, { kind: 'roll', dice: d, pl: st.cur, order: true, throw: cleanThrow(a.throw) });
    const gi = O.groups.findIndex(g => g.length > 1), g = O.groups[gi];
    const next = g.find(i => O.rolls[i] == null);
    if (next != null) { st.cur = next; return st; }
    // todos los del grupo tiraron: se ordenan de mayor a menor; los empates quedan juntos y vuelven a tirar
    const vals = [...new Set(g.map(i => O.rolls[i]))].sort((x, y) => y - x);
    const split = vals.map(v => g.filter(i => O.rolls[i] === v));
    for (const sg of split) if (sg.length > 1) { log(st, `Empate entre ${sg.map(i => st.players[i].name).join(' y ')}: vuelven a tirar`); ev(st, { kind: 'tie', players: sg }); }
    for (const i of g) delete O.rolls[i];
    O.groups.splice(gi, 1, ...split);
    const pend = O.groups.find(x => x.length > 1);
    if (pend) { st.cur = pend[0]; return st; }
    st.turnOrder = O.groups.flat(); st.k = 0; st.cur = st.turnOrder[0]; st.phase = 'setup'; st.dice = null;
    log(st, `Orden de juego: ${st.turnOrder.map(i => st.players[i].name).join(' → ')}`);
    ev(st, { kind: 'first', pl: st.cur, order: st.turnOrder.slice() });
    return st;
  }
  // ----- fundación: dos pueblos con su camino, ida en el orden de juego y vuelta al revés -----
  if (st.phase === 'setup') {
    if (by !== st.cur) return fail();
    return applySetup(st, a) ? st : fail();
  }

  // ----- descartar la mitad (redondeando para abajo) cuando sale 7 y se tienen más de 7 cartas -----
  if (st.phase === 'discard') {
    if (a.type !== 'discard' || !(st.discard?.[by] > 0)) return fail();
    const need = st.discard[by], p = st.players[by];
    const tot = RES.reduce((s, r) => s + (a.res?.[r] || 0), 0);
    if (tot !== need || RES.some(r => (a.res?.[r] || 0) < 0 || (a.res?.[r] || 0) > p.res[r])) return fail();
    const res = {}; for (const r of RES) { const k = a.res[r] || 0; if (k) res[r] = k; }
    pay(st, by, res, true);
    delete st.discard[by];
    log(st, `${p.name} devuelve ${need} cartas a la reserva`);
    if (!Object.keys(st.discard).length) { st.discard = null; startRobber(st, 'main'); }
    return st;
  }

  // ----- trueque entre dos jugadores (solo con el del turno): aceptar, rechazar o contraofertar -----
  const clean = o => Object.fromEntries(RES.filter(r => (o?.[r] | 0) > 0).map(r => [r, o[r] | 0]));
  if (a.type === 'accept' || a.type === 'counter' || a.type === 'reject') {
    const o = st.offer; if (!o || !allowed(st0, by, a)) return fail();
    const q = st.players[o.to];
    if (a.type === 'reject') { logFor(st, [st.cur, o.to], `${st.players[by].name} rechaza el trato`); log(st, `${P.name} y ${q.name} no llegaron a un acuerdo`); ev(st, { kind: 'tradeNo', a: st.cur, b: o.to, by }); st.offer = null; return st; }
    if (a.type === 'counter') {
      const g = clean(a.give), t = clean(a.get);
      if (!Object.keys(g).length || !Object.keys(t).length || RES.some(r => g[r] && t[r])) return fail();
      o.give = g; o.get = t; o.by = by; o.id++;
      logFor(st, [st.cur, o.to], `${st.players[by].name} hace una contraoferta`);
      return st;
    }
    if (!canPay(P, o.give) || !canPay(q, o.get)) return fail();
    for (const [r, k] of Object.entries(o.give)) { P.res[r] -= k; q.res[r] += k; }
    for (const [r, k] of Object.entries(o.get)) { q.res[r] -= k; P.res[r] += k; }
    log(st, `${P.name} y ${q.name} llegaron a un acuerdo`);
    ev(st, { kind: 'trade', a: st.cur, b: o.to, give: o.give, get: o.get });
    st.offer = null;
    return st;
  }
  if (by !== st.cur) return fail();
  const building = st.phase === 'main' || st.phase === 'paired';

  switch (a.type) {
    case 'roll': {
      if (st.phase !== 'roll') return fail();
      const d = [1 + RNG.int(6), 1 + RNG.int(6)]; // los dados salen solo del rng: ninguna jugada puede traer su resultado
      st.dice = d; st.rolled = true;
      const s = d[0] + d[1];
      log(st, `${P.name} tira los dados: ${d[0]} + ${d[1]} = ${s}`);
      ev(st, { kind: 'roll', dice: d, pl: st.cur, throw: cleanThrow(a.throw) });
      if (s === 7) {
        const dis = {};
        st.players.forEach((p, i) => { const h = handSize(p); if (h > 7) dis[i] = Math.floor(h / 2); });
        if (Object.keys(dis).length) { st.discard = dis; st.phase = 'discard'; log(st, '¡Siete! Quien tenga más de 7 cartas devuelve la mitad'); }
        else startRobber(st, 'main');
      } else { produce(st, s); st.phase = 'main'; }
      return st;
    }
    case 'robber': {
      if (st.phase !== 'robber' || !robberSpots(st).includes(a.h)) return fail();
      st.robber = a.h;
      ev(st, { kind: 'robber', h: a.h, pl: st.cur });
      const tg = stealTargets(st);
      if (tg.length > 1) { st.phase = 'steal'; return st; } // elige a quién robarle
      if (tg.length === 1 && st.mental) return startStealWait(st, tg[0]);
      if (tg.length === 1) steal(st, tg[0]);
      st.phase = st.afterRobber || 'main'; st.afterRobber = null;
      return st;
    }
    case 'steal': {
      if (st.phase !== 'steal' || !stealTargets(st).includes(a.pl)) return fail();
      if (st.mental) return startStealWait(st, a.pl);
      steal(st, a.pl);
      st.phase = st.afterRobber || 'main'; st.afterRobber = null;
      return st;
    }
    case 'build': {
      const free = st.phase === 'roads' && a.what === 'road';
      if (!building && !free) return fail();
      if (a.what === 'road') {
        if (!roadSpots(st).includes(a.e) || (!free && !canPay(P, COST.road))) return fail();
        if (!free) pay(st, st.cur, COST.road);
        st.roads[a.e] = st.cur; P.left.road--;
        ev(st, { kind: 'build', what: 'road', e: a.e, pl: st.cur });
        if (free) { st.freeRoads--; if (st.freeRoads <= 0 || !roadSpots(st).length) { st.freeRoads = 0; st.phase = st.afterRoads || 'main'; } }
        log(st, `${P.name} construye un camino${free ? ' (gratis)' : ''}`);
        updateLongest(st);
      } else if (a.what === 'settlement') {
        if (!settlementSpots(st).includes(a.v) || !canPay(P, COST.settlement)) return fail();
        pay(st, st.cur, COST.settlement);
        st.buildings[a.v] = { pl: st.cur, city: false }; P.left.settlement--;
        ev(st, { kind: 'build', what: 'settlement', v: a.v, pl: st.cur });
        log(st, `${P.name} funda un pueblo`);
        updateLongest(st);
      } else if (a.what === 'city') {
        if (!citySpots(st).includes(a.v) || !canPay(P, COST.city)) return fail();
        pay(st, st.cur, COST.city);
        st.buildings[a.v].city = true; P.left.city--; P.left.settlement++; // el pueblo vuelve a la reserva del jugador
        ev(st, { kind: 'build', what: 'city', v: a.v, pl: st.cur });
        log(st, `${P.name} convierte un pueblo en ciudad`);
      } else return fail();
      st.offer = null;
      checkWin(st);
      return st;
    }
    case 'buyDev': {
      if (!building || !st.devDeck.length || !canPay(P, COST.dev)) return fail();
      pay(st, st.cur, COST.dev);
      if (st.mental) P.dev.push({ k: null, t: st.turn, j: st.devDeck.shift() }); // solo su dueño la abre (con las llaves de los demás)
      else P.dev.push({ k: draw(RNG, st.devDeck), t: st.turn });
      log(st, `${P.name} compra una carta de desarrollo`);
      ev(st, { kind: 'dev', pl: st.cur });
      st.offer = null;
      checkWin(st);
      return st;
    }
    case 'playDev': {
      if (st.mental) { const e = P.dev.find(d => d.j === a.j); if (!e || (e.k != null && e.k !== a.k) || !DEV_NAME[a.k] || !canPlayDev({ ...st, players: st.players.map((q, i) => (i === st.cur ? { ...q, dev: [{ ...e, k: a.k }] } : q)) }, a.k)) return fail(); e.k = a.k; (st.playedDev ||= []).push(a.k); }
      else if (!canPlayDev(st, a.k)) return fail();
      if (a.k === 'plenty' && (!Array.isArray(a.res) || a.res.length !== 2 || a.res.some(r => !RES.includes(r)))) return fail();
      if (a.k === 'plenty') { const need = {}; for (const r of a.res) need[r] = (need[r] || 0) + 1; if (Object.entries(need).some(([r, k]) => st.bank[r] < k)) return fail(); }
      if (a.k === 'monopoly' && !RES.includes(a.r)) return fail();
      const idx = st.mental ? P.dev.findIndex(d => d.j === a.j) : P.dev.findIndex(d => d.k === a.k && d.t < st.turn);
      P.dev.splice(idx, 1); st.devPlayed = true; st.offer = null;
      log(st, `${P.name} juega ${DEV_NAME[a.k]}`);
      ev(st, { kind: 'playDev', k: a.k, pl: st.cur });
      const back = st.phase; // a dónde se vuelve después
      if (a.k === 'knight') { P.knights++; updateArmy(st, st.cur); startRobber(st, back); }
      else if (a.k === 'road') { st.freeRoads = Math.min(2, P.left.road); st.afterRoads = back; st.phase = st.freeRoads && roadSpots(st).length ? 'roads' : back; }
      else if (a.k === 'plenty') { const res = {}; for (const r of a.res) { give(st, st.cur, r, 1); res[r] = (res[r] || 0) + 1; } ev(st, { kind: 'gain', pl: st.cur, res }); log(st, `y toma ${a.res.map(r => RES_NAME[r].toLowerCase()).join(' y ')} de la reserva`); }
      else if (a.k === 'monopoly') {
        // modo oculto: los que tienen cartas tapadas muestran las de ese recurso antes de entregar todo
        const left = st.mental ? st.players.map((p, i) => i).filter(i => i !== st.cur && st.players[i].tok?.length) : [];
        if (left.length) { st.wait = { kind: 'mono', r: a.r, left, back }; st.phase = 'monoWait'; return st; }
        doMonopoly(st, a.r);
      }
      checkWin(st);
      return st;
    }
    case 'bank': {
      if (!building || !RES.includes(a.give) || !RES.includes(a.get) || a.give === a.get) return fail();
      const k = ratios(st, st.cur)[a.give];
      if (P.res[a.give] < k || st.bank[a.get] < 1) return fail();
      pay(st, st.cur, { [a.give]: k });
      give(st, st.cur, a.get, 1); ev(st, { kind: 'gain', pl: st.cur, res: { [a.get]: 1 } });
      log(st, `${P.name} cambia ${k} ${RES_NAME[a.give].toLowerCase()} por 1 ${RES_NAME[a.get].toLowerCase()}${k < 4 ? ' en el puerto' : ''}`);
      return st;
    }
    case 'offer': {
      // solo en el turno normal (el segundo de la pareja no comercia con jugadores) y con uno de los demás
      if (st.phase !== 'main' || st.pairedTurn || !(a.to >= 0 && a.to < n(st)) || a.to === st.cur) return fail();
      const g = clean(a.give), t = clean(a.get);
      if (!Object.keys(g).length || !Object.keys(t).length || !canPay(P, g) || RES.some(r => g[r] && t[r])) return fail();
      st.offer = { to: a.to, give: g, get: t, by: st.cur, id: (st0.offer?.id || 0) + 1 };
      (st.tries ||= []).push({ to: a.to, give: g, get: t }); // las propuestas de este turno (los bots no repiten la misma)
      log(st, `${P.name} inició un trato con ${st.players[a.to].name}`);
      ev(st, { kind: 'tradeStart', a: st.cur, b: a.to });
      return st;
    }
    case 'showVp': {
      if (!st.mental || !['roll', 'main', 'paired'].includes(st.phase)) return fail();
      const e = P.dev.find(d => d.j === a.j); if (!e || e.k != null) return fail();
      e.k = 'vp'; e.shown = true;
      log(st, `${P.name} muestra una carta de punto`); ev(st, { kind: 'showVp', pl: st.cur });
      checkWin(st);
      return st;
    }
    case 'cancelOffer': { if (!st.offer) return fail(); const o = st.offer; log(st, `${P.name} y ${st.players[o.to].name} no llegaron a un acuerdo`); ev(st, { kind: 'tradeNo', a: st.cur, b: o.to, by: st.cur }); st.offer = null; return st; }
    case 'end': {
      if (!building) return fail();
      nextTurn(st);
      return st;
    }
  }
  return fail();
}
function steal(st, from) {
  const q = st.players[from], P = st.players[st.cur];
  const pool = RES.flatMap(r => Array(q.res[r]).fill(r));
  if (!pool.length) return;
  const r = pool[RNG.int(pool.length)];
  q.res[r]--; P.res[r]++;
  log(st, `${P.name} le roba una carta a ${q.name}`);
  ev(st, { kind: 'steal', from, to: st.cur, r });
}
// Cómo se tiraron los dados (solo para la animación): números sueltos, nada más
function cleanThrow(t) {
  if (!t || typeof t !== 'object') return null;
  const out = {};
  for (const k of ['p', 'v', 'w', 'q', 'seed']) { const x = t[k]; if (Array.isArray(x) && x.length <= 8 && x.every(Number.isFinite)) out[k] = x.slice(); else if (Number.isFinite(x)) out[k] = x; }
  return out;
}
export const fmtRes = o => Object.entries(o).map(([r, k]) => `${k} ${RES_NAME[r].toLowerCase()}`).join(' + ');

// ═══════════════════════ jugadas legales y vista por jugador ═══════════════════════
// Formas acotadas de tratos que se proponen a mano: dar k de un recurso por m de otro.
const TRADE_SHAPES = [[1, 1], [2, 1], [1, 2]];
function* discardCombos(res, need, i = 0, left = need, cur = {}) {
  if (i === RES.length) { if (left === 0) yield { ...cur }; return; }
  const r = RES[i];
  for (let k = 0; k <= Math.min(res[r], left); k++) yield* discardCombos(res, need, i + 1, left - k, k ? { ...cur, [r]: k } : cur);
}
/**
 * Todas las jugadas que `seat` puede hacer ahora. Cada una la acepta applyAction (con `by: seat`, que ya va incluido
 * cuando la jugada no es del jugador del turno). Es la lista exacta salvo en los tratos: ahí se ofrece una lista
 * acotada de formas (1 por 1, 2 por 1 y 1 por 2); applyAction acepta cualquier cantidad. Con `{ offers: false }`
 * no se listan ofertas ni contraofertas (los bots deciden los tratos aparte).
 */
export function legalActions(st, seat, { offers = true } = {}) {
  if (st.phase === 'over') return [];
  const out = [], P = st.players[seat];
  if (st.phase === 'discard') {
    if (!(st.discard?.[seat] > 0)) return [];
    for (const res of discardCombos(P.res, st.discard[seat])) out.push({ type: 'discard', by: seat, res });
    return out;
  }
  const O = st.offer;
  if (O && st.phase === 'main') {
    const resp = offerResponder(st);
    if (seat === resp && canPay(st.players[st.cur], O.give) && canPay(st.players[O.to], O.get)) out.push({ type: 'accept', by: seat });
    if (seat === st.cur || seat === O.to) out.push({ type: 'reject', by: seat });
    if (seat === resp && offers) {
      const A = st.players[st.cur], B = st.players[O.to];
      for (const r of RES) for (const t of RES) if (r !== t) for (const [k, m] of TRADE_SHAPES) {
        // la contraoferta se guarda vista desde el jugador del turno: él da `give` y recibe `get` del otro
        if (resp === st.cur ? A.res[r] >= k : B.res[t] >= m) out.push({ type: 'counter', by: seat, give: { [r]: k }, get: { [t]: m } });
      }
    }
  }
  if (seat !== st.cur) return out;
  switch (st.phase) {
    case 'order': case 'roll': out.push({ type: 'roll' }); break;
    case 'setup':
      if (st.setup.need === 'settlement') for (const v of settlementSpots(st, seat)) out.push({ type: 'settlement', v });
      else for (const e of roadSpots(st, seat)) out.push({ type: 'road', e });
      break;
    case 'robber': for (const h of robberSpots(st)) out.push({ type: 'robber', h }); break;
    case 'steal': for (const pl of stealTargets(st)) out.push({ type: 'steal', pl }); break;
    case 'roads': for (const e of roadSpots(st, seat)) out.push({ type: 'build', what: 'road', e }); break;
    case 'main': case 'paired': {
      if (canPay(P, COST.road)) for (const e of roadSpots(st, seat)) out.push({ type: 'build', what: 'road', e });
      if (canPay(P, COST.settlement)) for (const v of settlementSpots(st, seat)) out.push({ type: 'build', what: 'settlement', v });
      if (canPay(P, COST.city)) for (const v of citySpots(st, seat)) out.push({ type: 'build', what: 'city', v });
      if (st.devDeck.length && canPay(P, COST.dev)) out.push({ type: 'buyDev' });
      for (const k of ['knight', 'road', 'monopoly', 'plenty']) {
        if (!canPlayDev(st, k)) continue;
        if (k === 'monopoly') for (const r of RES) out.push({ type: 'playDev', k, r });
        else if (k === 'plenty') {
          for (let i = 0; i < RES.length; i++) for (let j = i; j < RES.length; j++) {
            const need = {}; for (const r of [RES[i], RES[j]]) need[r] = (need[r] || 0) + 1;
            if (Object.entries(need).every(([r, n]) => st.bank[r] >= n)) out.push({ type: 'playDev', k, res: [RES[i], RES[j]] });
          }
        } else out.push({ type: 'playDev', k });
      }
      const rt = ratios(st, seat);
      for (const give of RES) if (P.res[give] >= rt[give]) for (const get of RES) if (get !== give && st.bank[get] >= 1) out.push({ type: 'bank', give, get });
      if (st.phase === 'main' && !st.pairedTurn && offers) {
        for (let to = 0; to < st.players.length; to++) if (to !== seat) for (const r of RES) for (const t of RES) if (r !== t) for (const [k, m] of TRADE_SHAPES) if (P.res[r] >= k) out.push({ type: 'offer', to, give: { [r]: k }, get: { [t]: m } });
      }
      if (O) out.push({ type: 'cancelOffer' });
      out.push({ type: 'end' });
      break;
    }
  }
  // el caballero también se puede jugar antes de tirar
  if (st.phase === 'roll' && canPlayDev(st, 'knight')) out.push({ type: 'playDev', k: 'knight' });
  return out;
}

const redactEvent = (e, seat) => {
  if (e.kind === 'steal' && seat !== e.from && seat !== e.to) { const { r, ...rest } = e; return rest; }
  if (e.kind === 'pay' && e.secret && seat !== e.pl) return { ...e, res: {} };
  if (e.kind === 'trade' && seat !== e.a && seat !== e.b) return { ...e, give: {}, get: {} };
  return e;
};
/**
 * Lo que `seat` puede ver de la partida: de las manos ajenas solo cuántas cartas hay, de las cartas de desarrollo
 * ajenas solo cuántas y de qué turno, del mazo solo cuántas quedan, de un trato ajeno solo que existe, y nada de
 * semillas. (Al terminar la partida se muestra todo.) `seat` puede ser -1 o null para un espectador.
 */
export function view(st, seat) {
  const v = JSON.parse(JSON.stringify(st));
  v.devDeckCount = st.devDeck.length; delete v.devDeck; delete v.seed;
  if (st.phase !== 'over') {
    v.players.forEach((p, i) => {
      if (i === seat) return;
      p.n = handSize(st.players[i]); p.res = null;
      p.dev = st.players[i].dev.map(d => (d.shown ? { ...d } : { k: null, t: d.t, ...(d.j != null ? { j: d.j } : {}) }));
    });
    if (v.offer && seat !== st.cur && seat !== st.offer.to) v.offer = { to: st.offer.to, by: st.offer.by, hidden: true };
  }
  v.log = st.log.map(l => logLine(l, seat)).filter(l => l != null);
  v.events = st.events.map(e => redactEvent(e, seat));
  v.seat = seat;
  return v;
}
