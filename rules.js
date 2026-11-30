// rules.js — lógica pura del juego (sin DOM). Pensada para poder correr también en un servidor
// cuando agreguemos multijugador online: todo el estado es JSON y avanza solo con applyAction().

export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // N, E, S, O
export const key = (x, y) => x + ',' + y;

// Cada lado tiene 3 segmentos, numerados en sentido horario: N=0..2 (de oeste a este), E=3..5, S=6..8, O=9..11
const N = [0, 1, 2], E = [3, 4, 5], S = [6, 7, 8], W = [9, 10, 11];
const fl = (...a) => a.flat();

function def(id, count, feats, opt = {}) {
  const segFeat = new Array(12).fill(-1);
  feats.forEach((ft, i) => {
    ft.s = ft.s || [];
    for (const g of ft.s) {
      if (segFeat[g] !== -1) throw new Error(`Ficha ${id}: segmento ${g} duplicado`);
      segFeat[g] = i;
    }
    ft.sides = [...new Set(ft.s.map(g => Math.floor(g / 3)))];
  });
  const miss = segFeat.indexOf(-1);
  if (miss !== -1) throw new Error(`Ficha ${id}: falta el segmento ${miss}`);
  // Un campo toca una ciudad si algún segmento suyo es vecino (en el anillo) de un segmento de ciudad
  feats.forEach(ft => {
    if (ft.t !== 'field' || ft.adj) return;
    const adj = new Set();
    for (const g of ft.s) for (const d of [11, 1]) {
      const j = segFeat[(g + d) % 12];
      if (feats[j].t === 'city') adj.add(j);
    }
    ft.adj = [...adj];
  });
  return { id, count, feats, segFeat, river: feats.some(f => f.t === 'river'), ...opt };
}

// Fichas oficiales (edición C3 de la Big Box 2022). Datos de losetas tomados del juego Agartha de Patoje
// (github.com/Patoje/Agartha), que los transcribió de las imágenes de referencia de WikiCarpedia.
// Notación: c(lados) ciudad · r(segmentos) camino · f(segmentos, ciudades vecinas) campo · m() monasterio · gd() jardín.
const c = (s, o = {}) => ({ t: 'city', s, ...o });
const r = (s, o = {}) => ({ t: 'road', s, ...o });
const rv = (s, o = {}) => ({ t: 'river', s, ...o });
const f = (s, adj, o = {}) => ({ t: 'field', s, ...(adj ? { adj } : {}), ...o });
const m = (o = {}) => ({ t: 'monastery', ...o });
const gd = (o = {}) => ({ t: 'garden', ...o });
const ALL = fl(N, E, S, W);

// ---------- Juego base (72). Una copia de E, H, I, M, N, R, U y V trae jardín (para el Abad) ----------
const BASE_SPECS = [
  ['A', 2, 0, () => [m(), r([7]), f([0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11])], 'Monasterio con camino'],
  ['B', 4, 0, () => [m(), f(ALL)], 'Monasterio'],
  ['C', 1, 0, () => [c(ALL, { shield: 1 })], 'Ciudad completa con escudo'],
  ['D', 4, 0, () => [c(N), r([4, 10]), f([3, 11]), f([5, 6, 7, 8, 9])], 'Ciudad y camino recto (ficha inicial)'],
  ['E', 5, 1, () => [c(N), f(fl(E, S, W))], 'Ciudad en un lado'],
  ['F', 2, 0, () => [c(fl(E, W), { shield: 1 }), f(N), f(S)], 'Ciudad que cruza con escudo'],
  ['G', 1, 0, () => [c(fl(N, S)), f(E), f(W)], 'Ciudad que cruza'],
  ['H', 3, 1, () => [c(E), c(W), f(fl(N, S))], 'Dos ciudades enfrentadas'],
  ['I', 2, 1, () => [c(N), c(E), f(fl(S, W))], 'Dos ciudades en esquina'],
  ['J', 3, 0, () => [c(N), r([4, 7]), f([5, 6]), f([3, 8, 9, 10, 11])], 'Ciudad y curva a la derecha'],
  ['K', 3, 0, () => [c(N), r([10, 7]), f([8, 9]), f([3, 4, 5, 6, 11])], 'Ciudad y curva a la izquierda'],
  ['L', 3, 0, () => [c(N), r([4]), r([7]), r([10]), f([3, 11]), f([5, 6]), f([8, 9])], 'Ciudad y cruce de tres'],
  ['M', 2, 1, () => [c(fl(N, W), { shield: 1 }), f(fl(E, S))], 'Ciudad en esquina con escudo'],
  ['N', 3, 1, () => [c(fl(N, W)), f(fl(E, S))], 'Ciudad en esquina'],
  ['O', 2, 0, () => [c(fl(N, W), { shield: 1 }), r([4, 7]), f([5, 6]), f([3, 8])], 'Ciudad en esquina con escudo y curva'],
  ['P', 3, 0, () => [c(fl(N, W)), r([4, 7]), f([5, 6]), f([3, 8])], 'Ciudad en esquina y curva'],
  ['Q', 1, 0, () => [c(fl(N, E, W), { shield: 1 }), f(S)], 'Ciudad en tres lados con escudo'],
  ['R', 3, 1, () => [c(fl(N, E, W)), f(S)], 'Ciudad en tres lados'],
  ['S', 2, 0, () => [c(fl(N, E, W), { shield: 1 }), r([7]), f([6]), f([8])], 'Ciudad en tres lados con escudo y camino'],
  ['T', 1, 0, () => [c(fl(N, E, W)), r([7]), f([6]), f([8])], 'Ciudad en tres lados y camino'],
  ['U', 8, 1, () => [r([1, 7]), f([2, 3, 4, 5, 6]), f([8, 9, 10, 11, 0])], 'Camino recto'],
  ['V', 9, 1, () => [r([10, 7]), f([8, 9]), f([11, 0, 1, 2, 3, 4, 5, 6])], 'Camino en curva'],
  ['W', 4, 0, () => [r([4]), r([7]), r([10]), f([11, 0, 1, 2, 3]), f([5, 6]), f([8, 9])], 'Cruce de tres caminos'],
  ['X', 1, 0, () => [r([1]), r([4]), r([7]), r([10]), f([2, 3]), f([5, 6]), f([8, 9]), f([11, 0])], 'Cruce de cuatro caminos'],
];
export const BASE = BASE_SPECS.flatMap(([id, n, gardens, feats, name]) => [
  def(id, n - gardens, feats(), { name }),
  ...(gardens ? [def(id + 'g', gardens, [...feats(), gd()], { name: name + ' (con jardín)', letter: id })] : []),
]);

