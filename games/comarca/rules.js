// rules.js — lógica pura del juego (sin DOM). Pensada para poder correr también en un servidor
// cuando agreguemos multijugador online: todo el estado es JSON y avanza solo con applyAction().

import { createRng, defaultRng, draw, randomSeed } from '../../core/rng.js';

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

// ---------- Mini-expansiones de la Big Box (edición C3), transcriptas de las imágenes de WikiCarpedia ----------
// Máquinas Voladoras (8): `flier` es hacia dónde apunta el aparato (0=N, 1=NE, 2=E … 7=NO) con la ficha sin girar.
const EXP_FLIER = [
  def('FA', 1, [r([10, 7]), f([8, 9]), f([11, 0, 1, 2, 3, 4, 5, 6])], { name: 'Máquina voladora y camino en curva', flier: 6 }),
  def('FB', 1, [r([10, 4]), f([11, 0, 1, 2, 3]), f([5, 6, 7, 8, 9])], { name: 'Máquina voladora y camino recto', flier: 6 }),
  def('FC', 1, [r([1, 7]), f([2, 3, 4, 5, 6]), f([8, 9, 10, 11, 0])], { name: 'Máquina voladora y camino', flier: 6 }),
  def('FD', 1, [r([10, 4]), f([11, 0, 1, 2, 3]), f([5, 6, 7, 8, 9])], { name: 'Máquina voladora en diagonal y camino', flier: 7 }),
  def('FE', 1, [r([7, 4]), f([5, 6]), f([8, 9, 10, 11, 0, 1, 2, 3])], { name: 'Máquina voladora en diagonal y curva', flier: 7 }),
  def('FF', 1, [r([1, 10]), f([11, 0]), f([2, 3, 4, 5, 6, 7, 8, 9])], { name: 'Máquina voladora y curva', flier: 6 }),
  def('FG', 1, [f(ALL)], { name: 'Máquina voladora en el campo', flier: 6 }),
  def('FH', 1, [f(ALL), gd()], { name: 'Máquina voladora en diagonal y jardín', flier: 7 }),
];
// Transbordadores (8): los caminos llegan a un lago; una balsa une dos de ellos.
const EXP_FERRIES = [
  def('BA', 3, [c(N), r([10]), r([4]), r([7]), f([11, 3]), f([5, 6]), f([8, 9])], { name: 'Lago con tres muelles y ciudad', ferryLake: 1 }),
  def('BB', 3, [r([1]), r([10]), r([7]), f([2, 3, 4, 5, 6]), f([11, 0]), f([8, 9])], { name: 'Lago con tres muelles', ferryLake: 1 }),
  def('BC', 2, [r([1]), r([4]), r([7]), r([10]), f([2, 3]), f([5, 6]), f([8, 9]), f([11, 0])], { name: 'Lago con cuatro muelles', ferryLake: 1 }),
];
// Minas de Oro (8)
const EXP_GOLD = [
  def('OA', 1, [r([1, 10]), r([4, 7]), f([11, 0]), f([2, 3, 8, 9]), f([5, 6])], { name: 'Oro y dos caminos en curva', gold: 1 }),
  def('OB', 1, [c(fl(N, W)), r([4, 7]), f([5, 6]), f([3, 8])], { name: 'Oro, ciudad en esquina y curva', gold: 1 }),
  def('OC', 1, [m(), c(fl(N, W)), r([7]), f([3, 4, 5, 6, 8])], { name: 'Oro, monasterio y ciudad', gold: 1 }),
  def('OD', 1, [c(fl(E, W)), r([1, 7]), f([0]), f([2]), f([6]), f([8])], { name: 'Oro y camino que pasa sobre la ciudad', gold: 1 }),
  def('OE', 1, [m(), r([1, 4]), r([10, 7]), f([2, 3]), f([8, 9]), f([11, 0, 5, 6])], { name: 'Oro, monasterio y dos curvas', gold: 1 }),
  def('OF', 1, [r([1, 7]), r([10, 4]), f([11, 0]), f([2, 3]), f([5, 6]), f([8, 9])], { name: 'Oro y caminos que se cruzan por un puente', gold: 1 }),
  def('OG', 1, [m(), c(fl(N, W)), f(fl(E, S))], { name: 'Oro, monasterio y ciudad en esquina', gold: 1 }),
  def('OH', 1, [m(), r([7]), f([0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11])], { name: 'Oro y monasterio con camino', gold: 1 }),
];
// Mago y Bruja (8)
const EXP_MAGIC = [
  def('MA', 1, [c(N), r([4]), r([7]), r([10]), f([3, 11]), f([5, 6]), f([8, 9])], { name: 'Magia, ciudad y cruce', magic: 1 }),
  def('MB', 1, [c(fl(N, E, W)), r([7]), f([6]), f([8])], { name: 'Magia y ciudad con camino', magic: 1 }),
  def('MC', 1, [c(fl(N, E, W)), r([7]), f([6]), f([8])], { name: 'Magia y ciudad grande con camino', magic: 1 }),
  def('MD', 1, [c(E), c(W), f(fl(N, S))], { name: 'Magia y dos ciudades enfrentadas', magic: 1 }),
  def('ME', 1, [c(fl(N, W)), r([4, 7]), f([5, 6]), f([3, 8]), gd()], { name: 'Magia, ciudad en esquina, curva y jardín', magic: 1 }),
  def('MF', 1, [c(fl(N, W)), r([4, 7]), f([5, 6]), f([3, 8])], { name: 'Magia, ciudad en esquina y curva', magic: 1 }),
  def('MG', 1, [c(fl(E, W)), r([1]), r([7]), f([0]), f([2]), f([6]), f([8])], { name: 'Magia y ciudad que cruza con dos caminos', magic: 1 }),
  def('MH', 1, [c(N), r([10, 7]), r([4]), f([8, 9]), f([3]), f([5, 6, 11])], { name: 'Magia, ciudad, curva y camino a la puerta', magic: 1 }),
];
// Ladrones (8): la bolsa deja poner tu ladrón sobre otro jugador
const EXP_ROBBERS = [
  def('LA', 4, [r([1, 7]), f([2, 3, 4, 5, 6]), f([8, 9, 10, 11, 0])], { name: 'Bolsa del ladrón y camino', bag: 1 }),
  def('LC', 1, [r([1]), r([4]), r([7]), f([8, 9, 10, 11, 0]), f([2, 3]), f([5, 6])], { name: 'Bolsa del ladrón y aldea', bag: 1 }),
  def('LD', 1, [c(N), f(fl(E, S, W)), gd()], { name: 'Bolsa del ladrón, ciudad y jardín', bag: 1 }),
  def('LE', 1, [c(N), r([10, 7]), f([8, 9]), f([3, 4, 5, 6, 11])], { name: 'Bolsa del ladrón, ciudad y curva', bag: 1 }),
  def('LH', 1, [c(fl(N, E, W)), f(S)], { name: 'Bolsa del ladrón y ciudad en tres lados', bag: 1 }),
];
// Círculos en el Trigo (6): `crop` dice qué figura se agrega o se saca: road (ladrón), field (granjero), city (caballero)
const EXP_CROP = [
  def('CA', 1, [r([10]), r([4]), r([7]), f([11, 0, 1, 2, 3]), f([5, 6]), f([8, 9])], { name: 'Círculo de la maza (ladrones)', crop: 'road' }),
  def('CB', 1, [r([1]), r([4]), r([10, 7]), f([11, 0]), f([2, 3]), f([5, 6]), f([8, 9])], { name: 'Círculo de la maza y curva (ladrones)', crop: 'road' }),
  def('CC', 1, [c(N), r([7]), f([3, 4, 5, 6]), f([8, 9, 10, 11])], { name: 'Círculo del rastrillo y ciudad (granjeros)', crop: 'field' }),
  def('CD', 1, [c(N), r([10]), r([4]), f([11, 3]), f([5, 6, 7, 8, 9])], { name: 'Círculo del rastrillo y dos caminos (granjeros)', crop: 'field' }),
  def('CE', 1, [c(N), c(S), f(W), f(E)], { name: 'Círculo del escudo entre dos ciudades (caballeros)', crop: 'city' }),
  def('CF', 1, [c(fl(N, W)), c(fl(S, E)), f([], [0, 1])], { name: 'Círculo del escudo entre ciudades en diagonal (caballeros)', crop: 'city' }),
];

