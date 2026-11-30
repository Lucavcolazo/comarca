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

// ---------- Fichas de expansiones tomadas de JCloisterZone (github.com/farin/JCloisterZone-Client, edición C3) ----------
// Rey y Ladrón (5): premios a la ciudad y el camino más grandes
const EXP_KING = [
  def('K1', 1, [{"t": "monastery", "pos": [0.5, 0.6]}, {"t": "city", "s": [0, 1, 2]}, {"t": "field", "s": [3, 5, 6, 8, 9, 11, 4, 7, 10], "adj": [1]}], {"name": "Monasterio y ciudad"}), // KR/LC
  def('K2', 1, [{"t": "garden"}, {"t": "road", "s": [10]}, {"t": "city", "s": [0, 1, 2]}, {"t": "field", "s": [11], "adj": [2]}, {"t": "field", "s": [3, 5, 6, 8, 9, 4, 7], "adj": [2]}], {"name": "Ciudad y camino hasta la puerta, con jardín"}), // KR/RCG
  def('K3', 1, [{"t": "road", "s": [10]}, {"t": "road", "s": [7, 4]}, {"t": "city", "s": [0, 1, 2]}, {"t": "field", "s": [11], "adj": [2]}, {"t": "field", "s": [3, 8, 9], "adj": [2]}, {"t": "field", "s": [6, 5]}], {"name": "Ciudad, camino a la puerta y curva"}), // KR/CRrR
  def('K4', 1, [{"t": "road", "s": [7]}, {"t": "road", "s": [4]}, {"t": "city", "s": [0, 1, 2, 9, 10, 11]}, {"t": "field", "s": [8], "adj": [2]}, {"t": "field", "s": [6], "adj": [2]}, {"t": "field", "s": [5], "adj": [2]}, {"t": "field", "s": [3], "adj": [2]}], {"name": "Ciudad en esquina con dos caminos a las puertas"}), // KR/CcRR!
  def('K5', 1, [{"t": "city", "s": [9, 10, 11, 3, 4, 5]}, {"t": "city", "s": [0, 1, 2, 6, 7, 8]}, {"t": "field", "s": [], "adj": [0, 1]}, {"t": "field", "s": [], "adj": [0, 1]}], {"name": "Dos ciudades cruzadas con dos campos", "patches": [[0.78, 0.22, 0.12], [0.22, 0.78, 0.12]]}), // KR/CCcc
];
// La Princesa y el Dragón (30): volcanes, dragón, princesa, hada y portales mágicos
const EXP_DRAGON = [
  def('P1', 1, [{"t": "field", "s": [0, 2, 3, 5, 6, 8, 9, 11, 1, 4, 7, 10]}], {"volcano": true, "name": "Volcán"}), // DG/F.v
  def('P2', 1, [{"t": "road", "s": [1, 10]}, {"t": "road", "s": [7, 4]}, {"t": "field", "s": [0, 11]}, {"t": "field", "s": [6, 5]}, {"t": "field", "s": [2, 3, 8, 9]}], {"portal": true, "name": "Portal mágico y dos curvas"}), // DG/RrRr.g
  def('P3', 1, [{"t": "road", "s": [7]}, {"t": "field", "s": [0, 2, 3, 5, 6, 8, 9, 11, 1, 4, 10]}], {"volcano": true, "name": "Volcán y camino"}), // DG/R.v
  def('P4', 1, [{"t": "garden"}, {"t": "city", "s": [0, 1, 2]}, {"t": "field", "s": [3, 5, 6, 8, 9, 11, 4, 7, 10], "adj": [1]}], {"dragon": true, "name": "Dragón: ciudad en un lado con jardín"}), // DG/C.dG
  def('P5', 1, [{"t": "city", "s": [0, 1, 2]}, {"t": "field", "s": [3, 5, 6, 8, 9, 11, 4, 7, 10], "adj": [0]}], {"volcano": true, "name": "Volcán y ciudad"}), // DG/C.v
  def('P6', 1, [{"t": "monastery"}, {"t": "road", "s": [4]}, {"t": "road", "s": [7]}, {"t": "road", "s": [10]}, {"t": "field", "s": [11, 0, 2, 3, 1]}, {"t": "field", "s": [5, 6]}, {"t": "field", "s": [9, 8]}], {"dragon": true, "name": "Dragón: monasterio con tres caminos"}), // DG/LRRR.d
  def('P7', 1, [{"t": "road", "s": [4]}, {"t": "road", "s": [7]}, {"t": "road", "s": [10]}, {"t": "field", "s": [11, 0, 2, 3, 1]}, {"t": "field", "s": [5, 6]}, {"t": "field", "s": [8, 9]}], {"dragon": true, "name": "Dragón: cruce de tres"}), // DG/RRR.d
  def('P8', 1, [{"t": "road", "s": [4]}, {"t": "road", "s": [7]}, {"t": "road", "s": [10]}, {"t": "field", "s": [11, 0, 2, 3, 1]}, {"t": "field", "s": [5, 6]}, {"t": "field", "s": [8, 9]}], {"portal": true, "name": "Portal mágico: cruce de tres"}), // DG/RRR.g
  def('P9', 1, [{"t": "road", "s": [4]}, {"t": "road", "s": [7]}, {"t": "road", "s": [10]}, {"t": "city", "s": [0, 1, 2], "princess": 1}, {"t": "field", "s": [11, 3], "adj": [3]}, {"t": "field", "s": [9, 8]}, {"t": "field", "s": [5, 6]}], {"name": "Princesa: ciudad y cruce de tres"}), // DG/CRRR.p
  def('P10', 1, [{"t": "city", "s": [0, 1, 2], "princess": 1}, {"t": "city", "s": [3, 4, 5, 6, 7, 8], "shield": 1}, {"t": "field", "s": [9, 11, 10], "adj": [0]}, {"t": "field", "s": [], "adj": [0, 1]}], {"name": "Princesa: dos ciudades con campo interior", "patches": [[0.42, 0.6, 0.1]]}), // DG/CCc+.p
  def('P11', 1, [{"t": "city", "s": [0, 1, 2, 3, 4, 5, 9, 10, 11], "princess": 1}, {"t": "field", "s": [6, 8, 7], "adj": [0]}], {"name": "Princesa: ciudad en tres lados"}), // DG/Ccc.p
  def('P12', 1, [{"t": "city", "s": [0, 1, 2, 3, 4, 5, 9, 10, 11], "shield": 1}, {"t": "field", "s": [6, 8, 7], "adj": [0]}], {"portal": true, "name": "Portal mágico: ciudad en tres lados con escudo"}), // DG/Ccc+.g
  def('P13', 1, [{"t": "monastery", "pos": [0.5, 0.62]}, {"t": "city", "s": [0, 1, 2, 3, 4, 5, 9, 10, 11]}, {"t": "field", "s": [6, 8, 7], "adj": [1]}], {"dragon": true, "name": "Dragón: monasterio en ciudad de tres lados"}), // DG/LCcc.d
  def('P14', 2, [{"t": "road", "s": [10, 7]}, {"t": "field", "s": [11, 0, 2, 3, 5, 6, 1, 4]}, {"t": "field", "s": [8, 9]}], {"dragon": true, "name": "Dragón: camino en curva"}), // DG/Rr.d
  def('P15', 1, [{"t": "road", "s": [10, 7]}, {"t": "field", "s": [11, 0, 2, 3, 5, 6, 1, 4]}, {"t": "field", "s": [8, 9]}], {"volcano": true, "name": "Volcán y curva"}), // DG/Rr.v
  def('P16', 1, [{"t": "road", "s": [10, 4]}, {"t": "field", "s": [11, 0, 2, 3, 1]}, {"t": "field", "s": [9, 6, 8, 5, 7]}], {"dragon": true, "name": "Dragón: camino recto"}), // DG/RFr.d
  def('P17', 1, [{"t": "road", "s": [10, 4]}, {"t": "field", "s": [11, 0, 2, 3, 1]}, {"t": "field", "s": [9, 6, 8, 5, 7]}], {"volcano": true, "name": "Volcán y camino recto"}), // DG/RFr.v
  def('P18', 1, [{"t": "city", "s": [0, 1, 2, 9, 10, 11], "princess": 1}, {"t": "field", "s": [3, 5, 4], "adj": [0]}, {"t": "field", "s": [6, 8, 7], "adj": [0]}], {"name": "Princesa: ciudad en esquina con campos separados"}), // DG/Cc!.p
  def('P19', 1, [{"t": "city", "s": [0, 1, 2, 9, 10, 11]}, {"t": "field", "s": [6, 8, 3, 5, 4, 7], "adj": [0]}], {"dragon": true, "name": "Dragón: ciudad en esquina"}), // DG/Cc.d
  def('P20', 1, [{"t": "garden"}, {"t": "city", "s": [0, 1, 2, 9, 10, 11], "princess": 1}, {"t": "field", "s": [6, 8, 3, 5, 4, 7], "adj": [1]}], {"name": "Princesa: ciudad en esquina con jardín"}), // DG/Cc.pG
  def('P21', 1, [{"t": "city", "s": [3, 4, 5]}, {"t": "city", "s": [0, 1, 2]}, {"t": "field", "s": [9, 11, 6, 8, 7, 10], "adj": [0, 1]}], {"volcano": true, "name": "Volcán y dos ciudades"}), // DG/CC.v
  def('P22', 1, [{"t": "city", "s": [9, 10, 11, 3, 4, 5], "shield": 1}, {"t": "field", "s": [0, 2, 1], "adj": [0]}, {"t": "field", "s": [6, 8, 7], "adj": [0]}], {"dragon": true, "name": "Dragón: ciudad que cruza con escudo"}), // DG/CFc+.d
  def('P23', 1, [{"t": "road", "s": [4, 7]}, {"t": "city", "s": [0, 1, 2, 9, 10, 11], "princess": 1}, {"t": "field", "s": [3, 8], "adj": [1]}, {"t": "field", "s": [5, 6]}], {"name": "Princesa: ciudad en esquina y curva"}), // DG/CcRr.p
  def('P24', 1, [{"t": "road", "s": [4, 7]}, {"t": "city", "s": [0, 1, 2, 9, 10, 11]}, {"t": "field", "s": [3, 8], "adj": [1]}, {"t": "field", "s": [5, 6]}], {"portal": true, "name": "Portal mágico: ciudad en esquina y curva"}), // DG/CcRr.g
  def('P25', 1, [{"t": "city", "s": [3, 4, 5, 9, 10, 11]}, {"t": "road", "s": [1, 7], "tunnel": 1}, {"t": "field", "s": [0, 2], "adj": [0]}, {"t": "field", "s": [6, 8], "adj": [0]}], {"dragon": true, "name": "Dragón: ciudad que cruza y túnel"}), // DG/CRcr.d
  def('P26', 1, [{"t": "road", "s": [7, 10]}, {"t": "city", "s": [0, 1, 2]}, {"t": "field", "s": [11, 3, 5, 6, 4], "adj": [1]}, {"t": "field", "s": [9, 8]}], {"dragon": true, "name": "Dragón: ciudad y curva"}), // DG/RrC.d
  def('P27', 1, [{"t": "road", "s": [7, 10]}, {"t": "city", "s": [0, 1, 2]}, {"t": "field", "s": [11, 3, 5, 6, 4], "adj": [1]}, {"t": "field", "s": [9, 8]}], {"portal": true, "name": "Portal mágico: ciudad y curva"}), // DG/RrC.g
  def('P28', 1, [{"t": "road", "s": [4, 7]}, {"t": "city", "s": [0, 1, 2]}, {"t": "field", "s": [3, 9, 11, 8, 10], "adj": [1]}, {"t": "field", "s": [5, 6]}], {"dragon": true, "name": "Dragón: ciudad y curva a la derecha"}), // DG/CRr.d
  def('P29', 1, [{"t": "road", "s": [4, 7]}, {"t": "city", "s": [0, 1, 2]}, {"t": "field", "s": [3, 9, 11, 8, 10], "adj": [1]}, {"t": "field", "s": [5, 6]}], {"portal": true, "name": "Portal mágico: ciudad y curva a la derecha"}), // DG/CRr.g
];
// Abadía y Alcalde (12 + una abadía por jugador): alcalde, carreta y granero
const EXP_ABBEY = [
  def('M1', 1, [{"t": "city", "s": [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], "shield": 2}], {"name": "Ciudad completa con dos escudos"}), // AM/C++
  def('M2', 1, [{"t": "city", "s": [0, 1, 2, 6, 7, 8], "shield": 1}, {"t": "city", "s": [9, 10, 11, 3, 4, 5]}, {"t": "field", "s": [], "adj": [0, 1]}, {"t": "field", "s": [], "adj": [0, 1]}], {"name": "Dos ciudades cruzadas con escudo", "patches": [[0.78, 0.22, 0.12], [0.22, 0.78, 0.12]]}), // AM/CCcc+
  def('M3', 1, [{"t": "city", "s": [0, 1, 2], "shield": 1}, {"t": "city", "s": [9, 10, 11, 3, 4, 5]}, {"t": "field", "s": [], "adj": [0, 1]}, {"t": "field", "s": [6, 8, 7], "adj": [0, 1]}], {"name": "Ciudad con escudo y ciudad que cruza", "patches": [[0.5, 0.31, 0.08]]}), // AM/CCc+
  def('M4', 1, [{"t": "city", "s": [0, 1, 2]}, {"t": "city", "s": [9, 10, 11]}, {"t": "road", "s": [4]}, {"t": "road", "s": [7]}, {"t": "field", "s": [3], "adj": [0]}, {"t": "field", "s": [8], "adj": [1]}, {"t": "field", "s": [5, 6], "adj": [0, 1]}], {"name": "Dos ciudades y dos caminos a las puertas"}), // AM/CCRR
  def('M5', 1, [{"t": "monastery"}, {"t": "road", "s": [1]}, {"t": "road", "s": [10]}, {"t": "road", "s": [7]}, {"t": "road", "s": [4]}, {"t": "field", "s": [11, 0]}, {"t": "field", "s": [2, 3]}, {"t": "field", "s": [5, 6]}, {"t": "field", "s": [8, 9]}], {"name": "Monasterio con cuatro caminos"}), // AM/LRRRR
  def('M6', 1, [{"t": "city", "s": [0, 1, 2]}, {"t": "road", "s": [10]}, {"t": "field", "s": [11], "adj": [0]}, {"t": "field", "s": [3, 5, 6, 8, 9, 4, 7], "adj": [0]}], {"name": "Ciudad y camino hasta la puerta"}), // AM/RC
  def('M7', 1, [{"t": "city", "s": [0, 1, 2]}, {"t": "road", "s": [7, 4]}, {"t": "field", "s": [9, 11, 8, 10], "adj": [0]}, {"t": "field", "s": [3], "adj": [0]}, {"t": "field", "s": [5, 6]}], {"name": "Ciudad y curva"}), // AM/CRr
  def('M8', 1, [{"t": "city", "s": [0, 1, 2]}, {"t": "road", "s": [10, 7]}, {"t": "field", "s": [3, 5, 6, 4], "adj": [0]}, {"t": "field", "s": [11], "adj": [0]}, {"t": "field", "s": [8, 9]}], {"name": "Ciudad y curva a la izquierda"}), // AM/RrC
  def('M9', 1, [{"t": "city", "s": [9, 10, 11], "shield": 1}, {"t": "field", "s": [0, 2, 1], "adj": [0]}, {"t": "field", "s": [3, 5, 4], "adj": [0]}, {"t": "field", "s": [6, 8, 7], "adj": [0]}], {"name": "Ciudad con escudo y tres campos"}), // AM/C!+
  def('M10', 1, [{"t": "garden"}, {"t": "road", "s": [7]}, {"t": "field", "s": [0, 2, 3, 5, 6, 8, 9, 11, 1, 4, 10]}], {"name": "Camino sin salida con jardín"}), // AM/RG
  def('M11', 1, [{"t": "road", "s": [1, 10, 4], "well": 1}, {"t": "field", "s": [11, 0]}, {"t": "field", "s": [2, 3]}, {"t": "field", "s": [5, 6, 8, 9, 7]}], {"name": "Aldea con pozo: tres caminos que siguen"}), // AM/Rrr
  def('M12', 1, [{"t": "city", "s": [9, 10, 11, 3, 4, 5], "shield": 1}, {"t": "road", "s": [1, 7], "tunnel": 1}, {"t": "field", "s": [6, 8], "adj": [0]}, {"t": "field", "s": [0], "adj": [0]}, {"t": "field", "s": [2], "adj": [0]}], {"name": "Ciudad que cruza con escudo y túnel"}), // AM/CRcr+
];
// La abadía: se pone en un hueco rodeado por 4 fichas y cierra todo lo que toca
export const ABBEY = def('AB', 0, [{ t: 'monastery' }, { t: 'wall', s: ALL }], { name: 'Abadía', abbeyTile: true });