// ---------- El Río (12, edición C3): nacimiento, 10 intermedias y lago con monasterio ----------
export const RIVER = [
  def('RA', 1, [rv([7]), r([1, 4]), f([2, 3]), f([5, 6, 8, 9, 10, 11, 0])], { spring: true, name: 'Nacimiento del río y camino en curva' }),
  def('RB', 1, [c(N), rv([4, 10]), r([7]), f([11], [0]), f([3], [0]), f([5, 6]), f([8, 9])], { bridge: 'v', name: 'Río, ciudad y puente' }),
  def('RC', 1, [c(N), c(S), rv([4, 10]), f([3, 11], [0]), f([5, 9], [1])], { name: 'Río entre dos ciudades' }),
  def('RD', 1, [rv([1, 7]), f([2, 3, 4, 5, 6]), f([8, 9, 10, 11, 0])], { island: true, name: 'Río recto con isla' }),
  def('RE', 1, [c(fl(N, E)), rv([10, 7]), f([6, 11], [0]), f([8, 9])], { name: 'Río y ciudad en esquina' }),
  def('RF', 1, [rv([1, 7]), f([2, 3, 4, 5, 6]), f([8, 9, 10, 11, 0])], { name: 'Río serpenteante' }),
  def('RG', 1, [rv([1, 10]), f([11, 0]), f([2, 3, 4, 5, 6, 7, 8, 9])], { name: 'Río en curva' }),
  def('RH', 1, [m({ pos: [0.5, 0.22] }), rv([4, 10]), r([7]), f([11, 0, 1, 2, 3]), f([5, 6]), f([8, 9])], { bridge: 'v', name: 'Río, monasterio y puente' }),
  def('RI', 1, [r([1, 10]), rv([7, 4]), f([11, 0]), f([2, 3, 8, 9]), f([5, 6])], { name: 'Río en curva y camino en curva' }),
  def('RJ', 1, [rv([7, 4]), f([5, 6]), f([8, 9, 10, 11, 0, 1, 2, 3]), gd({ pos: [0.3, 0.3] })], { name: 'Río en curva con jardín' }),
  def('RK', 1, [rv([1, 7]), r([4, 10]), f([11, 0]), f([2, 3]), f([5, 6]), f([8, 9])], { bridge: 'h', name: 'Río y camino con puente' }),
  def('RL', 1, [rv([1], { end: [0.5, 0.34] }), m({ pos: [0.5, 0.8] }), f([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0])], { lake: true, name: 'Lago con monasterio' }),
];