export const EXPANSIONS = {
  inns: EXP_INNS, traders: EXP_TRADERS, king: EXP_KING, dragon: EXP_DRAGON, abbey: EXP_ABBEY,
  flier: EXP_FLIER, messages: [], ferries: EXP_FERRIES, gold: EXP_GOLD, magic: EXP_MAGIC, robbers: EXP_ROBBERS, crop: EXP_CROP,
};
// Mensajes (sin fichas): 8 cartas. Al caer en 0, 5, 10, 15… del marcador en tu turno, sacás una: hacés lo que dice o sumás 2.
export const MESSAGES = {
  1: 'Puntuá tu camino más chico (como al final)',
  2: 'Puntuá tu ciudad más chica (como al final)',
  3: 'Puntuá tu monasterio más chico (como al final)',
  4: 'Jugá otra ficha',
  5: '2 puntos por cada escudo de tus ciudades',
  6: '2 puntos por cada caballero tuyo',
  7: '2 puntos por cada granjero tuyo',
  8: 'Puntuá un seguidor tuyo y volvé a tenerlo en la mano',
};
export const GOODS = ['vino', 'trigo', 'tela'];

export const DEFS = {};
for (const d of [...BASE, ...RIVER, ...Object.values(EXPANSIONS).flat(), ABBEY]) DEFS[d.id] = d;

// ---------- azar ----------
// Las reglas no guardan semilla: el generador entra por parámetro (applyAction(st, a, rng), newGame(opts, rng))
// y mientras se aplica una jugada queda en RNG (así no hay que pasarlo por cada función que roba o tira).
// Los mazos no están ordenados: se roba al azar de lo que queda, así no existe un orden secreto que proteger.
let RNG = null;
function withRng(rng, fn) { const prev = RNG; RNG = rng; try { return fn(); } finally { RNG = prev; } }
export function featAt(id, rot, g) { return DEFS[id].segFeat[(g - 3 * rot + 12) % 12]; }
export function segType(id, rot, g) { return DEFS[id].feats[featAt(id, rot, g)].t; }