export const EXPANSIONS = { inns: EXP_INNS, traders: EXP_TRADERS, king: EXP_KING, dragon: EXP_DRAGON, abbey: EXP_ABBEY };
export const GOODS = ['vino', 'trigo', 'tela'];

export const DEFS = {};
for (const d of [...BASE, ...RIVER, ...EXP_INNS, ...EXP_TRADERS, ...EXP_KING, ...EXP_DRAGON, ...EXP_ABBEY, ABBEY]) DEFS[d.id] = d;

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
  A.inn = A.inn || B.inn; A.cathedral = A.cathedral || B.cathedral; A.barn = A.barn ?? B.barn;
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

// huecos rodeados por las 4 fichas (para la abadía)
export function abbeySpots(st) {
  if (st.river || st.phase !== 'place' || !(st.players[st.cur].abbeyTile > 0)) return [];
  const out = [], seen = new Set();
  for (const k in st.board) {
    const t = st.board[k];
    for (const [dx, dy] of DIRS) {
      const x = t.x + dx, y = t.y + dy, kk = key(x, y);
      if (st.board[kk] || seen.has(kk)) continue;
      seen.add(kk);
      if (DIRS.every(([ex, ey]) => st.board[key(x + ex, y + ey)])) out.push({ x, y });
    }
  }
  return out;
}
function placeRaw(st, id, x, y, rot) {
  const d = DEFS[id], k = key(x, y), base = st.feats.length;
  d.feats.forEach((ft, i) => st.feats.push({
    p: base + i, t: ft.t, tiles: [k],
    open: (ft.t === 'city' || ft.t === 'road' || ft.t === 'river') ? ft.sides.length : 0,
    shields: ft.shield || 0, adj: (ft.adj || []).map(j => base + j), done: false,
    inn: !!ft.inn, cathedral: !!ft.cathedral, goods: ft.good ? { [ft.good]: 1 } : {},
  }));
  st.board[k] = { id, rot, base, x, y };
  for (let s = 0; s < 4; s++) {
    const nb = st.board[key(x + DIRS[s][0], y + DIRS[s][1])];
    if (!nb) continue;
    if (d.abbeyTile || DEFS[nb.id].abbeyTile) {
      const other = d.abbeyTile ? nb : null;
      if (other) { const fi = find(st, other.base + featAt(other.id, other.rot, ((s + 2) % 4) * 3 + 1)), g = st.feats[fi]; if (g.t === 'city' || g.t === 'road') g.open -= 1; }
      continue;
    }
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
// Figuras: seguidor, seguidor grande (cuenta 2), abad (monasterios y jardines), alcalde (ciudades; cuenta 1 por escudo),
// carreta (camino, ciudad o monasterio; al puntuar puede mudarse), constructor (turno doble), cerdo (granjero cobra 4)
// y granero (en un campo: cobra a los granjeros ahí y al final da 4 por ciudad). Constructor, cerdo y granero no cuentan para la mayoría.
export const KINDS = ['normal', 'big', 'abbot', 'mayor', 'wagon', 'builder', 'pig', 'barn'];
const STRENGTH = { normal: 1, big: 2, abbot: 1, mayor: 1, wagon: 1, builder: 0, pig: 0, barn: 0 };
const SUPPLY = { normal: 'meeples', big: 'big', abbot: 'abbot', mayor: 'mayor', wagon: 'wagon', builder: 'builder', pig: 'pig', barn: 'barn' };
export const supplyOf = (P, k) => P[SUPPLY[k]] || 0;
export const kindOf = m => m.kind || (m.big ? 'big' : 'normal');
const isFollower = m => STRENGTH[kindOf(m)] > 0;
const strength = (st, m) => kindOf(m) === 'mayor' ? st.feats[find(st, m.fid)].shields : STRENGTH[kindOf(m)];
const has = (st, e) => !!(st.opts.exp && st.opts.exp.includes(e));
/** De quién es la jugada ahora (el dragón y la carreta pueden pedirle algo a otro jugador). */
export function actor(st) {
  if (st.phase === 'dragon' && st.dmove) return st.dmove.mover;
  if (st.phase === 'wagon' && st.wagons && st.wagons.length) return st.wagons[0].pl;
  return st.cur;
}

function openFeature(st, root) { const g = st.feats[root]; return !g.done && (g.t === 'field' || ((g.t === 'city' || g.t === 'road') ? g.open > 0 : true)); }
function kindsFor(st, ft, here, me, P) {
  let kinds;
  if (here.length) {
    // ya ocupado: constructor (camino/ciudad), cerdo o granero (campo), si corresponde
    const mine = here.some(m => m.pl === me && ['normal', 'big', 'mayor', 'wagon'].includes(kindOf(m)));
    kinds = [];
    if ((ft.t === 'city' || ft.t === 'road') && mine && !here.some(m => m.pl === me && kindOf(m) === 'builder')) kinds.push('builder');
    if (ft.t === 'field' && mine && !here.some(m => m.pl === me && kindOf(m) === 'pig')) kinds.push('pig');
    if (ft.t === 'field' && !here.some(m => kindOf(m) === 'barn')) kinds.push('barn');
  } else if (ft.t === 'city') kinds = ['normal', 'big', 'mayor', 'wagon'];
  else if (ft.t === 'road') kinds = ['normal', 'big', 'wagon'];
  else if (ft.t === 'field') kinds = st.opts.farmers ? ['normal', 'big', 'barn'] : ['barn'];
  else if (ft.t === 'monastery') kinds = ['normal', 'big', 'abbot', 'wagon'];
  else if (ft.t === 'garden') kinds = ['abbot'];
  else kinds = [];
  return kinds.filter(k => supplyOf(P, k) > 0);
}
/** Lugares donde el jugador actual puede poner cada figura: en la ficha recién puesta (o en todo el tablero con un portal mágico). */
export function meepleSpots(st) {
  if (st.phase !== 'meeple' || !st.last) return [];
  const P = st.players[st.cur], me = st.cur;
  const t = st.board[key(st.last.x, st.last.y)], d = DEFS[t.id];
  const out = [];
  const scan = (tt, portal) => DEFS[tt.id].feats.forEach((ft, i) => {
    if (ft.t === 'river' || ft.t === 'wall') return;
    if (st.dragon && st.dragon.x === tt.x && st.dragon.y === tt.y) return; // nadie se para donde está el dragón
    const root = find(st, tt.base + i);
    if (portal && !openFeature(st, root)) return;
    const here = st.meeples.filter(m => find(st, m.fid) === root);
    if (portal && here.length) return;
    if (ft.t === 'field' && st.feats[root].barn != null && !here.length) { if (supplyOf(P, 'barn') <= 0) return; }
    let kinds = kindsFor(st, ft, here, me, P);
    if (ft.t === 'field' && st.feats[root].barn != null) kinds = kinds.filter(k => k !== 'normal' && k !== 'big' && k !== 'barn');
    if (portal) kinds = kinds.filter(k => ['normal', 'big', 'abbot', 'mayor', 'wagon'].includes(k));
    if (kinds.length) out.push({ x: tt.x, y: tt.y, li: i, kinds, portal: !!portal && (tt.x !== t.x || tt.y !== t.y) });
  });
  if (!d.volcano) scan(t, false);
  if (d.portal) for (const k in st.board) { const tt = st.board[k]; if (tt !== t) scan(tt, true); }
  return out;
}
/** Lugares donde puede ir una figura del tipo `kind`. */
export function meepleOptions(st, kind = 'normal') { return meepleSpots(st).filter(s => s.kinds.includes(kind)); }
export const myAbbot = st => st.phase === 'meeple' && st.meeples.find(m => m.pl === st.cur && kindOf(m) === 'abbot');
export function abbotValue(st) {
  const a = myAbbot(st); if (!a) return 0;
  const g = st.feats[find(st, a.fid)], tt = st.board[g.tiles[0]];
  return countAround(st, tt.x, tt.y);
}
/** Princesa: caballeros que se pueden echar de la ciudad de la ficha recién puesta. */
export function princessTargets(st) {
  if (st.phase !== 'meeple' || !st.last) return [];
  const t = st.board[key(st.last.x, st.last.y)];
  const roots = new Set(DEFS[t.id].feats.map((ft, i) => (ft.princess ? find(st, t.base + i) : -1)).filter(r => r >= 0));
  return st.meeples.filter(m => roots.has(find(st, m.fid)) && isFollower(m));
}
/** Hada: tus figuras en el tablero junto a las que la podés mover. */
export function fairyTargets(st) {
  if (st.phase !== 'meeple' || !has(st, 'dragon')) return [];
  return st.meeples.filter(m => m.pl === st.cur && (!st.fairy || st.fairy.id !== m.id));
}
/** Dragón: casillas a las que puede ir en este paso. */
export function dragonMoves(st) {
  if (st.phase !== 'dragon' || !st.dragon || !st.dmove) return [];
  return DIRS.map(([dx, dy]) => ({ x: st.dragon.x + dx, y: st.dragon.y + dy })).filter(p => st.board[key(p.x, p.y)] && !st.dmove.visited.includes(key(p.x, p.y)) && !(st.fairy && st.fairy.x === p.x && st.fairy.y === p.y));
}
/** Carreta: adónde se puede mudar la carreta que está esperando. */
export function wagonTargets(st) {
  if (st.phase !== 'wagon' || !st.wagons?.length) return [];
  const w = st.wagons[0], out = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const tt = st.board[key(w.x + dx, w.y + dy)]; if (!tt) continue;
    DEFS[tt.id].feats.forEach((ft, i) => {
      if (!['road', 'city', 'monastery'].includes(ft.t)) return;
      const root = find(st, tt.base + i);
      if (!openFeature(st, root) || st.meeples.some(m => find(st, m.fid) === root)) return;
      if (!out.some(o => find(st, st.board[key(o.x, o.y)].base + o.li) === root)) out.push({ x: tt.x, y: tt.y, li: i });
    });
  }
  return out;
}

const LABEL = { city: 'Ciudad', road: 'Camino', monastery: 'Monasterio', garden: 'Jardín', field: 'Campo' };

function giveBack(st, ms, why) {
  for (const m of ms) {
    const P = st.players[m.pl], k = SUPPLY[kindOf(m)]; P[k] = (P[k] || 0) + 1;
    if (st.fairy && st.fairy.id === m.id) st.fairy.id = null;
    if (why === 'scored' && kindOf(m) === 'wagon') (st.wagons ||= []).push({ pl: m.pl, x: m.x, y: m.y });
  }
  st.meeples = st.meeples.filter(m => !ms.includes(m));
}

// Desglose del puntaje: cada punto se anota en una categoría (para la pantalla final)
export const CATS = ['Ciudades', 'Caminos', 'Monasterios', 'Jardines', 'Campos', 'Mercancías', 'Rey y Ladrón', 'Hada'];
const CAT_OF = { city: 'Ciudades', road: 'Caminos', monastery: 'Monasterios', garden: 'Jardines', field: 'Campos' };
export function addPts(st, pl, pts, cat) {
  const P = st.players[pl];
  P.score += pts;
  P.byCat ||= {};
  P.byCat[cat] = (P.byCat[cat] || 0) + pts;
}

function award(st, root, pts, label, final, pigBonus = 0) {
  const ms = st.meeples.filter(m => find(st, m.fid) === root);
  if (!ms.length) return;
  const cnt = {};
  ms.forEach(m => { const s = strength(st, m); if (s) cnt[m.pl] = (cnt[m.pl] || 0) + s; });
  const vals = Object.values(cnt);
  if (pts > 0 && vals.length) {
    const mx = Math.max(...vals);
    const winners = Object.keys(cnt).filter(p => cnt[p] === mx).map(Number);
    const lead = ms.find(isFollower) || ms[0];
    for (const p of winners) {
      const extra = pigBonus && ms.some(m => m.pl === p && kindOf(m) === 'pig') ? pigBonus : 0;
      addPts(st, p, pts + extra, CAT_OF[st.feats[root].t] || 'Campos');
      st.events.push({ at: { x: lead.x, y: lead.y, li: lead.li }, pts: pts + extra, players: [p], label: label + (extra ? ' con cerdo' : '') });
      st.log.push(`${st.players[p].name} +${pts + extra} · ${label}${extra ? ' con cerdo' : ''}`);
    }
  }
  // hada: el dueño del seguidor que la tiene al lado suma 3
  const fm = st.fairy && ms.find(m => m.id === st.fairy.id);
  if (fm && (pts > 0 || final)) {
    addPts(st, fm.pl, 3, 'Hada');
    st.events.push({ at: { x: fm.x, y: fm.y, li: fm.li }, pts: 3, players: [fm.pl], label: 'Hada' });
    st.log.push(`${st.players[fm.pl].name} +3 · Hada`);
  }
  if (!final) giveBack(st, ms.filter(m => kindOf(m) !== 'barn'), 'scored');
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
function citiesOfField(st, g) { return new Set(g.adj.map(c => find(st, c)).filter(c => st.feats[c].open === 0)); }

// Rey y Ladrón: quien cierra la ciudad (o el camino) más grande hasta ahora se queda con el premio
function crown(st, g) {
  if (!has(st, 'king')) return;
  const k = g.t === 'city' ? 'king' : 'robber', cur = st[k];
  if (g.tiles.length > cur.size) {
    const changed = cur.pl !== st.cur;
    st[k] = { pl: st.cur, size: g.tiles.length };
    if (changed) {
      st.log.push(`${st.players[st.cur].name} se queda con ${k === 'king' ? 'el Rey (ciudad más grande)' : 'el Ladrón (camino más largo)'}`);
      st.events.push({ at: null, pts: 0, players: [st.cur], label: k === 'king' ? 'Rey' : 'Ladrón', crown: k });
    }
  }
}

function scoreTurn(st) {
  const { x, y } = st.last;
  const t = st.board[key(x, y)];
  const d = DEFS[t.id];
  const roots = new Set();
  const near = [];
  for (let s = 0; s < 4; s++) { const nb = st.board[key(x + DIRS[s][0], y + DIRS[s][1])]; if (nb) near.push(nb); }
  for (const tt of [t, ...(d.abbeyTile ? near : [])]) DEFS[tt.id].feats.forEach((ft, i) => { if (ft.t === 'city' || ft.t === 'road') roots.add(find(st, tt.base + i)); });
  for (const r of roots) {
    const g = st.feats[r];
    if (g.open === 0 && !g.done) {
      g.done = true;
      const pts = g.t === 'city' ? cityValue(g, true) : (g.inn ? 2 : 1) * g.tiles.length;
      award(st, r, pts, LABEL[g.t] + (g.t === 'city' ? ' completa' : ' completo') + (g.cathedral ? ' con catedral' : g.inn ? ' con posada' : ''), false);
      crown(st, g);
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
      const cities = citiesOfField(st, g);
      pts = (g.barn != null ? 1 : 3) * cities.size; pig = cities.size; label = `Campo (${cities.size} ciudad${cities.size === 1 ? '' : 'es'})`;
      // granero: su dueño cobra 4 por ciudad
      for (const b of st.meeples.filter(q => kindOf(q) === 'barn' && find(st, q.fid) === r)) {
        const bp = 4 * cities.size;
        if (bp) { addPts(st, b.pl, bp, 'Campos'); st.events.push({ at: { x: b.x, y: b.y, li: b.li }, pts: bp, players: [b.pl], label: 'Granero' }); st.log.push(`${st.players[b.pl].name} +${bp} · Granero`); }
      }
    }
    award(st, r, pts, label, true, pig);
  }
  if (has(st, 'traders')) for (const k of GOODS) {
    const mx = Math.max(...st.players.map(p => p.goods[k] || 0));
    if (mx <= 0) continue;
    st.players.forEach((p, i) => {
      if ((p.goods[k] || 0) === mx) {
        addPts(st, i, 10, 'Mercancías');
        st.log.push(`${p.name} +10 · más ${k}`);
        st.events.push({ at: null, pts: 10, players: [i], label: `Más ${k}` });
      }
    });
  }
  if (has(st, 'king')) {
    const done = t => new Set(st.feats.map((g, i) => (g.p === i && g.t === t && g.open === 0 ? i : -1)).filter(i => i >= 0)).size;
    for (const [k, t, name] of [['king', 'city', 'Rey'], ['robber', 'road', 'Ladrón']]) {
      const h = st[k]; if (h.pl < 0) continue;
      const n = done(t);
      addPts(st, h.pl, n, 'Rey y Ladrón');
      st.log.push(`${st.players[h.pl].name} +${n} · ${name} (${n} ${t === 'city' ? 'ciudades' : 'caminos'} terminados)`);
      st.events.push({ at: null, pts: n, players: [h.pl], label: name });
    }
  }
}

// ---------- API ----------
export function newGame({ players, river = true, farmers = true, abbot = true, big = true, exp = [], size = 'full', timer = 0, seed = (Date.now() & 0x7fffffff) }) {
  const traders = exp.includes('traders'), abbey = exp.includes('abbey');
  const st = {
    v: 2, rng: seed | 0,
    players: players.map(p => ({
      name: p.name, color: p.color, score: 0, meeples: 7, big: big ? 1 : 0, abbot: abbot ? 1 : 0,
      builder: traders ? 1 : 0, pig: traders ? 1 : 0, mayor: abbey ? 1 : 0, wagon: abbey ? 1 : 0, barn: abbey ? 1 : 0, abbeyTile: abbey ? 1 : 0, goods: {},
    })),
    cur: 0, board: {}, feats: [], meeples: [], nextId: 1,
    deck: [], riverDeck: [], current: null, phase: 'place', last: null, river: null,
    opts: { river, farmers, abbot, big, exp, size, timer }, log: [], events: [], turn: 1, undo: null, bonus: false, inBonus: false,
    king: { pl: -1, size: 0 }, robber: { pl: -1, size: 0 }, dragon: null, dmove: null, fairy: null, wagons: [],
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

// fin del turno: puntúa; si alguna carreta quiere mudarse se espera; si no, pasa al siguiente
function endTurn(st) {
  st.undo = null;
  st.wagons = [];
  scoreTurn(st);
  st.wagons = (st.wagons || []).filter(w => { st.phase = 'wagon'; const ok = wagonTargets({ ...st, wagons: [w] }).length > 0; return ok; });
  if (st.wagons.length) { st.phase = 'wagon'; return; }
  finishTurn(st);
}
function finishTurn(st) {
  st.wagons = [];
  if (st.bonus && !st.inBonus) { st.inBonus = true; st.log.push(`${st.players[st.cur].name} juega otra ficha gracias a su constructor.`); }
  else { st.inBonus = false; st.cur = (st.cur + 1) % st.players.length; }
  st.bonus = false;
  st.turn++;
  st.phase = 'place';
  // hada: si arrancás el turno con tu seguidor al lado del hada, +1
  const fm = st.fairy && st.meeples.find(m => m.id === st.fairy.id);
  if (fm && fm.pl === st.cur) { addPts(st, st.cur, 1, 'Hada'); st.events.push({ at: { x: fm.x, y: fm.y, li: fm.li }, pts: 1, players: [st.cur], label: 'Hada' }); }
  drawNext(st);
}
// el dragón se come todo lo que hay en la casilla
function dragonEat(st) {
  const k = key(st.dragon.x, st.dragon.y);
  const eaten = st.meeples.filter(m => key(m.x, m.y) === k && !(st.fairy && st.fairy.id === m.id));
  if (eaten.length) {
    giveBack(st, eaten);
    st.log.push(`El dragón se comió ${eaten.length === 1 ? 'una figura' : `${eaten.length} figuras`} de ${[...new Set(eaten.map(m => st.players[m.pl].name))].join(' y ')}.`);
    st.events.push({ at: { x: st.dragon.x, y: st.dragon.y, li: -1 }, pts: 0, players: [...new Set(eaten.map(m => m.pl))], label: 'El dragón ataca', dragon: true });
  }
  sweepHelpers(st);
}
function dragonStep(st, x, y) {
  st.dragon = { x, y };
  st.dmove.visited.push(key(x, y));
  dragonEat(st);
  st.dmove.left--;
  st.dmove.mover = (st.dmove.mover + 1) % st.players.length;
  if (st.dmove.left <= 0 || !dragonMoves(st).length) { st.dmove = null; st.phase = 'meeple'; }
}

// Acciones: place · meeple {feat, x, y, kind} · abbot (retirar) · abbeyTile {x,y} · princess {id} · fairy {id}
//           dragon {x,y} · wagon {x,y,li} o {skip:true} · timeout · undo
export function applyAction(st, a) {
  st = JSON.parse(JSON.stringify(st));
  st.events = [];
  if (st.phase === 'over') return st;
  if (a.type === 'place' || a.type === 'abbeyTile') {
    if (st.phase !== 'place') return st;
    const snap = JSON.stringify({ ...st, undo: null, events: [] });
    if (a.type === 'abbeyTile') {
      if (!abbeySpots(st).some(p => p.x === a.x && p.y === a.y)) return st;
      // la ficha que había robado vuelve al mazo
      if (st.current) st.deck.splice(Math.floor(rand(st) * (st.deck.length + 1)), 0, st.current);
      placeRaw(st, 'AB', a.x, a.y, 0);
      st.players[st.cur].abbeyTile--;
      st.log.push(`${st.players[st.cur].name} pone su abadía.`);
    } else {
      if (!st.current || !canPlace(st, st.current, a.x, a.y, a.rot)) return st;
      placeRaw(st, st.current, a.x, a.y, a.rot);
    }
    st.last = { x: a.x, y: a.y };
    const t = st.board[key(a.x, a.y)], d = DEFS[t.id];
    // constructor: si la ficha agranda una construcción donde está tu constructor, jugás otra vez
    if (!st.inBonus) {
      const mine = new Set(st.meeples.filter(m => m.pl === st.cur && kindOf(m) === 'builder').map(m => find(st, m.fid)));
      st.bonus = mine.size > 0 && d.feats.some((_, i) => mine.has(find(st, t.base + i)));
    }
    st.current = null;
    st.phase = 'meeple';
    st.undo = snap;
    if (has(st, 'dragon')) {
      if (d.volcano) { st.dragon = { x: a.x, y: a.y }; st.log.push('¡Apareció el dragón en el volcán!'); st.events.push({ at: { x: a.x, y: a.y, li: -1 }, pts: 0, players: [st.cur], label: 'Volcán', dragon: true }); }
      else if (d.dragon && st.dragon) {
        st.undo = null;
        st.dmove = { left: 6, mover: st.cur, visited: [key(st.dragon.x, st.dragon.y)] };
        st.phase = 'dragon';
        if (!dragonMoves(st).length) { st.dmove = null; st.phase = 'meeple'; }
      }
    }
    return st;
  }
  if (a.type === 'undo') {
    if (st.phase !== 'meeple' || !st.undo) return st;
    const s = JSON.parse(st.undo);
    s.events = [];
    return s;
  }
  if (a.type === 'dragon') {
    if (!dragonMoves(st).some(p => p.x === a.x && p.y === a.y)) return st;
    dragonStep(st, a.x, a.y);
    return st;
  }
  if (a.type === 'wagon') {
    if (st.phase !== 'wagon' || !st.wagons.length) return st;
    const w = st.wagons[0];
    if (!a.skip) {
      const tg = wagonTargets(st).find(o => o.x === a.x && o.y === a.y && o.li === a.li);
      if (!tg) return st;
      const tt = st.board[key(a.x, a.y)], P = st.players[w.pl];
      if (P.wagon > 0) { st.meeples.push({ id: st.nextId++, pl: w.pl, fid: tt.base + a.li, x: a.x, y: a.y, li: a.li, kind: 'wagon', big: false, farmer: false }); P.wagon--; st.log.push(`${P.name} muda su carreta.`); }
    }
    st.wagons.shift();
    while (st.wagons.length && !wagonTargets(st).length) st.wagons.shift();
    if (!st.wagons.length) finishTurn(st);
    return st;
  }
  // modo en vivo: se acabó el tiempo. Lo pendiente se resuelve al azar, la ficha va sola y no se pone seguidor.
  if (a.type === 'timeout') {
    const name = st.players[st.cur].name, wasPlace = st.phase === 'place';
    let s2 = st, guard = 0;
    while (s2.phase !== 'over' && guard++ < 40) {
      if (s2.phase === 'dragon') { const mv = dragonMoves(s2), p = mv[Math.floor(rand(s2) * mv.length)]; s2 = applyAction(s2, { type: 'dragon', x: p.x, y: p.y }); continue; }
      if (s2.phase === 'wagon') { s2 = applyAction(s2, { type: 'wagon', skip: true }); break; }
      if (s2.phase === 'place' && s2.current && s2.turn === st.turn) {
        const L = legalSpots(s2, s2.current), sp = L[Math.floor(rand(s2) * L.length)];
        s2 = applyAction(s2, { type: 'place', x: sp.x, y: sp.y, rot: sp.rots[Math.floor(rand(s2) * sp.rots.length)] });
        continue;
      }
      if (s2.phase === 'meeple') { s2.log.push(`${name} se quedó sin tiempo${wasPlace ? ': la ficha se colocó sola' : ''}.`); s2 = applyAction(s2, { type: 'meeple', feat: null }); continue; }
      break;
    }
    s2.events.push({ at: null, pts: 0, players: [st.cur], label: 'Sin tiempo', timeout: true });
    return s2;
  }
  if (st.phase !== 'meeple') return st;
  if (a.type === 'abbot') {
    const ab = myAbbot(st);
    if (!ab) return st;
    const pts = abbotValue(st), P = st.players[st.cur];
    const ft = st.feats[find(st, ab.fid)];
    addPts(st, st.cur, pts, ft.t === 'garden' ? 'Jardines' : 'Monasterios');
    st.events.push({ at: { x: ab.x, y: ab.y, li: ab.li }, pts, players: [st.cur], label: `Abad retirado del ${ft.t === 'garden' ? 'jardín' : 'monasterio'}` });
    st.log.push(`${P.name} +${pts} · retira el abad`);
    giveBack(st, [ab]);
    endTurn(st);
    return st;
  }
  if (a.type === 'princess') {
    const m = princessTargets(st).find(q => q.id === a.id);
    if (!m) return st;
    giveBack(st, [m]); sweepHelpers(st);
    st.log.push(`La princesa echa de la ciudad a un caballero de ${st.players[m.pl].name}.`);
    st.events.push({ at: { x: m.x, y: m.y, li: m.li }, pts: 0, players: [m.pl], label: 'La princesa lo echa' });
    endTurn(st);
    return st;
  }
  if (a.type === 'fairy') {
    const m = fairyTargets(st).find(q => q.id === a.id);
    if (!m) return st;
    st.fairy = { id: m.id, x: m.x, y: m.y };
    st.log.push(`${st.players[st.cur].name} mueve el hada.`);
    endTurn(st);
    return st;
  }
  if (a.type === 'meeple') {
    if (a.feat != null) {
      const kind = a.kind || (a.big ? 'big' : 'normal');
      const P = st.players[st.cur];
      const k = kind === 'normal' && P.meeples <= 0 && P.big > 0 ? 'big' : kind;
      const x = a.x ?? st.last.x, y = a.y ?? st.last.y;
      const sp = meepleOptions(st, k).find(o => o.x === x && o.y === y && o.li === a.feat);
      if (!sp) return st;
      const t = st.board[key(x, y)];
      const ft = DEFS[t.id].feats[a.feat];
      const m = { id: st.nextId++, pl: st.cur, fid: t.base + a.feat, x, y, li: a.feat, kind: k, big: k === 'big', farmer: ft.t === 'field' && (k === 'normal' || k === 'big') };
      st.meeples.push(m);
      P[SUPPLY[k]]--;
      // granero: los granjeros de ese campo cobran ya (3 por ciudad) y vuelven
      if (k === 'barn') {
        const r = find(st, m.fid), g = st.feats[r];
        const n = citiesOfField(st, g).size;
        if (st.meeples.some(q => find(st, q.fid) === r && q.farmer)) {
          const tmp = st.meeples.filter(q => q !== m);
          const keep = st.meeples; st.meeples = tmp;
          award(st, r, 3 * n, `Campo cobrado por el granero (${n} ciudad${n === 1 ? '' : 'es'})`, false, n);
          st.meeples = [...st.meeples, m];
          void keep;
        }
        st.feats[r].barn = st.cur;
      }
    }
    endTurn(st);
    return st;
  }
  return st;
}