// ---------- Posadas y Catedrales (18): posadas, catedrales, seguidor grande ----------
const EXP_INNS = [
  def('IA', 1, [r([10, 7], { inn: 1 }), f([8, 9]), f([11, 0, 1, 2, 3, 4, 5, 6])], { name: 'Posada junto a camino en curva' }),
  def('IB', 1, [r([10, 4], { inn: 1 }), f([11, 0, 1, 2, 3]), f([5, 6, 7, 8, 9]), gd({ pos: [0.5, 0.78] })], { name: 'Posada junto a camino recto, con jardín' }),
  def('IC', 1, [r([10], { inn: 1 }), r([4]), r([7]), f([11, 0, 1, 2, 3]), f([5, 6]), f([8, 9])], { name: 'Posada en un cruce de tres' }),
  def('ID', 1, [m(), r([10]), f([11, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9])], { name: 'Monasterio con camino' }),
  def('IE', 1, [r([1, 10]), r([4, 7]), f([11, 0]), f([2, 3, 8, 9]), f([5, 6])], { name: 'Dos caminos en curva' }),
  def('IF', 1, [c(fl(N, W)), r([4]), f([3], [0]), f([5, 6, 7, 8], [0])], { name: 'Ciudad en esquina y camino hasta la puerta' }),
  def('IG', 1, [c(fl(N, W)), f(fl(E, S), [0])], { name: 'Ciudad en esquina' }),
  def('IH', 1, [c(ALL), f([], [0]), gd()], { name: 'Ciudad en anillo con campo interior y jardín' }),
  def('II', 1, [c(N), c(S), r([10]), r([4]), f([11], [0]), f([3], [0]), f([5], [1]), f([9], [1])], { name: 'Dos ciudades y aldea en el medio' }),
  def('IJ', 1, [c(N), r([7]), f([3, 4, 5, 6], [0]), f([8, 9, 10, 11], [0])], { name: 'Ciudad y camino hasta la puerta' }),
  def('IK', 2, [c(ALL, { cathedral: 1 })], { name: 'Catedral' }),
  def('IL', 1, [c(fl(N, W), { shield: 1 }), r([4, 7], { inn: 1 }), f([5, 6]), f([3, 8], [0])], { name: 'Ciudad en esquina con escudo, posada y curva' }),
  def('IM', 1, [c(N), r([10, 7], { inn: 1 }), f([8, 9]), f([3, 4, 5, 6, 11], [0])], { name: 'Ciudad, posada y curva' }),
  def('IN', 1, [c(fl(N, W)), r([7], { inn: 1 }), f([3, 4, 5, 6], [0]), f([8], [0])], { name: 'Ciudad en esquina, posada y camino' }),
  def('IO', 1, [c(fl(N, E, W)), f(S, [0])], { name: 'Ciudad en tres lados' }),
  def('IP', 1, [c(fl(N, W), { shield: 1 }), c(S), f(E, [0, 1])], { name: 'Ciudad en esquina con escudo y otra ciudad' }),
  def('IQ', 1, [c(fl(E, S, W), { shield: 1 }), r([1]), f([0], [0]), f([2], [0])], { name: 'Ciudad en tres lados con escudo y camino' }),
];