// Solo lee: mirar el estado (consultas, interfaz, bots) nunca lo cambia. Los punteros se acomodan al terminar
// cada jugada (compress), así el estado de una partida es siempre el mismo sin importar quién lo consultó.
export function find(st, i) {
  const f = st.feats;
  while (f[i].p !== i) i = f[i].p;
  return i;
}
function compress(st) { for (let i = 0; i < st.feats.length; i++) st.feats[i].p = find(st, i); return st; }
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
  if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(rot) || rot < 0 || rot > 3) return false; // antes se aceptaba rot 4 y se guardaba tal cual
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

// El río sale de a una ficha al azar entre las del medio y la última ('RL', el lago) queda para el final.
function drawNext(st) {
  for (;;) {
    let id;
    if (st.riverDeck.length) id = st.riverDeck.splice(st.riverDeck.length > 1 ? RNG.int(st.riverDeck.length - 1) : 0, 1)[0];
    else if (st.deck.length) id = draw(RNG, st.deck);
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
export const CATS = ['Ciudades', 'Caminos', 'Monasterios', 'Jardines', 'Campos', 'Mercancías', 'Rey y Ladrón', 'Hada', 'Oro', 'Mensajes', 'Ladrones'];
const CAT_OF = { city: 'Ciudades', road: 'Caminos', monastery: 'Monasterios', garden: 'Jardines', field: 'Campos' };
export function addPts(st, pl, pts, cat) {
  const P = st.players[pl];
  P.score += pts;
  P.byCat ||= {};
  P.byCat[cat] = (P.byCat[cat] || 0) + pts;
  if (pts <= 0 || st.phase === 'over') return;
  // Ladrones: si tu ladrón está sobre este jugador, te llevás la mitad (redondeando para arriba) y vuelve a tu mano
  if (has(st, 'robbers') && !st.robbing) st.players.forEach((Q, q) => {
    if (q === pl || Q.robTarget !== pl) return;
    const take = Math.ceil(pts / 2);
    Q.robTarget = -1; Q.robber = 1;
    st.robbing = true; addPts(st, q, take, 'Ladrones'); st.robbing = false;
    st.log.push(`${Q.name} +${take} · su ladrón le robó a ${P.name}`);
    st.events.push({ at: null, pts: take, players: [q], label: `Ladrón (a ${P.name})` });
  });
  // Mensajes: hay dos figuras en el marcador; en tu turno, si alguna cae en 0, 5, 10… sacás un mensaje
  if (has(st, 'messages')) {
    const T = (P.track ||= [0, 0]);
    let k = 0;
    if (pl === st.cur && (T[0] + pts) % 5 !== 0 && (T[1] + pts) % 5 === 0) k = 1;
    T[k] += pts;
    if (pl === st.cur && T[k] % 5 === 0 && !st.msgDone) st.msgPending = true;
  }
}

const magicOn = (st, fig, root) => { const o = st[fig]; if (!o) return false; const t = st.board[key(o.x, o.y)]; return !!t && find(st, t.base + o.li) === root; };
function award(st, root, pts, label, final, pigBonus = 0) {
  // Mago: +1 por ficha. Bruja: la mitad (para arriba). Al cerrarse la construcción, la figura vuelve a la caja.
  if (has(st, 'magic')) {
    if (magicOn(st, 'mage', root)) { pts += st.feats[root].tiles.length; label += ' con el mago'; if (!final) st.mage = null; }
    if (magicOn(st, 'witch', root)) { pts = Math.ceil(pts / 2); label += ' con la bruja'; if (!final) st.witch = null; }
  }
  const ms = st.meeples.filter(m => find(st, m.fid) === root);
  if (!ms.length) return;
  const cnt = {};
  ms.forEach(m => { const s = strength(st, m); if (s) cnt[m.pl] = (cnt[m.pl] || 0) + s; });
  const vals = Object.values(cnt);
  if (pts > 0 && vals.length) {
    const mx = Math.max(...vals);
    const winners = Object.keys(cnt).filter(p => cnt[p] === mx).map(Number);
    const lead = ms.find(isFollower) || ms[0];
    if (!final && has(st, 'gold')) shareGold(st, root, winners);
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

// Oro: quien gana la construcción se lleva los lingotes de sus fichas (en empate se reparten de a uno, desde quien juega)
function shareGold(st, root, winners) {
  const g = st.feats[root];
  let keys = g.tiles;
  if (g.t === 'monastery' || g.t === 'garden') { const t = st.board[g.tiles[0]]; keys = []; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) keys.push(key(t.x + dx, t.y + dy)); }
  let n = 0; for (const k of keys) { n += st.gold[k] || 0; delete st.gold[k]; }
  if (!n) return;
  const order = [...winners].sort((a, b) => ((a - st.cur + st.players.length) % st.players.length) - ((b - st.cur + st.players.length) % st.players.length));
  const got = {};
  for (let i = 0; i < n; i++) { const p = order[i % order.length]; got[p] = (got[p] || 0) + 1; }
  for (const [p, k] of Object.entries(got)) { st.players[p].goldBars = (st.players[p].goldBars || 0) + k; st.log.push(`${st.players[p].name} se lleva ${k} lingote${k > 1 ? 's' : ''} de oro`); }
  st.events.push({ at: null, pts: 0, players: Object.keys(got).map(Number), label: `${n} de oro` });
}
export const goldValue = n => n * (n <= 3 ? 1 : n <= 6 ? 2 : n <= 9 ? 3 : 4);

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
      st.log.push(`${st.players[st.cur].name} se queda con ${k === 'king' ? 'el Rey (ciudad más grande)' : 'el Barón ladrón (camino más largo)'}`);
      st.events.push({ at: null, pts: 0, players: [st.cur], label: k === 'king' ? 'Rey' : 'Barón ladrón', crown: k });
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
  if (has(st, 'gold')) st.players.forEach((p, i) => {
    const v = goldValue(p.goldBars || 0); if (!v) return;
    addPts(st, i, v, 'Oro'); st.log.push(`${p.name} +${v} · ${p.goldBars} lingotes de oro`); st.events.push({ at: null, pts: v, players: [i], label: 'Oro' });
  });
  if (has(st, 'robbers')) st.players.forEach((p, i) => {
    if (p.robTarget < 0) return;
    addPts(st, i, 3, 'Ladrones'); p.robTarget = -1; st.log.push(`${p.name} +3 · su ladrón seguía en el marcador`);
  });
  if (has(st, 'king')) {
    const done = t => new Set(st.feats.map((g, i) => (g.p === i && g.t === t && g.open === 0 ? i : -1)).filter(i => i >= 0)).size;
    for (const [k, t, name] of [['king', 'city', 'Rey'], ['robber', 'road', 'Barón ladrón']]) {
      const h = st[k]; if (h.pl < 0) continue;
      const n = done(t);
      addPts(st, h.pl, n, 'Rey y Ladrón');
      st.log.push(`${st.players[h.pl].name} +${n} · ${name} (${n} ${t === 'city' ? 'ciudades' : 'caminos'} terminados)`);
      st.events.push({ at: null, pts: n, players: [h.pl], label: name });
    }
  }
}

/** Puntajes de cada jugador si la partida terminara ahora (cuenta lo que falta puntuar). Sirve a los bots para evaluar. */
export function projected(st) {
  if (st.phase === 'over') return st.players.map(p => p.score);
  const c = JSON.parse(JSON.stringify(st)); c.log = []; c.events = [];
  withRng(createRng(1), () => endGame(c));
  return c.players.map(p => p.score);
}

// ---------- API ----------
/** Partida nueva. `rng` pone el azar (los tests pasan `seed` para tener siempre la misma). */
export function newGame(opts, rng = createRng(opts.seed ?? randomSeed())) {
  return withRng(rng, () => compress(newGame0(opts)));
}
function newGame0({ players, river = true, farmers = true, abbot = true, big = true, exp = [], size = 'full', timer = 0 }) {
  const traders = exp.includes('traders'), abbey = exp.includes('abbey');
  const st = {
    v: 3,
    players: players.map(p => ({
      name: p.name, color: p.color, score: 0, meeples: 7, big: big ? 1 : 0, abbot: abbot ? 1 : 0,
      builder: traders ? 1 : 0, pig: traders ? 1 : 0, mayor: abbey ? 1 : 0, wagon: abbey ? 1 : 0, barn: abbey ? 1 : 0, abbeyTile: abbey ? 1 : 0, goods: {},
      robber: exp.includes('robbers') ? 1 : 0, robTarget: -1, goldBars: 0, track: [0, 0],
    })),
    cur: 0, board: {}, feats: [], meeples: [], nextId: 1,
    deck: [], riverDeck: [], current: null, phase: 'place', last: null, river: null,
    opts: { river, farmers, abbot, big, exp, size, timer }, log: [], events: [], turn: 1, undo: null, bonus: false, inBonus: false,
    king: { pl: -1, size: 0 }, robber: { pl: -1, size: 0 }, dragon: null, dmove: null, fairy: null, wagons: [],
    gold: {}, mage: null, witch: null, ferries: [], msgDeck: [], message: null, fly: null,
  };
  if (exp.includes('messages')) st.msgDeck = [1, 2, 3, 4, 5, 6, 7, 8];
  const base = [];
  for (const d of [...BASE, ...exp.flatMap(e => EXPANSIONS[e] || [])]) for (let i = 0; i < d.count; i++) base.push(d.id);
  if (river) {
    const mids = [];
    for (const d of RIVER) if (d.id !== 'RA' && d.id !== 'RL') for (let i = 0; i < d.count; i++) mids.push(d.id);
    st.riverDeck = [...mids, 'RL'];
    placeRaw(st, 'RA', 0, 0, 0);
    st.river = { x: 0, y: 1, dir: 0, lastTurn: 0 };
  } else {
    base.splice(base.indexOf('D'), 1);
    placeRaw(st, 'D', 0, 0, 0);
  }
  st.deck = base;
  // partida media o corta: se sacan al azar las fichas que se juegan (el resto no entra)
  const LIM = { medium: 50, short: 30 };
  if (LIM[size]) { const keep = []; while (keep.length < LIM[size] && st.deck.length) keep.push(draw(RNG, st.deck)); st.deck = keep; }
  drawNext(st);
  st.log.push(river ? 'Empieza la partida. Primero se arma el río.' : 'Empieza la partida.');
  return st;
}

// fin del turno: puntúa; si alguna carreta quiere mudarse se espera; si no, pasa al siguiente
function endTurn(st) {
  st.undo = null;
  st.wagons = [];
  scoreTurn(st);
  const t = st.last && st.board[key(st.last.x, st.last.y)];
  st.cropPending = has(st, 'crop') && !!(t && DEFS[t.id].crop);
  continueTurn(st);
}
// después de puntuar: mensaje (si tocó), círculo en el trigo, carretas y pasar el turno
function continueTurn(st) {
  if (st.msgPending && !st.msgDone) {
    st.msgPending = false; st.msgDone = true;
    if (!st.msgDeck.length) st.msgDeck = [1, 2, 3, 4, 5, 6, 7, 8]; // se acabaron: vuelven todos al mazo
    st.message = draw(RNG, st.msgDeck);
    st.phase = 'message'; return;
  }
  if (st.cropPending) { st.cropPending = false; st.phase = 'crop'; return; }
  st.wagons = (st.wagons || []).filter(w => { st.phase = 'wagon'; const ok = wagonTargets({ ...st, wagons: [w] }).length > 0; return ok; });
  if (st.wagons.length) { st.phase = 'wagon'; return; }
  finishTurn(st);
}
function finishTurn(st) {
  st.wagons = [];
  st.msgDone = false; st.msgPending = false; st.bagTile = false; st.fly = null;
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
export function applyAction(st, a, rng = defaultRng()) {
  return withRng(rng, () => compress(applyAction0(st, a)));
}
function applyAction0(st, a) {
  st = JSON.parse(JSON.stringify(st));
  st.events = [];
  if (st.phase === 'over') return st;
  if (a.type === 'place' || a.type === 'abbeyTile') {
    if (st.phase !== 'place') return st;
    const snap = st.noUndo ? null : JSON.stringify({ ...st, undo: null, events: [] }); // noUndo: estados de simulación de la IA (no deshacen nada)
    if (a.type === 'abbeyTile') {
      if (!abbeySpots(st).some(p => p.x === a.x && p.y === a.y)) return st;
      // la ficha que había robado vuelve al mazo (que no tiene orden)
      if (st.current) st.deck.push(st.current);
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
    // minis: la fase de la ficha va antes de poner seguidor
    if (has(st, 'ferries') && d.ferryLake) { st.phase = 'ferry'; st.ferry = { x: a.x, y: a.y }; }
    if (has(st, 'gold') && d.gold) {
      const k = key(a.x, a.y); st.gold[k] = (st.gold[k] || 0) + 1;
      if (goldTargets(st).length) st.phase = 'gold';
    }
    if (has(st, 'magic') && d.magic) {
      if (magicTargets(st, 'mage').length || magicTargets(st, 'witch').length) st.phase = 'magic';
      else if (st.mage || st.witch) { st.witch = null; st.log.push('No hay dónde mover la magia: la bruja vuelve a la caja.'); }
    }
    if (has(st, 'robbers') && d.bag) st.bagTile = true;
    fixMagic(st);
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
  // ── minis ──
  if (a.type === 'ferry') {
    if (st.phase !== 'ferry') return st;
    const t = st.board[key(st.ferry.x, st.ferry.y)];
    if (!ferryPairs(st).some(([x, y]) => (x === a.a && y === a.b) || (x === a.b && y === a.a))) return st;
    union(st, t.base + a.a, t.base + a.b);
    st.ferries.push({ x: t.x, y: t.y, a: a.a, b: a.b });
    st.log.push(`${st.players[st.cur].name} pone una balsa en el lago.`);
    st.ferry = null; st.phase = 'meeple'; fixMagic(st);
    return st;
  }
  if (a.type === 'gold') {
    if (st.phase !== 'gold' || !goldTargets(st).some(p => p.x === a.x && p.y === a.y)) return st;
    const k = key(a.x, a.y); st.gold[k] = (st.gold[k] || 0) + 1;
    st.log.push(`${st.players[st.cur].name} pone oro en las fichas.`);
    st.phase = 'meeple';
    return st;
  }
  if (a.type === 'magic') {
    if (st.phase !== 'magic' || !['mage', 'witch'].includes(a.fig)) return st;
    if (!magicTargets(st, a.fig).some(o => o.x === a.x && o.y === a.y && o.li === a.li)) return st;
    st[a.fig] = { x: a.x, y: a.y, li: a.li };
    st.log.push(`${st.players[st.cur].name} mueve ${a.fig === 'mage' ? 'al mago' : 'a la bruja'}.`);
    st.phase = 'meeple';
    return st;
  }
  if (a.type === 'robber') {
    if (st.phase !== 'meeple' || !st.bagTile) return st;
    const P = st.players[st.cur];
    if (a.target === st.cur || !st.players[a.target] || (P.robber <= 0 && P.robTarget < 0)) return st;
    P.robTarget = a.target; P.robber = 0; st.bagTile = false;
    st.log.push(`${P.name} pone su ladrón sobre ${st.players[a.target].name}.`);
    return st;
  }
  if (a.type === 'fly') {
    if (st.phase !== 'meeple' || !canFly(st)) return st;
    const t = st.board[key(st.last.x, st.last.y)], dir = (DEFS[t.id].flier + 2 * t.rot) % 8;
    const roll = 1 + RNG.int(3), [dx, dy] = DIR8[dir];
    st.fly = { x: t.x + dx * roll, y: t.y + dy * roll, roll, from: { x: t.x, y: t.y } };
    st.events.push({ at: { x: t.x, y: t.y, li: -1 }, pts: 0, players: [st.cur], label: `Dado: ${roll}` });
    if (!flySpots(st).length) { st.log.push(`${st.players[st.cur].name} vuela ${roll} y no encuentra dónde aterrizar.`); st.fly = null; endTurn(st); return st; }
    st.phase = 'flier';
    return st;
  }
  if (a.type === 'land') {
    if (st.phase !== 'flier' || !flySpots(st).some(o => o.li === a.li)) return st;
    const t = st.board[key(st.fly.x, st.fly.y)], P = st.players[st.cur];
    st.meeples.push({ id: st.nextId++, pl: st.cur, fid: t.base + a.li, x: t.x, y: t.y, li: a.li, kind: 'normal', big: false, farmer: false });
    P.meeples--;
    st.log.push(`${P.name} aterriza con la máquina voladora.`);
    st.fly = null; endTurn(st);
    return st;
  }
  if (a.type === 'message') {
    if (st.phase !== 'message') return st;
    const P = st.players[st.cur];
    if (a.take) resolveMessage(st, st.message);
    else { addPts(st, st.cur, 2, 'Mensajes'); st.log.push(`${P.name} +2 · mensaje`); }
    st.message = null; continueTurn(st);
    return st;
  }
  if (a.type === 'crop') {
    if (st.phase !== 'crop' || !['add', 'remove'].includes(a.mode)) return st;
    resolveCrop(st, a.mode);
    continueTurn(st);
    return st;
  }
  // modo en vivo: se acabó el tiempo. Lo pendiente se resuelve al azar, la ficha va sola y no se pone seguidor.
  if (a.type === 'timeout') {
    const name = st.players[st.cur].name, wasPlace = st.phase === 'place';
    let s2 = st, guard = 0;
    while (s2.phase !== 'over' && guard++ < 40) {
      if (s2.phase === 'dragon') { const mv = dragonMoves(s2), p = mv[RNG.int(mv.length)]; s2 = applyAction0(s2, { type: 'dragon', x: p.x, y: p.y }); continue; }
      if (s2.phase === 'wagon') { s2 = applyAction0(s2, { type: 'wagon', skip: true }); break; }
      if (s2.phase === 'ferry') { const [x, y] = ferryPairs(s2)[0]; s2 = applyAction0(s2, { type: 'ferry', a: x, b: y }); continue; }
      if (s2.phase === 'gold') { const p = goldTargets(s2)[0]; s2 = applyAction0(s2, { type: 'gold', x: p.x, y: p.y }); continue; }
      if (s2.phase === 'magic') { const fig = magicTargets(s2, 'mage').length ? 'mage' : 'witch', o = magicTargets(s2, fig)[0]; s2 = applyAction0(s2, { type: 'magic', fig, ...o }); continue; }
      if (s2.phase === 'flier') { const o = flySpots(s2)[0]; s2 = applyAction0(s2, { type: 'land', li: o.li }); continue; }
      if (s2.phase === 'message') { s2 = applyAction0(s2, { type: 'message', take: false }); continue; }
      if (s2.phase === 'crop') { s2 = applyAction0(s2, { type: 'crop', mode: 'add' }); continue; }
      if (s2.phase === 'place' && s2.current && s2.turn === st.turn) {
        const L = legalSpots(s2, s2.current), sp = L[RNG.int(L.length)];
        s2 = applyAction0(s2, { type: 'place', x: sp.x, y: sp.y, rot: sp.rots[RNG.int(sp.rots.length)] });
        continue;
      }
      if (s2.phase === 'meeple') { s2.log.push(`${name} se quedó sin tiempo${wasPlace ? ': la ficha se colocó sola' : ''}.`); s2 = applyAction0(s2, { type: 'meeple', feat: null }); continue; }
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

// ═══════════════════════ mini-expansiones ═══════════════════════
export const DIR8 = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
/** Máquina voladora: se puede usar si la ficha recién puesta tiene una y te quedan seguidores. */
export function canFly(st) {
  if (!has(st, 'flier') || st.phase !== 'meeple' || !st.last) return false;
  const t = st.board[key(st.last.x, st.last.y)];
  return DEFS[t.id].flier != null && st.players[st.cur].meeples > 0;
}
/** Dónde puede aterrizar: cualquier construcción sin terminar de la ficha de destino (aunque esté ocupada), nunca un campo. */
export function flySpots(st) {
  if (!st.fly) return [];
  const t = st.board[key(st.fly.x, st.fly.y)]; if (!t) return [];
  const out = [];
  DEFS[t.id].feats.forEach((ft, i) => {
    if (!['city', 'road', 'monastery'].includes(ft.t)) return;
    const g = st.feats[find(st, t.base + i)];
    if (g.done || ((ft.t === 'city' || ft.t === 'road') && g.open === 0)) return;
    if (st.dragon && st.dragon.x === t.x && st.dragon.y === t.y) return;
    out.push({ x: t.x, y: t.y, li: i });
  });
  return out;
}
/** Transbordadores: pares de muelles que puede unir la balsa en la ficha recién puesta. */
export function ferryPairs(st) {
  if (st.phase !== 'ferry' || !st.ferry) return [];
  const t = st.board[key(st.ferry.x, st.ferry.y)];
  const roads = DEFS[t.id].feats.map((ft, i) => (ft.t === 'road' ? i : -1)).filter(i => i >= 0);
  const out = [];
  for (let i = 0; i < roads.length; i++) for (let j = i + 1; j < roads.length; j++) out.push([roads[i], roads[j]]);
  return out;
}
/** Oro: el segundo lingote va en una ficha vecina (también en diagonal). */
export function goldTargets(st) {
  if (!st.last) return [];
  const out = [];
  for (const [dx, dy] of DIR8) { const t = st.board[key(st.last.x + dx, st.last.y + dy)]; if (t) out.push({ x: t.x, y: t.y }); }
  return out;
}
/** Mago y Bruja: cualquier ciudad o camino sin terminar, sin compartir construcción con la otra figura. */
export function magicTargets(st, fig) {
  const other = fig === 'mage' ? 'witch' : 'mage', seen = new Set(), out = [];
  const otherRoot = st[other] ? find(st, st.board[key(st[other].x, st[other].y)].base + st[other].li) : -1;
  const mineRoot = st[fig] ? find(st, st.board[key(st[fig].x, st[fig].y)].base + st[fig].li) : -1;
  for (const k in st.board) {
    const t = st.board[k];
    DEFS[t.id].feats.forEach((ft, i) => {
      if (ft.t !== 'city' && ft.t !== 'road') return;
      const r = find(st, t.base + i), g = st.feats[r];
      if (g.done || g.open === 0 || r === otherRoot || r === mineRoot || seen.has(r)) return;
      seen.add(r); out.push({ x: t.x, y: t.y, li: i });
    });
  }
  return out;
}
// si al unir construcciones el mago y la bruja quedan juntos, la bruja se va a la caja (simplificación)
function fixMagic(st) {
  if (!st.mage || !st.witch) return;
  const r = o => find(st, st.board[key(o.x, o.y)].base + o.li);
  if (r(st.mage) === r(st.witch)) { st.witch = null; st.log.push('El mago y la bruja quedaron juntos: la bruja vuelve a la caja.'); }
}
// valor "como al final" de una construcción
function finalValue(st, r) {
  const g = st.feats[r];
  if (g.t === 'road') return g.inn ? 0 : g.tiles.length;
  if (g.t === 'city') return cityValue(g, false);
  if (g.t === 'monastery' || g.t === 'garden') { const t = st.board[g.tiles[0]]; return countAround(st, t.x, t.y); }
  return 0;
}
/** Lo que daría hoy cada mensaje (para mostrarlo antes de elegir). */
export function messageValue(st, id = st.message) {
  const me = st.cur, mine = st.meeples.filter(m => m.pl === me && ['normal', 'big', 'abbot', 'mayor', 'wagon'].includes(kindOf(m)));
  const roots = t => [...new Set(mine.filter(m => !m.farmer && st.feats[find(st, m.fid)].t === t && !st.feats[find(st, m.fid)].done).map(m => find(st, m.fid)))];
  const smallest = t => { const v = roots(t).map(r => finalValue(st, r)); return v.length ? Math.min(...v) : 0; };
  if (id === 1) return smallest('road');
  if (id === 2) return smallest('city');
  if (id === 3) return smallest('monastery');
  if (id === 4) return 0;
  if (id === 5) return 2 * roots('city').reduce((s, r) => s + st.feats[r].shields, 0);
  if (id === 6) return 2 * mine.filter(m => !m.farmer && st.feats[find(st, m.fid)].t === 'city').length;
  if (id === 7) return 2 * mine.filter(m => m.farmer).length;
  if (id === 8) { const v = mine.filter(m => !m.farmer).map(m => finalValue(st, find(st, m.fid))); return v.length ? Math.max(...v) : 0; }
  return 0;
}
function resolveMessage(st, id) {
  const P = st.players[st.cur];
  if (id === 4) { st.bonus = true; st.log.push(`${P.name} · mensaje: juega otra ficha`); return; }
  let pts = messageValue(st, id);
  if (id === 8) {
    const mine = st.meeples.filter(m => m.pl === st.cur && !m.farmer && ['normal', 'big', 'abbot', 'mayor', 'wagon'].includes(kindOf(m)));
    const best = mine.sort((a, b) => finalValue(st, find(st, b.fid)) - finalValue(st, find(st, a.fid)))[0];
    if (best) giveBack(st, [best]);
  }
  if (pts > 0) addPts(st, st.cur, pts, 'Mensajes');
  st.log.push(`${P.name} +${pts} · mensaje: ${MESSAGES[id].toLowerCase()}`);
  st.events.push({ at: null, pts, players: [st.cur], label: 'Mensaje' });
}
/** Círculos en el trigo: todos (empezando por el de la izquierda) agregan o sacan una figura del tipo del círculo. */
function resolveCrop(st, mode) {
  const t = st.board[key(st.last.x, st.last.y)], type = DEFS[t.id].crop, n = st.players.length;
  const isType = m => (type === 'field' ? m.farmer : !m.farmer && st.feats[find(st, m.fid)].t === type) && (kindOf(m) === 'normal' || kindOf(m) === 'big');
  const done = [];
  for (let k = 1; k <= n; k++) {
    const pl = (st.cur + k) % n, P = st.players[pl];
    const mine = st.meeples.filter(m => m.pl === pl && isType(m) && !st.feats[find(st, m.fid)].done);
    if (!mine.length) continue;
    // se elige la construcción que más vale (al agregar) o la que menos (al sacar)
    mine.sort((a, b) => finalValue(st, find(st, b.fid)) - finalValue(st, find(st, a.fid)));
    if (mode === 'add') {
      if (P.meeples <= 0) continue;
      const m = mine[0];
      st.meeples.push({ id: st.nextId++, pl, fid: m.fid, x: m.x, y: m.y, li: m.li, kind: 'normal', big: false, farmer: m.farmer });
      P.meeples--; done.push(`${P.name} agrega uno`);
    } else {
      const m = mine.filter(q => kindOf(q) === 'normal').at(-1) || mine.at(-1);
      giveBack(st, [m]); done.push(`${P.name} saca uno`);
    }
  }
  const who = { road: 'ladrones', field: 'granjeros', city: 'caballeros' }[type];
  st.log.push(`Círculo en el trigo (${who}, ${mode === 'add' ? 'agregar' : 'sacar'}): ${done.join(', ') || 'nadie tenía'}.`);
  st.events.push({ at: null, pts: 0, players: [st.cur], label: `Círculo: ${mode === 'add' ? 'agregar' : 'sacar'} ${who}` });
}

// ═══════════════════════ jugadas legales y vista por jugador ═══════════════════════
/**
 * Todas las jugadas que `seat` puede hacer ahora (vacío si no le toca). Cada una la acepta applyAction
 * y cualquier otra con la misma forma es rechazada: es la lista exacta, sin recortes.
 */
export function legalActions(st, seat = actor(st)) {
  if (st.phase === 'over' || seat !== actor(st)) return [];
  const out = [], P = st.players[st.cur];
  switch (st.phase) {
    case 'place':
      if (st.current) for (const s of legalSpots(st, st.current)) for (const rot of s.rots) out.push({ type: 'place', x: s.x, y: s.y, rot });
      for (const p of abbeySpots(st)) out.push({ type: 'abbeyTile', x: p.x, y: p.y });
      break;
    case 'meeple':
      out.push({ type: 'meeple', feat: null }); // no poner ninguna figura
      for (const kind of KINDS) for (const o of meepleOptions(st, kind)) out.push({ type: 'meeple', feat: o.li, x: o.x, y: o.y, kind });
      if (myAbbot(st)) out.push({ type: 'abbot' });
      for (const m of princessTargets(st)) out.push({ type: 'princess', id: m.id });
      for (const m of fairyTargets(st)) out.push({ type: 'fairy', id: m.id });
      if (canFly(st)) out.push({ type: 'fly' });
      if (st.bagTile && (P.robber > 0 || P.robTarget >= 0)) st.players.forEach((_, t) => { if (t !== st.cur) out.push({ type: 'robber', target: t }); });
      if (st.undo) out.push({ type: 'undo' });
      break;
    case 'dragon': for (const p of dragonMoves(st)) out.push({ type: 'dragon', x: p.x, y: p.y }); break;
    case 'wagon':
      for (const o of wagonTargets(st)) out.push({ type: 'wagon', x: o.x, y: o.y, li: o.li });
      out.push({ type: 'wagon', skip: true });
      break;
    case 'ferry': for (const [a, b] of ferryPairs(st)) out.push({ type: 'ferry', a, b }); break;
    case 'gold': for (const p of goldTargets(st)) out.push({ type: 'gold', x: p.x, y: p.y }); break;
    case 'magic': for (const fig of ['mage', 'witch']) for (const o of magicTargets(st, fig)) out.push({ type: 'magic', fig, x: o.x, y: o.y, li: o.li }); break;
    case 'flier': for (const o of flySpots(st)) out.push({ type: 'land', li: o.li }); break;
    case 'message': out.push({ type: 'message', take: true }, { type: 'message', take: false }); break;
    case 'crop': out.push({ type: 'crop', mode: 'add' }, { type: 'crop', mode: 'remove' }); break;
  }
  return out;
}

const countBy = a => { const o = {}; for (const id of [...a].sort()) o[id] = (o[id] || 0) + 1; return o; }; // claves ordenadas: no filtra el orden del mazo
/**
 * Lo que `seat` puede ver de la partida. En Comarca no hay cartas ocultas: las figuras, el tablero y la ficha que
 * se está jugando son públicos. Lo único que no se ve es el orden de lo que falta robar, y como los mazos no tienen
 * orden, la vista trae cuántas quedan de cada ficha (`bag`, `riverBag`) y no los mazos. Nunca trae semilla ni
 * el estado para deshacer (que tiene el mazo adentro).
 */
export function view(st, seat) {
  const v = JSON.parse(JSON.stringify(st));
  v.bag = countBy(st.deck); v.riverBag = countBy(st.riverDeck); v.msgLeft = st.msgDeck.length;
  v.left = remaining(st);
  v.canUndo = !!st.undo;
  delete v.deck; delete v.riverDeck; delete v.msgDeck; delete v.undo; delete v.rng;
  v.seat = seat;
  return v;
}