// ---------- Comerciantes y Constructores (24): vino, trigo y tela; constructor y cerdo ----------
const tr = { good: 'trigo' }, te = { good: 'tela' }, vi = { good: 'vino' };
const EXP_TRADERS = [
  def('TA', 1, [c(N), r([4]), f([3], [0]), f([5, 6, 7, 8, 9, 10, 11], [0])], { name: 'Ciudad y camino hasta la puerta' }),
  def('TB', 1, [r([1, 7]), r([10, 4]), f([11, 0]), f([2, 3]), f([5, 6]), f([8, 9])], { bridge: 'h', name: 'Caminos que se cruzan por un puente' }),
  def('TC', 1, [c(N), r([7]), r([10, 4]), f([11], [0]), f([3], [0]), f([5, 6]), f([8, 9])], { bridge: 'h', name: 'Ciudad, camino y puente' }),
  def('TD', 1, [c(W), c(fl(N, E), tr), r([7]), f([8], [0, 1]), f([6], [1])], { name: 'Trigo: dos ciudades y camino' }),
  def('TE', 1, [c(fl(E, W), tr), r([7]), f(N, [0]), f([6], [0]), f([8], [0])], { name: 'Trigo: ciudad que cruza y camino' }),
  def('TF', 2, [c(fl(N, W), tr), r([7]), f([3, 4, 5, 6], [0]), f([8], [0])], { name: 'Trigo: ciudad en esquina y camino' }),
  def('TG', 1, [c(fl(N, W), tr), f(fl(E, S), [0])], { name: 'Trigo: ciudad en esquina' }),
  def('TH', 1, [c(fl(N, E, W), tr), f(S, [0])], { name: 'Trigo: ciudad en tres lados' }),
  def('TJ', 1, [m(), r([10]), r([4]), f([11, 0, 1, 2, 3]), f([5, 6, 7, 8, 9])], { name: 'Monasterio entre dos caminos' }),
  def('TK', 1, [c(fl(N, E), te), r([7]), f([8, 9, 10, 11], [0]), f([6], [0]), gd({ pos: [0.24, 0.76] })], { name: 'Tela: ciudad en esquina, camino y jardín' }),
  def('TL', 1, [c(fl(N, E), te), r([7]), f([8, 9, 10, 11], [0]), f([6], [0])], { name: 'Tela: ciudad en esquina y camino' }),
  def('TM', 1, [c(ALL, te), f([], [0])], { name: 'Tela: ciudad en anillo con campo interior' }),
  def('TN', 1, [c(ALL, te), f([], [0]), f([], [0])], { name: 'Tela: ciudad con dos campos interiores' }),
  def('TO', 1, [c(fl(N, W), te), r([7]), f([3, 4, 5, 6], [0]), f([8], [0])], { name: 'Tela: ciudad en esquina y camino' }),
  def('TP', 1, [c(fl(E, S, W), vi), f(N, [0]), f([], [0])], { name: 'Vino: ciudad en tres lados con campo interior' }),
  def('TQ', 1, [c(fl(E, W), vi), f(N, [0]), f(S, [0])], { name: 'Vino: ciudad que cruza' }),
  def('TR', 1, [c(fl(E, W), vi), r([1]), r([7]), f([0], [0]), f([2], [0]), f([6], [0]), f([8], [0])], { name: 'Vino: ciudad que cruza con dos caminos' }),
  def('TS', 1, [c(fl(E, W), vi), f(N, [0]), r([7]), f([6], [0]), f([8], [0])], { name: 'Vino: ciudad que cruza y camino' }),
  def('TT', 1, [c(fl(N, W), vi), f(fl(E, S), [0])], { name: 'Vino: ciudad en esquina' }),
  def('TU', 1, [c(fl(N, W), vi), r([4, 7]), f([5, 6]), f([3, 8], [0]), gd({ pos: [0.76, 0.76] })], { name: 'Vino: ciudad en esquina, curva y jardín' }),
  def('TV', 1, [c(fl(N, E, W), vi), r([7]), f([6], [0]), f([8], [0])], { name: 'Vino: ciudad en tres lados y camino' }),
  def('TW', 1, [c(fl(N, S, W), vi), f(E, [0])], { name: 'Vino: ciudad en tres lados' }),
  def('TX', 1, [c(fl(N, W), vi), c(fl(E, S)), f([], [0, 1])], { name: 'Vino: dos ciudades en diagonal con campo interior' }),
];

export const EXPANSIONS = { inns: EXP_INNS, traders: EXP_TRADERS };
export const GOODS = ['vino', 'trigo', 'tela'];

export const DEFS = {};
for (const d of [...BASE, ...RIVER, ...EXP_INNS, ...EXP_TRADERS]) DEFS[d.id] = d;

// ---------- utilidades ----------
function rand(st) {
  let t = (st.rng = (st.rng + 0x6D2B79F5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffle(st, a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand(st) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function featAt(id, rot, g) { return DEFS[id].segFeat[(g - 3 * rot + 12) % 12]; }
export function segType(id, rot, g) { return DEFS[id].feats[featAt(id, rot, g)].t; }

export function find(st, i) {
  const f = st.feats;
  while (f[i].p !== i) { f[i].p = f[f[i].p].p; i = f[i].p; }
  return i;
}
function union(st, a, b) {
  a = find(st, a); b = find(st, b);
  if (a === b) return a;
  const A = st.feats[a], B = st.feats[b];
  B.p = a;
  for (const t of B.tiles) if (!A.tiles.includes(t)) A.tiles.push(t);
  A.open += B.open; A.shields += B.shields; A.adj.push(...B.adj);
  A.done = A.done || B.done;
  A.inn = A.inn || B.inn; A.cathedral = A.cathedral || B.cathedral;
  for (const g in B.goods) A.goods[g] = (A.goods[g] || 0) + B.goods[g];
  B.goods = {};
  B.tiles = []; B.adj = [];
  return a;
}
export function countAround(st, x, y) {
  let n = 0;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (st.board[key(x + dx, y + dy)]) n++;
  return n;
}
function riverOut(id, rot, inDir) {
  for (let s = 0; s < 4; s++) if (s !== inDir && segType(id, rot, s * 3 + 1) === 'river') return s;
  return -1;
}

// ---------- colocación ----------
export function canPlace(st, id, x, y, rot) {
  if (st.board[key(x, y)]) return false;
  let nbs = 0;
  for (let s = 0; s < 4; s++) {
    const nb = st.board[key(x + DIRS[s][0], y + DIRS[s][1])];
    if (!nb) continue;
    nbs++;
    for (let k = 0; k < 3; k++)
      if (segType(id, rot, s * 3 + k) !== segType(nb.id, nb.rot, ((s + 2) % 4) * 3 + 2 - k)) return false;
  }
  if (!nbs) return false;
  const d = DEFS[id];
  if (d.river && st.river) {
    const r = st.river;
    if (x !== r.x || y !== r.y) return false;
    if (segType(id, rot, r.dir * 3 + 1) !== 'river') return false;
    const out = riverOut(id, rot, r.dir);
    if (out !== -1) {
      if (st.board[key(x + DIRS[out][0], y + DIRS[out][1])]) return false;
      // El río no puede girar dos veces seguidas hacia el mismo lado (evita que se cierre sobre sí mismo)
      const turn = (out - ((r.dir + 2) % 4) + 4) % 4;
      if (turn !== 0 && turn === r.lastTurn) return false;
    }
  }
  return true;
}

export function legalSpots(st, id) {
  const d = DEFS[id];
  const cells = new Set();
  if (d.river && st.river) cells.add(key(st.river.x, st.river.y));
  else for (const k in st.board) {
    const t = st.board[k];
    for (const [dx, dy] of DIRS) { const kk = key(t.x + dx, t.y + dy); if (!st.board[kk]) cells.add(kk); }
  }
  const out = [];
  for (const c of cells) {
    const [x, y] = c.split(',').map(Number);
    const rots = [0, 1, 2, 3].filter(r => canPlace(st, id, x, y, r));
    if (rots.length) out.push({ x, y, rots });
  }
  return out;
}

function placeRaw(st, id, x, y, rot) {
  const d = DEFS[id], k = key(x, y), base = st.feats.length;
  d.feats.forEach((ft, i) => st.feats.push({
    p: base + i, t: ft.t, tiles: [k],
    open: (ft.t === 'city' || ft.t === 'road' || ft.t === 'river') ? ft.sides.length : 0,
    shields: ft.shield ? 1 : 0, adj: (ft.adj || []).map(j => base + j), done: false,
    inn: !!ft.inn, cathedral: !!ft.cathedral, goods: ft.good ? { [ft.good]: 1 } : {},
  }));
  st.board[k] = { id, rot, base, x, y };
  for (let s = 0; s < 4; s++) {
    const nb = st.board[key(x + DIRS[s][0], y + DIRS[s][1])];
    if (!nb) continue;
    for (let kk = 0; kk < 3; kk++) {
      const a = base + featAt(id, rot, s * 3 + kk);
      const b = nb.base + featAt(nb.id, nb.rot, ((s + 2) % 4) * 3 + 2 - kk);
      const r = union(st, a, b);
      const t = st.feats[r].t;
      if (kk === 1 && (t === 'city' || t === 'road' || t === 'river')) st.feats[r].open -= 2;
    }
  }
  if (d.river && st.river) {
    const r = st.river;
    const out = riverOut(id, rot, r.dir);
    if (out === -1) st.river = null;
    else {
      const turn = (out - ((r.dir + 2) % 4) + 4) % 4;
      st.river = { x: x + DIRS[out][0], y: y + DIRS[out][1], dir: (out + 2) % 4, lastTurn: turn || r.lastTurn };
    }
  }
}

function drawNext(st) {
  for (;;) {
    let id;
    if (st.riverDeck.length) id = st.riverDeck.shift();
    else if (st.deck.length) id = st.deck.shift();
    else { st.current = null; endGame(st); return; }
    if (legalSpots(st, id).length) { st.current = id; return; }
    st.log.push('Una ficha no encajaba en ningún lado y se descartó.');
  }
}

export function remaining(st) { return st.deck.length + st.riverDeck.length + (st.current ? 1 : 0); }

// ---------- seguidores y puntuación ----------
// Tipos de figura: seguidor, seguidor grande (cuenta 2), abad (monasterios y jardines),
// constructor (turno doble) y cerdo (el granjero cobra 4 por ciudad). Constructor y cerdo no cuentan para la mayoría.
export const KINDS = ['normal', 'big', 'abbot', 'builder', 'pig'];
const STRENGTH = { normal: 1, big: 2, abbot: 1, builder: 0, pig: 0 };
const SUPPLY = { normal: 'meeples', big: 'big', abbot: 'abbot', builder: 'builder', pig: 'pig' };
export const supplyOf = (P, k) => P[SUPPLY[k]] || 0;
const kindOf = m => m.kind || (m.big ? 'big' : 'normal');
const isFollower = m => STRENGTH[kindOf(m)] > 0;

/** Lugares de la ficha recién puesta donde el jugador actual puede poner cada tipo de figura. */
export function meepleSpots(st) {
  if (st.phase !== 'meeple' || !st.last) return [];
  const P = st.players[st.cur], me = st.cur;
  const t = st.board[key(st.last.x, st.last.y)];
  const out = [];
  DEFS[t.id].feats.forEach((ft, i) => {
    if (ft.t === 'river') return;
    const root = find(st, t.base + i);
    const here = st.meeples.filter(m => find(st, m.fid) === root);
    let kinds;
    if (here.length) {
      // ya ocupado: solo constructor (camino o ciudad) o cerdo (campo), donde tengas un seguidor tuyo
      const mine = here.some(m => m.pl === me && (kindOf(m) === 'normal' || kindOf(m) === 'big'));
      const helper = ft.t === 'city' || ft.t === 'road' ? 'builder' : ft.t === 'field' ? 'pig' : null;
      kinds = mine && helper && !here.some(m => m.pl === me && kindOf(m) === helper) ? [helper] : [];
    } else if (ft.t === 'city' || ft.t === 'road') kinds = ['normal', 'big'];
    else if (ft.t === 'field') kinds = st.opts.farmers ? ['normal', 'big'] : [];
    else if (ft.t === 'monastery') kinds = ['normal', 'big', 'abbot'];
    else if (ft.t === 'garden') kinds = ['abbot'];
    else kinds = [];
    kinds = kinds.filter(k => supplyOf(P, k) > 0);
    if (kinds.length) out.push({ li: i, kinds });
  });
  return out;
}
/** Índices de la ficha donde puede ir una figura del tipo `kind` (por defecto, un seguidor común). */
export function meepleOptions(st, kind = 'normal') { return meepleSpots(st).filter(s => s.kinds.includes(kind)).map(s => s.li); }
export const myAbbot = st => st.phase === 'meeple' && st.meeples.find(m => m.pl === st.cur && kindOf(m) === 'abbot');
/** Lo que valdría retirar ahora el abad del jugador actual. */
export function abbotValue(st) {
  const a = myAbbot(st); if (!a) return 0;
  const g = st.feats[find(st, a.fid)], tt = st.board[g.tiles[0]];
  return countAround(st, tt.x, tt.y);
}

const LABEL = { city: 'Ciudad', road: 'Camino', monastery: 'Monasterio', garden: 'Jardín', field: 'Campo' };

function giveBack(st, ms) {
  for (const m of ms) { const P = st.players[m.pl], k = SUPPLY[kindOf(m)]; P[k] = (P[k] || 0) + 1; }
  st.meeples = st.meeples.filter(m => !ms.includes(m));
}

function award(st, root, pts, label, final, pigBonus = 0) {
  const ms = st.meeples.filter(m => find(st, m.fid) === root);
  if (!ms.length) return;
  const cnt = {};
  ms.forEach(m => { const s = STRENGTH[kindOf(m)]; if (s) cnt[m.pl] = (cnt[m.pl] || 0) + s; });
  const vals = Object.values(cnt);
  if (pts > 0 && vals.length) {
    const mx = Math.max(...vals);
    const winners = Object.keys(cnt).filter(p => cnt[p] === mx).map(Number);
    const lead = ms.find(isFollower) || ms[0];
    for (const p of winners) {
      const extra = pigBonus && ms.some(m => m.pl === p && kindOf(m) === 'pig') ? pigBonus : 0;
      st.players[p].score += pts + extra;
      st.events.push({ at: { x: lead.x, y: lead.y, li: lead.li }, pts: pts + extra, players: [p], label: label + (extra ? ' con cerdo' : '') });
      st.log.push(`${st.players[p].name} +${pts + extra} · ${label}${extra ? ' con cerdo' : ''}`);
    }
  }
  if (!final) giveBack(st, ms);
}

// constructor y cerdo vuelven a la mano si su dueño ya no tiene seguidores en esa construcción
function sweepHelpers(st) {
  const back = st.meeples.filter(h => (kindOf(h) === 'builder' || kindOf(h) === 'pig') &&
    !st.meeples.some(m => m.pl === h.pl && isFollower(m) && find(st, m.fid) === find(st, h.fid)));
  if (back.length) giveBack(st, back);
}

function cityValue(g, done) {
  if (done) return (g.cathedral ? 3 : 2) * (g.tiles.length + g.shields);
  return g.cathedral ? 0 : g.tiles.length + g.shields;
}

function scoreTurn(st) {
  const { x, y } = st.last;
  const t = st.board[key(x, y)];
  const d = DEFS[t.id];
  const roots = new Set();
  d.feats.forEach((ft, i) => { if (ft.t === 'city' || ft.t === 'road') roots.add(find(st, t.base + i)); });
  for (const r of roots) {
    const g = st.feats[r];
    if (g.open === 0 && !g.done) {
      g.done = true;
      const pts = g.t === 'city' ? cityValue(g, true) : (g.inn ? 2 : 1) * g.tiles.length;
      award(st, r, pts, LABEL[g.t] + (g.t === 'city' ? ' completa' : ' completo') + (g.cathedral ? ' con catedral' : g.inn ? ' con posada' : ''), false);
      if (g.t === 'city') {
        const got = GOODS.filter(k => g.goods[k]).map(k => `${g.goods[k]} ${k}`);
        if (got.length) {
          const P = st.players[st.cur];
          for (const k of GOODS) if (g.goods[k]) P.goods[k] = (P.goods[k] || 0) + g.goods[k];
          st.log.push(`${P.name} cerró la ciudad y se lleva ${got.join(', ')}`);
          st.events.push({ at: { x, y, li: -1 }, pts: 0, players: [st.cur], label: got.join(' · '), goods: true });
        }
      }
    }
  }
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const tt = st.board[key(x + dx, y + dy)];
    if (!tt) continue;
    DEFS[tt.id].feats.forEach((ft, i) => {
      if (ft.t !== 'monastery' && ft.t !== 'garden') return;
      const fi = tt.base + i, g = st.feats[fi];
      if (!g.done && countAround(st, tt.x, tt.y) === 9) { g.done = true; award(st, fi, 9, LABEL[ft.t] + ' completo', false); }
    });
  }
  sweepHelpers(st);
}

function endGame(st) {
  st.phase = 'over';
  st.log.push('— Fin de la partida: puntuación final —');
  const seen = new Set();
  for (const m of [...st.meeples]) {
    const r = find(st, m.fid);
    if (seen.has(r)) continue;
    seen.add(r);
    const g = st.feats[r];
    if (g.done) continue;
    let pts = 0, label = '', pig = 0;
    if (g.t === 'road') { pts = g.inn ? 0 : g.tiles.length; label = g.inn ? 'Posada sin camino terminado' : 'Camino sin terminar'; }
    else if (g.t === 'city') { pts = cityValue(g, false); label = g.cathedral ? 'Catedral sin terminar' : 'Ciudad sin terminar'; }
    else if (g.t === 'monastery' || g.t === 'garden') { const tt = st.board[g.tiles[0]]; pts = countAround(st, tt.x, tt.y); label = LABEL[g.t] + ' sin terminar'; }
    else if (g.t === 'field') {
      const cities = new Set(g.adj.map(c => find(st, c)).filter(c => st.feats[c].open === 0));
      pts = 3 * cities.size; pig = cities.size; label = `Campo (${cities.size} ciudad${cities.size === 1 ? '' : 'es'})`;
    }
    award(st, r, pts, label, true, pig);
  }
  if (st.opts.exp && st.opts.exp.includes('traders')) for (const k of GOODS) {
    const mx = Math.max(...st.players.map(p => p.goods[k] || 0));
    if (mx <= 0) continue;
    st.players.forEach((p, i) => {
      if ((p.goods[k] || 0) === mx) {
        p.score += 10;
        st.log.push(`${p.name} +10 · más ${k}`);
        st.events.push({ at: null, pts: 10, players: [i], label: `Más ${k}` });
      }
    });
  }
}

// ---------- API ----------
export function newGame({ players, river = true, farmers = true, abbot = true, big = true, exp = [], size = 'full', timer = 0, seed = (Date.now() & 0x7fffffff) }) {
  const traders = exp.includes('traders');
  const st = {
    v: 2, rng: seed | 0,
    players: players.map(p => ({ name: p.name, color: p.color, score: 0, meeples: 7, big: big ? 1 : 0, abbot: abbot ? 1 : 0, builder: traders ? 1 : 0, pig: traders ? 1 : 0, goods: {} })),
    cur: 0, board: {}, feats: [], meeples: [], nextId: 1,
    deck: [], riverDeck: [], current: null, phase: 'place', last: null, river: null,
    opts: { river, farmers, abbot, big, exp, size, timer }, log: [], events: [], turn: 1, undo: null, bonus: false, inBonus: false,
  };
  const base = [];
  for (const d of [...BASE, ...exp.flatMap(e => EXPANSIONS[e] || [])]) for (let i = 0; i < d.count; i++) base.push(d.id);
  if (river) {
    const mids = [];
    for (const d of RIVER) if (d.id !== 'RA' && d.id !== 'RL') for (let i = 0; i < d.count; i++) mids.push(d.id);
    st.riverDeck = [...shuffle(st, mids), 'RL'];
    placeRaw(st, 'RA', 0, 0, 0);
    st.river = { x: 0, y: 1, dir: 0, lastTurn: 0 };
  } else {
    base.splice(base.indexOf('D'), 1);
    placeRaw(st, 'D', 0, 0, 0);
  }
  st.deck = shuffle(st, base);
  const LIM = { medium: 50, short: 30 };
  if (LIM[size]) st.deck = st.deck.slice(0, LIM[size]);
  drawNext(st);
  st.log.push(river ? 'Empieza la partida. Primero se arma el río.' : 'Empieza la partida.');
  return st;
}

function endTurn(st) {
  st.undo = null;
  scoreTurn(st);
  if (st.bonus && !st.inBonus) { st.inBonus = true; st.log.push(`${st.players[st.cur].name} juega otra ficha gracias a su constructor.`); }
  else { st.inBonus = false; st.cur = (st.cur + 1) % st.players.length; }
  st.bonus = false;
  st.turn++;
  st.phase = 'place';
  drawNext(st);
}

// Acciones: {type:'place',x,y,rot} | {type:'meeple',feat:índice|null, kind} | {type:'abbot'} (retirar el abad) | {type:'undo'}
export function applyAction(st, a) {
  st = JSON.parse(JSON.stringify(st));
  st.events = [];
  if (st.phase === 'over') return st;
  if (a.type === 'place') {
    if (st.phase !== 'place' || !st.current || !canPlace(st, st.current, a.x, a.y, a.rot)) return st;
    const snap = JSON.stringify({ ...st, undo: null, events: [] });
    placeRaw(st, st.current, a.x, a.y, a.rot);
    st.last = { x: a.x, y: a.y };
    // constructor: si la ficha agranda una construcción donde está tu constructor, jugás otra vez
    if (!st.inBonus) {
      const t = st.board[key(a.x, a.y)];
      const mine = new Set(st.meeples.filter(m => m.pl === st.cur && kindOf(m) === 'builder').map(m => find(st, m.fid)));
      st.bonus = mine.size > 0 && DEFS[t.id].feats.some((_, i) => mine.has(find(st, t.base + i)));
    }
    st.current = null;
    st.phase = 'meeple';
    st.undo = snap;
    return st;
  }
  if (a.type === 'undo') {
    if (st.phase !== 'meeple' || !st.undo) return st;
    const s = JSON.parse(st.undo);
    s.events = [];
    return s;
  }
  // modo en vivo: se acabó el tiempo. Si no colocó la ficha, va sola a un lugar válido al azar; no pone seguidor y pasa el turno.
  if (a.type === 'timeout') {
    const name = st.players[st.cur].name;
    let s2 = st;
    if (s2.phase === 'place' && s2.current) {
      const L = legalSpots(s2, s2.current), sp = L[Math.floor(rand(s2) * L.length)];
      s2 = applyAction(s2, { type: 'place', x: sp.x, y: sp.y, rot: sp.rots[Math.floor(rand(s2) * sp.rots.length)] });
    }
    s2.log.push(`${name} se quedó sin tiempo${st.phase === 'place' ? ': la ficha se colocó sola' : ''}.`);
    if (s2.phase === 'meeple') s2 = applyAction(s2, { type: 'meeple', feat: null });
    s2.events.push({ at: null, pts: 0, players: [st.cur], label: 'Sin tiempo', timeout: true });
    return s2;
  }
  if (a.type === 'abbot') {
    const ab = myAbbot(st);
    if (!ab) return st;
    const pts = abbotValue(st), P = st.players[st.cur];
    const ft = st.feats[find(st, ab.fid)];
    P.score += pts;
    st.events.push({ at: { x: ab.x, y: ab.y, li: ab.li }, pts, players: [st.cur], label: `Abad retirado del ${ft.t === 'garden' ? 'jardín' : 'monasterio'}` });
    st.log.push(`${P.name} +${pts} · retira el abad`);
    giveBack(st, [ab]);
    endTurn(st);
    return st;
  }
  if (a.type === 'meeple') {
    if (st.phase !== 'meeple') return st;
    if (a.feat != null) {
      const kind = a.kind || (a.big ? 'big' : 'normal');
      const P = st.players[st.cur];
      // compatibilidad: si pidió un seguidor común y no le quedan, usa el grande
      const k = kind === 'normal' && P.meeples <= 0 && P.big > 0 ? 'big' : kind;
      if (!meepleOptions(st, k).includes(a.feat)) return st;
      const t = st.board[key(st.last.x, st.last.y)];
      const ft = DEFS[t.id].feats[a.feat];
      st.meeples.push({ id: st.nextId++, pl: st.cur, fid: t.base + a.feat, x: t.x, y: t.y, li: a.feat, kind: k, big: k === 'big', farmer: ft.t === 'field' && (k === 'normal' || k === 'big') });
      P[SUPPLY[k]]--;
    }
    endTurn(st);
    return st;
  }
  return st;
}
