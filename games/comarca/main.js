import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as R from './rules.js?v=13';
import { buildHall, Seats, Hands, mergeStatic, SHADOW_LAYER, TABLE_R } from '../../core/hall.js?v=10';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const $ = s => document.querySelector(s);
const PALETTE = ['#c8372d', '#2f63c4', '#1f8f52', '#e2a521', '#2a2a30', '#8a45c2'];
const TS = 512;        // resolución de textura por ficha
const TOP = 0.12;      // grosor de la ficha (más gruesa: se ven los bordes de tierra)
const SAVE_KEY = 'comarca-save-v2';

// ============ escena ============
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.info.autoReset = false;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0b0806');
scene.fog = new THREE.Fog('#0b0806', 80, 190);

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 500);
camera.position.set(0, 7, 6.5);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.target.set(0, 0, 0.8);
controls.maxPolarAngle = 1.3;
controls.minDistance = 2;
controls.maxDistance = 75;
controls.screenSpacePanning = false;
controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };

// el tablero vive en su propio grupo, agrandado respecto de la mesa: 1 unidad = 1 ficha adentro del grupo
const BS = 1.6;
const board = new THREE.Group(); board.scale.setScalar(BS); scene.add(board);
// El tablero se corre (y si hace falta se achica) para quedar siempre centrado sobre la mesa.
const toWorld = v => v.multiplyScalar(board.scale.x).add(board.position); // posición del tablero → mundo
const toBoard = v => v.sub(board.position).divideScalar(board.scale.x);   // mundo → posición del tablero
const boardGoal = { s: BS, x: 0, z: 0 };
/** Calcula dónde tiene que quedar el tablero: el centro del mapa en el centro de la mesa, y entero adentro del óvalo. */
function fitBoard(instant) {
  const ts = Object.values(state.board); if (!ts.length) return;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const t of ts) { x0 = Math.min(x0, t.x); x1 = Math.max(x1, t.x); z0 = Math.min(z0, t.y); z1 = Math.max(z1, t.y); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  // lugar libre en la mesa (dejando borde para las velas y los lugares donde se puede poner la próxima ficha)
  const ax = TABLE_R.x - 3, az = TABLE_R.z - 3, pad = 1.5;
  let need = 0;
  for (const t of ts) {
    const dx = Math.abs(t.x - cx) + pad, dz = Math.abs(t.y - cz) + pad;
    need = Math.max(need, Math.hypot(dx / ax, dz / az));
  }
  const sc = Math.min(BS, 1 / need);
  Object.assign(boardGoal, { s: sc, x: -cx * sc, z: -cz * sc });
  if (instant) { board.scale.setScalar(sc); board.position.set(boardGoal.x, 0, boardGoal.z); }
}
const _bt = new THREE.Vector3();
/** Acerca el tablero a su lugar de a poco; la cámara se mueve con él para que la vista no salte. */
function slideBoard(dt) {
  const k = Math.min(1, dt * 3), s0 = board.scale.x;
  if (Math.abs(s0 - boardGoal.s) < 1e-4 && Math.abs(board.position.x - boardGoal.x) < 1e-3 && Math.abs(board.position.z - boardGoal.z) < 1e-3) return;
  toBoard(_bt.copy(controls.target));
  const off = camera.position.clone().sub(controls.target);
  board.scale.setScalar(s0 + (boardGoal.s - s0) * k);
  board.position.x += (boardGoal.x - board.position.x) * k;
  board.position.z += (boardGoal.z - board.position.z) * k;
  const nt = toWorld(_bt);
  if (camFly) { camFly.t1.add(nt.clone().sub(controls.target)); }
  if (camGoal) camGoal.add(nt.clone().sub(controls.target));
  controls.target.copy(nt); camera.position.copy(nt).add(off.multiplyScalar(board.scale.x / s0));
}
scene.add(new THREE.HemisphereLight(0xffe0bc, 0x1c120a, 0.2));
// luz de entorno (IBL) suave: da reflejos al oro, metal y copas sin iluminar de más
{ const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.07; pm.dispose(); }
const sun = new THREE.DirectionalLight(0xffcf98, 0.75);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 50 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

// mesa de madera
function woodTexture() {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#6e4423'; g.fillRect(0, 0, S, S);
  const rnd = mulberry(99);
  for (let i = 0; i < 260; i++) {
    const y0 = rnd() * S, dark = rnd() < 0.55, k1 = 1 + Math.floor(rnd() * 3), ph = rnd() * 6;
    g.strokeStyle = dark ? `rgba(45,24,10,${0.04 + rnd() * 0.1})` : `rgba(180,120,70,${0.03 + rnd() * 0.07})`;
    g.lineWidth = 1 + rnd() * 4;
    g.beginPath();
    for (let x = 0; x <= S; x += 8) {
      const y = y0 + Math.sin((x / S) * Math.PI * 2 * k1 + ph) * 10 + Math.sin((x / S) * Math.PI * 2 * 7 + ph * 2) * 2;
      x === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 10);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO;
  return t;
}
const tableWood = woodTexture(); tableWood.repeat.set(1, 1.6);
const hall = buildHall(scene, tableWood);
scene.children[scene.children.length - 1].userData.tag = 'sala';
const seats = new Seats(scene);
const hands = new Hands(scene, seats);
const viewerSeat = () => (state ? (net.mode ? net.seat : 0) : -1);

// ============ utilidades ============
function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hashStr(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const rotPt = ([x, y], k) => { k = ((k % 4) + 4) % 4; for (let i = 0; i < k; i++) [x, y] = [1 - y, x]; return [x, y]; };
const SC = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
const mod4 = n => ((n % 4) + 4) % 4;

// ============ geometría y materiales compartidos ============
const tileGeo = new THREE.BoxGeometry(0.985, TOP, 0.985); tileGeo.translate(0, TOP / 2, 0);
// costado de la ficha: pasto arriba, tierra con capas y piedritas abajo
const sideTex = (() => {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d'), rnd = mulberry(31);
  const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, '#6f9a3a'); gr.addColorStop(0.16, '#557a2c'); gr.addColorStop(0.2, '#6b4a2c'); gr.addColorStop(0.55, '#5a3d24'); gr.addColorStop(1, '#3f2a19');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 64);
  for (let i = 0; i < 160; i++) { g.fillStyle = ['#7d5a38', '#4a3220', '#8a7a66', '#2f2016'][i % 4]; g.globalAlpha = 0.5; g.beginPath(); g.ellipse(rnd() * 128, 14 + rnd() * 50, 1 + rnd() * 2.5, 0.8 + rnd() * 1.6, 0, 0, 7); g.fill(); }
  g.globalAlpha = 0.6; for (let x = 0; x < 128; x += 2) { g.fillStyle = '#7fae44'; g.fillRect(x, 8 + rnd() * 4, 1, 3 + rnd() * 3); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.95 });
const noTopMat = new THREE.MeshBasicMaterial({ visible: false });
// normal del agua: ondas hechas con ruido, se mueve en el loop
const WATER_NORMAL = (() => {
  const N0 = 128, c = document.createElement('canvas'); c.width = c.height = N0;
  const g = c.getContext('2d'), im = g.createImageData(N0, N0), rnd = mulberry(77), hgt = new Float32Array(N0 * N0);
  const waves = Array.from({ length: 10 }, () => ({ kx: Math.round((rnd() - 0.5) * 10), ky: Math.round((rnd() - 0.5) * 10), p: rnd() * 6.28, a: 0.4 + rnd() }));
  for (let y = 0; y < N0; y++) for (let x = 0; x < N0; x++) { let h = 0; for (const w of waves) h += w.a * Math.sin((w.kx * x + w.ky * y) / N0 * 6.283 + w.p); hgt[y * N0 + x] = h; }
  for (let y = 0; y < N0; y++) for (let x = 0; x < N0; x++) {
    const dx = hgt[y * N0 + (x + 1) % N0] - hgt[y * N0 + (x - 1 + N0) % N0], dy = hgt[((y + 1) % N0) * N0 + x] - hgt[((y - 1 + N0) % N0) * N0 + x];
    const nx = -dx * 0.6, ny = -dy * 0.6, nz = 1, l = Math.hypot(nx, ny, nz), o = (y * N0 + x) * 4;
    im.data[o] = (nx / l * 0.5 + 0.5) * 255; im.data[o + 1] = (ny / l * 0.5 + 0.5) * 255; im.data[o + 2] = (nz / l * 0.5 + 0.5) * 255; im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); return t;
})();
const bottomMat = new THREE.MeshStandardMaterial({ color: '#3b3226', roughness: 1 });
const matCache = {};
const M = (c, o = {}) => (matCache[c + JSON.stringify(o)] ||= new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o }));

function gableGeo() {
  const s = new THREE.Shape(); s.moveTo(-0.5, 0); s.lineTo(0.5, 0); s.lineTo(0, 0.5); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }); g.translate(0, 0, -0.5);
  return g;
}
const GABLE = gableGeo();
const STD = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, ...o });
const lathe = (pts, seg = 20) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
const boxGeo = new THREE.BoxGeometry(1, 1, 1); boxGeo.translate(0, 0.5, 0);

// ============ arte de las fichas (procedural) ============
function pb(S, k) {
  const p = new Path2D();
  const T = (x, y) => { const r = rotPt([x, y], k); return [r[0] * S, r[1] * S]; };
  const U = (x, y) => rotPt([x, y], k), curves = []; let cur = [0, 0];
  return { p, curves, M: (x, y) => { cur = U(x, y); p.moveTo(...T(x, y)); }, L: (x, y) => { cur = U(x, y); p.lineTo(...T(x, y)); }, C: (a, b, c, d, e, f) => { curves.push([cur, U(a, b), U(c, d), U(e, f)]); cur = U(e, f); p.bezierCurveTo(...T(a, b), ...T(c, d), ...T(e, f)); }, Z: () => p.closePath() };
}
function cityShape(sides, S) {
  const set = [...new Set(sides)].sort((a, b) => a - b), n = set.length;
  let f, w, spot, k;
  if (n === 4) { f = pb(S, 0); f.M(0, 0); f.L(1, 0); f.L(1, 1); f.L(0, 1); f.Z(); w = pb(S, 0); spot = [0.5, 0.5]; }
  else if (n === 1) { k = set[0]; f = pb(S, k); f.M(0, 0); f.L(1, 0); f.C(0.8, 0.37, 0.2, 0.37, 0, 0); f.Z(); w = pb(S, k); w.M(1, 0); w.C(0.8, 0.37, 0.2, 0.37, 0, 0); spot = rotPt([0.5, 0.13], k); }
  else if (n === 2 && set[1] - set[0] === 2) {
    k = set[0]; f = pb(S, k); f.M(0, 0); f.L(1, 0); f.C(0.66, 0.33, 0.66, 0.67, 1, 1); f.L(0, 1); f.C(0.34, 0.67, 0.34, 0.33, 0, 0); f.Z();
    w = pb(S, k); w.M(1, 0); w.C(0.66, 0.33, 0.66, 0.67, 1, 1); w.M(0, 1); w.C(0.34, 0.67, 0.34, 0.33, 0, 0); spot = [0.5, 0.5];
  } else if (n === 2) {
    k = set[0] === 0 && set[1] === 3 ? 3 : set[0];
    f = pb(S, k); f.M(0, 0); f.L(1, 0); f.L(1, 1); f.C(0.7, 0.85, 0.15, 0.3, 0, 0); f.Z();
    w = pb(S, k); w.M(1, 1); w.C(0.7, 0.85, 0.15, 0.3, 0, 0); spot = rotPt([0.7, 0.3], k);
  } else {
    const m = [0, 1, 2, 3].find(s => !set.includes(s)); k = (m + 2) % 4;
    f = pb(S, k); f.M(0, 0); f.L(1, 0); f.L(1, 1); f.C(0.75, 0.72, 0.25, 0.72, 0, 1); f.Z();
    w = pb(S, k); w.M(1, 1); w.C(0.75, 0.72, 0.25, 0.72, 0, 1); spot = rotPt([0.5, 0.4], k);
  }
  return { fill: f.p, wall: w.p, wallCurves: w.curves, spot };
}
function pathShape(ft, S) {
  const p = new Path2D(), sd = ft.sides, A = SC[sd[0]];
  if (sd.length > 2) {
    for (const k of sd) { const P = SC[k]; p.moveTo(P[0] * S, P[1] * S); p.lineTo(S / 2, S / 2); }
    return { path: p, spot: [0.5 + (A[0] - 0.5) * 0.5, 0.5 + (A[1] - 0.5) * 0.5], end: null };
  }
  if (sd.length === 2) {
    const B = SC[sd[1]];
    p.moveTo(A[0] * S, A[1] * S); p.quadraticCurveTo(0.5 * S, 0.5 * S, B[0] * S, B[1] * S);
    return { path: p, spot: [0.25 * A[0] + 0.25 + 0.25 * B[0], 0.25 * A[1] + 0.25 + 0.25 * B[1]], end: null };
  }
  const e = ft.end || [0.5, 0.5];
  p.moveTo(A[0] * S, A[1] * S); p.lineTo(e[0] * S, e[1] * S);
  return { path: p, spot: [A[0] + (e[0] - A[0]) * 0.5, A[1] + (e[1] - A[1]) * 0.5], end: e };
}
const anchor = (g, depth) => rotPt([[0.18, 0.5, 0.82][g % 3], depth], Math.floor(g / 3));

const infoCache = {};
function tileInfo(id) { return (infoCache[id] ||= buildInfo(id)); }

function buildInfo(id) {
  const d = R.DEFS[id], S = TS, rnd = mulberry(hashStr(id) * 31 + 11);
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const sh = d.feats.map(ft => ft.t === 'city' ? cityShape(ft.sides, S) : (ft.t === 'road' || ft.t === 'river') ? pathShape(ft, S) : {});
  d.feats.forEach((ft, i) => { if (ft.cathedral) sh[i].spot = [0.5, 0.8]; });
  const idx = t => d.feats.map((f, i) => (f.t === t ? i : -1)).filter(i => i >= 0);
  const cities = idx('city'), roads = idx('road'), rivers = idx('river'), monks = idx('monastery');
  const hub = roads.length >= 3 || d.feats.some(f => f.well);
  const W = x => x * S;
  const circle = (p, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(W(p[0]), W(p[1]), W(r), 0, Math.PI * 2); g.fill(); };
  const stroke = (p, c, w, dash) => { g.strokeStyle = c; g.lineWidth = W(w); g.setLineDash(dash ? dash.map(W) : []); g.stroke(p); g.setLineDash([]); };

  // pasto
  const grad = g.createRadialGradient(S / 2, S / 2, S * 0.1, S / 2, S / 2, S * 0.75);
  grad.addColorStop(0, '#89bb4c'); grad.addColorStop(1, '#75aa3f');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  const greens = ['#6a9e36', '#8fc456', '#5d9230', '#9ccc62', '#7bb144'];
  for (let i = 0; i < 2600; i++) { g.fillStyle = greens[i % 5]; g.globalAlpha = 0.3 + rnd() * 0.4; g.fillRect(rnd() * S, rnd() * S, 1.5 + rnd() * 3, 1 + rnd() * 2.5); }
  g.globalAlpha = 1;
  for (let i = 0; i < 26; i++) circle([rnd(), rnd()], 0.0035, ['#f4e9a8', '#f7f4ea', '#e8a0b8'][i % 3]);

  g.lineCap = 'round'; g.lineJoin = 'round';
  // río
  const ponds = [];
  for (const i of rivers) if (sh[i].end) ponds.push({ x: sh[i].end[0], y: sh[i].end[1], r: d.lake ? 0.21 : 0.11 });
  for (const i of rivers) stroke(sh[i].path, '#557f39', 0.23);
  for (const p of ponds) circle([p.x, p.y], p.r + 0.035, '#557f39');
  for (const i of rivers) stroke(sh[i].path, '#2c73b3', 0.16);
  for (const p of ponds) circle([p.x, p.y], p.r, '#2c73b3');
  for (const i of rivers) stroke(sh[i].path, '#4c97d4', 0.1);
  for (const p of ponds) circle([p.x + 0.01, p.y - 0.01], p.r * 0.72, '#4c97d4');
  for (const i of rivers) stroke(sh[i].path, 'rgba(255,255,255,.35)', 0.008, [0.03, 0.05]);
  if (d.island) { g.save(); g.translate(W(0.5), W(0.5)); g.scale(1, 1.8); g.fillStyle = '#c9b98a'; g.beginPath(); g.arc(0, 0, W(0.045), 0, 7); g.fill(); g.fillStyle = '#7fb446'; g.beginPath(); g.arc(0, 0, W(0.034), 0, 7); g.fill(); g.restore(); }
  // monasterios: patio
  for (const i of monks) { const p = d.feats[i].pos || [0.5, 0.5]; circle(p, 0.17, '#a8956a'); circle(p, 0.155, '#d2c194'); }
  // caminos
  for (const i of roads) stroke(sh[i].path, '#6f5a3b', 0.1);
  for (const i of roads) stroke(sh[i].path, '#e4d4aa', 0.07);
  for (const i of roads) stroke(sh[i].path, 'rgba(120,95,60,.25)', 0.006, [0.012, 0.03]);
  if (hub) { circle([0.5, 0.5], 0.08, '#6f5a3b'); circle([0.5, 0.5], 0.066, '#e4d4aa'); }
  if (d.bridge) {
    g.save(); if (d.bridge === 'v') { g.translate(S / 2, S / 2); g.rotate(Math.PI / 2); g.translate(-S / 2, -S / 2); }
    g.fillStyle = '#7a4e2a'; g.fillRect(W(0.37), W(0.455), W(0.26), W(0.09));
    g.strokeStyle = '#4a2f18'; g.lineWidth = 2;
    for (let x = 0.38; x < 0.63; x += 0.028) { g.beginPath(); g.moveTo(W(x), W(0.455)); g.lineTo(W(x), W(0.545)); g.stroke(); }
    g.fillStyle = '#3e2a16'; g.fillRect(W(0.37), W(0.442), W(0.26), W(0.016)); g.fillRect(W(0.37), W(0.542), W(0.26), W(0.016));
    g.restore();
  }
  // ciudades
  const stones = ['#a88d63', '#cbb48a', '#9a7f57', '#d6c29b'];
  for (const i of cities) {
    const s = sh[i];
    g.save(); g.clip(s.fill);
    g.fillStyle = '#bfa57a'; g.fillRect(0, 0, S, S);
    for (let k = 0; k < 1100; k++) { g.fillStyle = stones[k % 4]; g.globalAlpha = 0.6; g.fillRect(rnd() * S, rnd() * S, 3 + rnd() * 5, 3 + rnd() * 4); }
    g.globalAlpha = 1; g.restore();
    stroke(s.wall, '#4d3d27', 0.056); stroke(s.wall, '#dcc89c', 0.036); stroke(s.wall, '#a99266', 0.014, [0.016, 0.018]);
  }
  // campos rodeados por la ciudad (fichas en anillo)
  const inner = d.feats.map((ft, i) => (ft.t === 'field' && !ft.sides.length ? i : -1)).filter(i => i >= 0);
  const PP = inner.length === 2 ? [[0.3, 0.5], [0.7, 0.5]] : [[0.5, 0.5]];
  const patches = inner.map((i, k) => d.patches ? { i, x: d.patches[k][0], y: d.patches[k][1], r: d.patches[k][2] } : { i, x: PP[k][0], y: PP[k][1], r: inner.length === 2 ? 0.13 : 0.19 });
  const blockers = [];
  for (const pt of patches) {
    circle([pt.x, pt.y], pt.r + 0.03, '#4d3d27'); circle([pt.x, pt.y], pt.r + 0.016, '#dcc89c'); circle([pt.x, pt.y], pt.r, '#7fb446');
    for (let k = 0; k < 120; k++) { const a = rnd() * 6.28, rr = Math.sqrt(rnd()) * pt.r * 0.95; g.fillStyle = greens[k % 5]; g.fillRect(W(pt.x + Math.cos(a) * rr), W(pt.y + Math.sin(a) * rr), 3, 2); }
    blockers.push({ x: pt.x, y: pt.y, r: pt.r + 0.07 });
  }
  const cathedrals = [];
  d.feats.forEach(ft => { if (ft.cathedral) { cathedrals.push([0.5, 0.42]); blockers.push({ x: 0.5, y: 0.42, r: 0.21 }); } });
  for (const [cx, cy] of cathedrals) { g.fillStyle = '#8c7a5c'; g.fillRect(W(cx - 0.05), W(cy - 0.14), W(0.1), W(0.28)); g.fillRect(W(cx - 0.13), W(cy - 0.04), W(0.26), W(0.08)); }
  for (const i of roads) if (d.feats[i].tunnel) { stroke(sh[i].path, '#4a3a26', 0.1); stroke(sh[i].path, '#cdb98f', 0.068); stroke(sh[i].path, 'rgba(60,40,20,.4)', 0.01, [0.02, 0.02]); }
  // la abadía: patio de piedra con muro bajo en el borde
  if (d.abbeyTile) { g.fillStyle = '#cbb991'; g.fillRect(W(0.06), W(0.06), W(0.88), W(0.88)); g.strokeStyle = '#7d6a4a'; g.lineWidth = W(0.05); g.strokeRect(W(0.05), W(0.05), W(0.9), W(0.9)); for (let k = 0; k < 400; k++) { g.fillStyle = stones[k % 4]; g.globalAlpha = 0.5; g.fillRect(W(0.08 + rnd() * 0.84), W(0.08 + rnd() * 0.84), 4, 3); } g.globalAlpha = 1; }
  const inFill = (p, x, y) => g.isPointInPath(p, W(x), W(y));
  const inFillM = (p, x, y, m) => inFill(p, x, y) && inFill(p, x + m, y) && inFill(p, x - m, y) && inFill(p, x, y + m) && inFill(p, x, y - m);
  // escudos (valen doble)
  const shieldPts = [];
  for (const i of cities) {
    if (!d.feats[i].shield) continue;
    const sp = sh[i].spot;
    const cand = [[0.15, 0.02], [-0.15, 0.02], [0.02, 0.15], [0.02, -0.15], [0.12, 0.12], [-0.12, -0.12]].map(o => [sp[0] + o[0], sp[1] + o[1]]);
    const p = cand.find(c => inFillM(sh[i].fill, c[0], c[1], 0.06) && !blockers.some(b => Math.hypot(c[0] - b.x, c[1] - b.y) < b.r)) || [sp[0] + 0.1, sp[1]];
    shieldPts.push(p);
    const a = W(0.05);
    g.save(); g.translate(W(p[0]), W(p[1]));
    g.beginPath(); g.moveTo(-a, -a); g.lineTo(a, -a); g.lineTo(a, 0); g.quadraticCurveTo(a, a * 1.1, 0, a * 1.55); g.quadraticCurveTo(-a, a * 1.1, -a, 0); g.closePath();
    g.fillStyle = '#1d4f6e'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#f3e7c4'; g.stroke();
    g.fillStyle = '#e9b93c';
    g.beginPath(); g.moveTo(-a * 0.7, -a * 0.6); g.lineTo(0, a * 0.2); g.lineTo(a * 0.7, -a * 0.6); g.lineTo(a * 0.7, -a * 0.25); g.lineTo(0, a * 0.55); g.lineTo(-a * 0.7, -a * 0.25); g.closePath(); g.fill();
    g.restore();
  }

  // mercancías y mercados (expansiones)
  const OFFS = [[0.16, 0.04], [-0.16, 0.04], [0.04, 0.17], [0.04, -0.16], [0.14, 0.14], [-0.14, -0.13], [-0.13, 0.14], [0.14, -0.13]];
  const freeIn = (i, m) => OFFS.map(o => [sh[i].spot[0] + o[0], sh[i].spot[1] + o[1]]).find(c => inFillM(sh[i].fill, c[0], c[1], m) && !shieldPts.some(p => Math.hypot(c[0] - p[0], c[1] - p[1]) < 0.12) && !blockers.some(b => Math.hypot(c[0] - b.x, c[1] - b.y) < b.r));
  const markets = [], goodPts = [];
  for (const i of cities) {
    const ft = d.feats[i];
    if (ft.good) {
      const p = freeIn(i, 0.05) || [sh[i].spot[0] + 0.1, sh[i].spot[1]];
      shieldPts.push(p);
      goodPts.push({ li: i, kind: ft.good, p });
    }
    if (ft.market) {
      const p = freeIn(i, 0.09) || [sh[i].spot[0], sh[i].spot[1] + 0.14];
      shieldPts.push(p); markets.push(p);
      circle(p, 0.085, '#8f7b58'); circle(p, 0.075, '#e3d3a8');
    }
  }
  // zonas ocupadas (para ubicar árboles y granjeros)
  const gardensP = {};
  function busy(x, y, m) {
    for (const k in gardensP) { const p = gardensP[k]; if (Math.hypot(x - p[0], y - p[1]) < 0.11 + m) return true; }
    if (x < 0.02 || y < 0.02 || x > 0.98 || y > 0.98) return true;
    for (const i of cities) { const f = sh[i].fill; if (inFill(f, x, y) || inFill(f, x + m, y) || inFill(f, x - m, y) || inFill(f, x, y + m) || inFill(f, x, y - m)) return true; }
    g.lineWidth = W(0.1 + 2 * m); for (const i of roads) if (g.isPointInStroke(sh[i].path, W(x), W(y))) return true;
    g.lineWidth = W(0.23 + 2 * m); for (const i of rivers) if (g.isPointInStroke(sh[i].path, W(x), W(y))) return true;
    for (const p of ponds) if (Math.hypot(x - p.x, y - p.y) < p.r + 0.04 + m) return true;
    for (const i of monks) { const p = d.feats[i].pos || [0.5, 0.5]; if (Math.hypot(x - p[0], y - p[1]) < 0.18 + m) return true; }
    if (hub && Math.hypot(x - 0.5, y - 0.5) < 0.09 + m) return true;
    return false;
  }

  // jardines (para el Abad): seto con flores
  d.feats.forEach((ft, i) => {
    if (ft.t !== 'garden') return;
    let p = ft.pos;
    if (!p && patches.length) p = [patches[0].x - 0.07, patches[0].y];
    if (!p) {
      // grilla de lugares posibles, del centro hacia afuera
      const C = [];
      for (let x = 0.14; x <= 0.87; x += 0.06) for (let y = 0.14; y <= 0.87; y += 0.06) C.push([x, y]);
      C.sort((a, b) => Math.hypot(a[0] - 0.5, a[1] - 0.5) - Math.hypot(b[0] - 0.5, b[1] - 0.5));
      p = C.find(c => !busy(c[0], c[1], 0.07)) || C.find(c => !busy(c[0], c[1], 0.03)) || C.find(c => !busy(c[0], c[1], 0)) || [0.5, 0.5];
    }
    gardensP[i] = p;
    const a = W(0.075);
    g.save(); g.translate(W(p[0]), W(p[1]));
    g.fillStyle = '#2f5d22'; g.beginPath(); g.roundRect(-a, -a, 2 * a, 2 * a, a * 0.35); g.fill();
    g.fillStyle = '#5f9a3a'; g.beginPath(); g.roundRect(-a * 0.78, -a * 0.78, 1.56 * a, 1.56 * a, a * 0.25); g.fill();
    g.fillStyle = '#d9c79a'; g.fillRect(-a * 0.78, -a * 0.1, 1.56 * a, a * 0.2); g.fillRect(-a * 0.1, -a * 0.78, a * 0.2, 1.56 * a);
    const fl = ['#f2d24b', '#e86a8c', '#f7f4ea', '#c98be0'];
    for (let k = 0; k < 18; k++) { g.fillStyle = fl[k % 4]; g.beginPath(); g.arc((rnd() - 0.5) * 1.3 * a, (rnd() - 0.5) * 1.3 * a, a * 0.08, 0, 7); g.fill(); }
    g.restore();
  });

  // lugar libre más cerca del centro (para volcán, portal y marcas)
  const freeSpot = (m, prefer) => {
    const C = prefer ? [prefer] : [];
    for (let x = 0.14; x <= 0.87; x += 0.06) for (let y = 0.14; y <= 0.87; y += 0.06) C.push([x, y]);
    const c0 = prefer || [0.5, 0.5];
    C.sort((a, b) => Math.hypot(a[0] - c0[0], a[1] - c0[1]) - Math.hypot(b[0] - c0[0], b[1] - c0[1]));
    return C.find(c => !busy(c[0], c[1], m)) || C.find(c => !busy(c[0], c[1], 0)) || c0;
  };
  let volcano = null, portal = null, dragonMark = null;
  if (d.volcano) {
    volcano = freeSpot(0.1);
    blockers.push({ x: volcano[0], y: volcano[1], r: 0.2 }); gardensP.volcano = volcano;
    const [vx, vy] = volcano;
    const grd = g.createRadialGradient(W(vx), W(vy), W(0.02), W(vx), W(vy), W(0.2));
    grd.addColorStop(0, '#3a2a22'); grd.addColorStop(0.55, '#6b5446'); grd.addColorStop(1, 'rgba(107,84,70,0)');
    g.fillStyle = grd; g.beginPath(); g.arc(W(vx), W(vy), W(0.2), 0, 7); g.fill();
    g.strokeStyle = '#e8592a'; g.lineWidth = 3; for (let k = 0; k < 5; k++) { const an = k * 1.26 + 0.3; g.beginPath(); g.moveTo(W(vx + Math.cos(an) * 0.05), W(vy + Math.sin(an) * 0.05)); g.lineTo(W(vx + Math.cos(an) * 0.15), W(vy + Math.sin(an) * 0.15)); g.stroke(); }
  }
  if (d.portal) {
    portal = freeSpot(0.07); gardensP.portal = portal;
    const [px, py] = portal, grd = g.createRadialGradient(W(px), W(py), 0, W(px), W(py), W(0.09));
    grd.addColorStop(0, 'rgba(200,150,255,.9)'); grd.addColorStop(1, 'rgba(120,60,200,0)');
    g.fillStyle = grd; g.beginPath(); g.arc(W(px), W(py), W(0.09), 0, 7); g.fill();
  }
  if (d.dragon) {
    dragonMark = freeSpot(0.05, [0.82, 0.82]);
    const [dx, dy] = dragonMark, a = W(0.045);
    g.save(); g.translate(W(dx), W(dy));
    g.fillStyle = '#8f1d14'; g.beginPath(); g.arc(0, 0, a * 1.15, 0, 7); g.fill(); g.strokeStyle = '#f0d48a'; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#f0d48a'; g.beginPath(); g.moveTo(-a * 0.7, a * 0.2); g.lineTo(-a * 0.1, -a * 0.6); g.lineTo(a * 0.15, -a * 0.1); g.lineTo(a * 0.75, -a * 0.35); g.lineTo(a * 0.35, a * 0.3); g.lineTo(-a * 0.2, a * 0.15); g.closePath(); g.fill();
    g.restore();
  }
  // ── mini-expansiones: marcas en la ficha ──
  if (d.ferryLake) { // lago en el centro, con los caminos llegando a muelles
    blockers.push({ x: 0.5, y: 0.5, r: 0.26 });
    g.fillStyle = '#557f39'; g.beginPath(); g.ellipse(W(0.5), W(0.5), W(0.24), W(0.21), 0.3, 0, 7); g.fill();
    g.fillStyle = '#2c73b3'; g.beginPath(); g.ellipse(W(0.5), W(0.5), W(0.21), W(0.18), 0.3, 0, 7); g.fill();
    g.fillStyle = '#4c97d4'; g.beginPath(); g.ellipse(W(0.51), W(0.49), W(0.15), W(0.12), 0.3, 0, 7); g.fill();
    for (const i of roads) { const sd = d.feats[i].sides[0], v = [[0, -1], [1, 0], [0, 1], [-1, 0]][sd]; g.fillStyle = '#8a6a44'; g.fillRect(W(0.5 + v[0] * 0.2) - W(0.035), W(0.5 + v[1] * 0.2) - W(0.035), W(0.07), W(0.07)); }
  }
  const markAt = (pos, draw) => { const [x, y] = pos; g.save(); g.translate(W(x), W(y)); draw(W(0.05)); g.restore(); blockers.push({ x, y, r: 0.08 }); };
  if (d.flier != null) markAt(freeSpot(0.07, [0.72, 0.28]), a => { // aparato volador con flecha
    g.rotate((d.flier * Math.PI) / 4);
    g.fillStyle = '#efe0bd'; g.strokeStyle = '#6b4a2a'; g.lineWidth = 2;
    g.beginPath(); g.ellipse(0, 0, a * 1.3, a * 0.55, 0, 0, 7); g.fill(); g.stroke();
    g.strokeStyle = '#e8592a'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, a * 1.4); g.lineTo(0, -a * 1.6); g.stroke();
    g.fillStyle = '#e8592a'; g.beginPath(); g.moveTo(-a * 0.55, -a * 1.1); g.lineTo(0, -a * 2); g.lineTo(a * 0.55, -a * 1.1); g.fill();
  });
  if (d.gold) markAt(freeSpot(0.07, [0.28, 0.75]), a => { // lingote
    g.fillStyle = '#a8812c'; g.beginPath(); g.moveTo(-a * 1.2, a * 0.5); g.lineTo(-a * 0.8, -a * 0.5); g.lineTo(a * 0.8, -a * 0.5); g.lineTo(a * 1.2, a * 0.5); g.closePath(); g.fill();
    g.fillStyle = '#f1c232'; g.beginPath(); g.moveTo(-a * 0.75, -a * 0.45); g.lineTo(a * 0.75, -a * 0.45); g.lineTo(a * 0.55, a * 0.1); g.lineTo(-a * 0.55, a * 0.1); g.closePath(); g.fill();
  });
  if (d.magic) markAt(freeSpot(0.07, [0.25, 0.78]), a => { // sombrero de mago
    g.fillStyle = '#6d3fb0'; g.beginPath(); g.moveTo(-a * 1.2, a * 0.6); g.quadraticCurveTo(0, a * 0.95, a * 1.2, a * 0.6); g.lineTo(a * 0.3, a * 0.3); g.lineTo(-a * 0.1, -a * 1.5); g.lineTo(-a * 0.5, a * 0.3); g.closePath(); g.fill();
    g.fillStyle = '#f1c232'; for (const [sx, sy] of [[-0.1, -0.2], [0.15, 0.2]]) { g.beginPath(); g.arc(a * sx, a * sy, a * 0.13, 0, 7); g.fill(); }
  });
  if (d.bag) markAt(freeSpot(0.07, [0.78, 0.78]), a => { // bolsa del ladrón
    g.fillStyle = '#8a5a2c'; g.beginPath(); g.ellipse(0, a * 0.25, a * 0.85, a * 0.75, 0, 0, 7); g.fill();
    g.fillStyle = '#6b4320'; g.fillRect(-a * 0.35, -a * 0.7, a * 0.7, a * 0.35);
    g.fillStyle = '#f1c232'; g.font = `700 ${a * 0.9}px serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$', 0, a * 0.3);
  });
  if (d.crop) { // círculo en el trigo: parcela dorada con el símbolo
    const [cx, cy] = [0.5, 0.5], a = W(0.13);
    blockers.push({ x: cx, y: cy, r: 0.2 });
    g.save(); g.translate(W(cx), W(cy));
    g.fillStyle = '#d9b44a'; g.fillRect(-a, -a * 1.15, 2 * a, 2.3 * a);
    g.strokeStyle = 'rgba(120,90,30,.35)'; g.lineWidth = 1; for (let k = -a; k < a; k += a / 5) { g.beginPath(); g.moveTo(k, -a * 1.15); g.lineTo(k, a * 1.15); g.stroke(); }
    g.strokeStyle = '#8a6420'; g.lineWidth = 4;
    if (d.crop === 'road') { g.beginPath(); g.arc(0, -a * 0.35, a * 0.4, 0, 7); g.moveTo(0, a * 0.05); g.lineTo(0, a * 0.85); g.stroke(); }
    else if (d.crop === 'field') { g.beginPath(); g.moveTo(0, a * 0.9); g.lineTo(0, -a * 0.6); g.moveTo(-a * 0.5, -a * 0.6); g.lineTo(-a * 0.5, -a * 0.1); g.lineTo(a * 0.5, -a * 0.1); g.lineTo(a * 0.5, -a * 0.6); g.stroke(); }
    else { g.beginPath(); g.moveTo(-a * 0.55, -a * 0.55); g.lineTo(a * 0.55, -a * 0.55); g.lineTo(a * 0.55, a * 0.1); g.quadraticCurveTo(a * 0.5, a * 0.65, 0, a * 0.85); g.quadraticCurveTo(-a * 0.5, a * 0.65, -a * 0.55, a * 0.1); g.closePath(); g.stroke(); }
    g.restore();
  }
  for (const i of cities) if (d.feats[i].princess) { // corona de la princesa
    const sp = sh[i].spot, c = [sp[0] + (sp[0] < 0.5 ? 0.13 : -0.13), sp[1] + 0.02], a = W(0.04);
    g.save(); g.translate(W(c[0]), W(c[1]));
    g.fillStyle = '#f1c232'; g.strokeStyle = '#6b4a10'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-a, a * 0.6); g.lineTo(-a, -a * 0.3); g.lineTo(-a * 0.5, a * 0.1); g.lineTo(0, -a * 0.7); g.lineTo(a * 0.5, a * 0.1); g.lineTo(a, -a * 0.3); g.lineTo(a, a * 0.6); g.closePath(); g.fill(); g.stroke();
    g.restore(); shieldPts.push(c);
  }

  // dónde se para un seguidor en cada elemento
  const spots = d.feats.map((ft, i) => {
    if (ft.t === 'garden') return gardensP[i];
    if (ft.t === 'field' && !ft.sides.length) { const pt = patches.find(q => q.i === i); return gardensP[d.feats.findIndex(q => q.t === 'garden')] && patches.length === 1 ? [pt.x + 0.09, pt.y] : [pt.x, pt.y]; }
    if (ft.t === 'city' || ft.t === 'road' || ft.t === 'river') return sh[i].spot;
    if (ft.t === 'monastery') { const p = ft.pos || [0.5, 0.5]; return [p[0] - 0.15, p[1] + 0.12]; }
    const an = ft.s.map(gg => anchor(gg, 0.13));
    const avg = [an.reduce((a, p) => a + p[0], 0) / an.length, an.reduce((a, p) => a + p[1], 0) / an.length];
    const cands = [avg, ...ft.s.map(gg => anchor(gg, 0.22)), ...an];
    // el granjero va acostado: buscamos el lugar del campo más alejado de murallas, caminos y ríos
    for (const m of [0.12, 0.09, 0.06, 0.03, 0]) { const c = cands.find(c => !busy(c[0], c[1], m)); if (c) return c; }
    return an[0];
  });

  // posadas junto al camino
  const inns = [];
  for (const i of roads) {
    if (!d.feats[i].inn) continue;
    const sp = sh[i].spot;
    const cands = [];
    for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8; cands.push([sp[0] + Math.cos(a) * 0.17, sp[1] + Math.sin(a) * 0.17]); }
    const p = cands.find(c => !busy(c[0], c[1], 0.06) && !spots.some(q => Math.hypot(c[0] - q[0], c[1] - q[1]) < 0.12)) || cands.find(c => !busy(c[0], c[1], 0.02)) || [sp[0] + 0.17, sp[1]];
    inns.push({ x: p[0], y: p[1], a: Math.atan2(sp[0] - p[0], sp[1] - p[1]) });
    shieldPts.push(p);
  }
  // datos para el tablero vivo: recorridos de caminos y ríos, puntos de pastoreo y de ciudad
  const sample = (ft, n) => {
    const sd = ft.sides, A = SC[sd[0]], out = [];
    if (sd.length === 2) { const B = SC[sd[1]]; for (let k = 0; k <= n; k++) { const t = k / n, u = 1 - t; out.push([u * u * A[0] + 2 * u * t * 0.5 + t * t * B[0], u * u * A[1] + 2 * u * t * 0.5 + t * t * B[1]]); } }
    else { const e = ft.end || [0.5, 0.5]; for (let k = 0; k <= n; k++) { const t = k / n; out.push([A[0] + (e[0] - A[0]) * t, A[1] + (e[1] - A[1]) * t]); } }
    return out;
  };
  const roadLines = roads.map(i => sample(d.feats[i], 10));
  const riverLines = rivers.map(i => sample(d.feats[i], 10));
  const fieldPts = [];
  for (let k = 0; k < 160 && fieldPts.length < 24; k++) { const x = 0.08 + rnd() * 0.84, y = 0.08 + rnd() * 0.84; if (!busy(x, y, 0.05) && !inns.some(p => Math.hypot(x - p.x, y - p.y) < 0.1)) fieldPts.push([x, y]); }
  const cityPts = [];
  for (const i of cities) for (let k = 0; k < 120 && cityPts.length < 30; k++) { const x = 0.05 + rnd() * 0.9, y = 0.05 + rnd() * 0.9; if (inFillM(sh[i].fill, x, y, 0.04)) cityPts.push([x, y]); }

  // casas 3D en las ciudades
  const houses = [];
  const walls = ['#efe4cc', '#e6d3b0', '#f3ecdc', '#dcc7a3'];
  const roofs = ['#b4432d', '#c4563a', '#9c3a26', '#a94a32', '#b85a35', '#6d6b74'];
  for (const i of cities) {
    const f = sh[i].fill, sp = sh[i].spot;
    for (let k = 0; k < 900; k++) {
      const x = 0.03 + rnd() * 0.94, y = 0.03 + rnd() * 0.94;
      if (!inFillM(f, x, y, 0.05)) continue;
      if (spots.some(q => Math.hypot(x - q[0], y - q[1]) < 0.15)) continue;
      if (shieldPts.some(p => Math.hypot(x - p[0], y - p[1]) < 0.075)) continue;
      if (blockers.some(b => Math.hypot(x - b.x, y - b.y) < b.r)) continue;
      if (houses.some(h => Math.hypot(x - h.x, y - h.y) < 0.075)) continue;
      const w = 0.05 + rnd() * 0.032, tall = rnd() < 0.09;
      houses.push({
        x, y, w, d: 0.048 + rnd() * 0.034, h: tall ? 0.13 + rnd() * 0.06 : 0.045 + rnd() * 0.045,
        a: (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.5,
        wall: walls[Math.floor(rnd() * walls.length)], roof: roofs[Math.floor(rnd() * roofs.length)],
      });
    }
  }
  // árboles en el campo
  const trees = [];
  const nT = 3 + Math.floor(rnd() * 6);
  for (let k = 0; k < 400 && trees.length < nT; k++) {
    const base = trees.length && rnd() < 0.6 ? trees[Math.floor(rnd() * trees.length)] : null;
    const x = base ? base.x + (rnd() - 0.5) * 0.16 : 0.06 + rnd() * 0.88;
    const y = base ? base.y + (rnd() - 0.5) * 0.16 : 0.06 + rnd() * 0.88;
    if (busy(x, y, 0.045)) continue;
    if (spots.some(s => Math.hypot(x - s[0], y - s[1]) < 0.14)) continue;
    if (shieldPts.some(s => Math.hypot(x - s[0], y - s[1]) < 0.1)) continue;
    if (trees.some(t => Math.hypot(x - t.x, y - t.y) < 0.055)) continue;
    trees.push({ x, y, s: 0.028 + rnd() * 0.022, pine: rnd() < 0.35, c: ['#3f7a2a', '#4d8a32', '#356b24', '#5a9438'][Math.floor(rnd() * 4)] });
  }

  // ---------- relieve: lomas y montañas en el pasto, río hundido; todo lo demás y los bordes quedan planos ----------
  const terrain = buildTerrain();
  function buildTerrain() {
    const R0 = 64, mc = document.createElement('canvas'); mc.width = mc.height = R0;
    const q = mc.getContext('2d'), k = R0 / S;
    q.fillStyle = '#fff'; q.fillRect(0, 0, R0, R0);
    q.setTransform(k, 0, 0, k, 0, 0); q.fillStyle = q.strokeStyle = '#000'; q.lineCap = 'round';
    for (const i of cities) q.fill(sh[i].fill);
    q.lineWidth = W(0.16); for (const i of roads) q.stroke(sh[i].path);
    q.lineWidth = W(0.34); for (const i of rivers) q.stroke(sh[i].path);
    const dot = (x, y, r) => { q.beginPath(); q.arc(W(x), W(y), W(r), 0, 7); q.fill(); };
    for (const p of ponds) dot(p.x, p.y, p.r + 0.08);
    for (const i of monks) { const p = d.feats[i].pos || [0.5, 0.5]; dot(p[0], p[1], 0.24); }
    for (const k2 in gardensP) dot(gardensP[k2][0], gardensP[k2][1], 0.14);
    if (hub) dot(0.5, 0.5, 0.15);
    if (d.abbeyTile) q.fillRect(0, 0, S, S);
    q.lineWidth = W(0.17); q.strokeRect(0, 0, S, S); // bordes planos: las fichas vecinas siempre encajan
    q.setTransform(1, 0, 0, 1, 0, 0);
    const img = q.getImageData(0, 0, R0, R0).data;
    let free = new Float32Array(R0 * R0);
    for (let i = 0; i < free.length; i++) free[i] = img[i * 4] / 255;
    const blur = (a, r) => { // desenfoque de caja, horizontal y vertical
      const b = new Float32Array(a.length);
      for (let y = 0; y < R0; y++) for (let x = 0; x < R0; x++) { let s2 = 0, n = 0; for (let d2 = -r; d2 <= r; d2++) { const xx = x + d2; if (xx >= 0 && xx < R0) { s2 += a[y * R0 + xx]; n++; } } b[y * R0 + x] = s2 / n; }
      const c2 = new Float32Array(a.length);
      for (let y = 0; y < R0; y++) for (let x = 0; x < R0; x++) { let s2 = 0, n = 0; for (let d2 = -r; d2 <= r; d2++) { const yy = y + d2; if (yy >= 0 && yy < R0) { s2 += b[yy * R0 + x]; n++; } } c2[y * R0 + x] = s2 / n; }
      return c2;
    };
    const hard = free; free = blur(blur(free, 3), 3);
    // cauce del río
    q.fillStyle = '#000'; q.fillRect(0, 0, R0, R0); q.setTransform(k, 0, 0, k, 0, 0);
    q.strokeStyle = q.fillStyle = '#fff'; q.lineWidth = W(0.2); for (const i of rivers) q.stroke(sh[i].path);
    for (const p of ponds) dot(p.x, p.y, p.r);
    q.setTransform(1, 0, 0, 1, 0, 0);
    const rimg = q.getImageData(0, 0, R0, R0).data;
    let riv = new Float32Array(R0 * R0); for (let i = 0; i < riv.length; i++) riv[i] = rimg[i * 4] / 255;
    riv = blur(riv, 2);
    const samp = (a, u, v) => { const x = Math.min(R0 - 1.001, Math.max(0, u * R0 - 0.5)), y = Math.min(R0 - 1.001, Math.max(0, v * R0 - 0.5)), x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0; return (a[y0 * R0 + x0] * (1 - fx) + a[y0 * R0 + x0 + 1] * fx) * (1 - fy) + (a[(y0 + 1) * R0 + x0] * (1 - fx) + a[(y0 + 1) * R0 + x0 + 1] * fx) * fy; };
    // lomas: unas cuantas elevaciones suaves donde hay pasto libre; a veces una montaña
    const bumps = [], open = [];
    for (let y = 4; y < R0 - 4; y += 3) for (let x = 4; x < R0 - 4; x += 3) if (hard[y * R0 + x] > 0.5 && free[y * R0 + x] > 0.75) open.push([(x + 0.5) / R0, (y + 0.5) / R0]);
    const nb = open.length ? 2 + Math.floor(rnd() * 4) : 0;
    for (let i = 0; i < nb; i++) { const c3 = open[Math.floor(rnd() * open.length)]; bumps.push({ x: c3[0], y: c3[1], r: 0.1 + rnd() * 0.13, a: 0.04 + rnd() * 0.07 }); }
    let mountain = null;
    if (open.length > 140 && rnd() < 0.5) {
      const c3 = open.map(o => [o, samp(free, o[0], o[1])]).sort((a, b) => b[1] - a[1])[Math.floor(rnd() * 6)][0];
      mountain = { x: c3[0], y: c3[1], r: 0.14 + rnd() * 0.06, a: 0.28 + rnd() * 0.16 };
      bumps.push(mountain);
    }
    const NG = 28, hs = new Float32Array((NG + 1) * (NG + 1));
    const hAt = (u, v) => {
      let h = 0;
      for (const b of bumps) { const dd = Math.hypot(u - b.x, v - b.y) / b.r; h += b.a * Math.exp(-dd * dd * 2.2); }
      const m = samp(free, u, v), sm = m * m * (3 - 2 * m);
      return h * sm - 0.05 * samp(riv, u, v);
    };
    for (let j = 0; j <= NG; j++) for (let i = 0; i <= NG; i++) hs[j * (NG + 1) + i] = hAt(i / NG, j / NG);
    // pintar roca y nieve en las partes altas
    if (mountain) {
      const id2 = g.getImageData(0, 0, S, S), px = id2.data, st = 4;
      for (let y = 0; y < S; y += 1) for (let x = 0; x < S; x += 1) {
        const u = x / S, v = y / S;
        if (Math.hypot(u - mountain.x, v - mountain.y) > mountain.r * 1.6) continue;
        const h = hAt(u, v), t = Math.min(1, Math.max(0, (h - 0.07) / 0.1));
        if (t <= 0) continue;
        const o = (y * S + x) * 4, n2 = ((x * 7 + y * 13) % 17) / 17;
        let rr = 120 + n2 * 25, gg = 108 + n2 * 20, bb = 92 + n2 * 18;
        if (h > mountain.a * 0.78) { const sn = Math.min(1, (h - mountain.a * 0.78) / (mountain.a * 0.15)); rr += (240 - rr) * sn; gg += (243 - gg) * sn; bb += (247 - bb) * sn; }
        px[o] = px[o] * (1 - t) + rr * t; px[o + 1] = px[o + 1] * (1 - t) + gg * t; px[o + 2] = px[o + 2] * (1 - t) + bb * t;
        void st;
      }
      g.putImageData(id2, 0, 0);
    }
    // agua: máscara del río para la superficie
    let water = null;
    if (rivers.length) {
      const wc = document.createElement('canvas'); wc.width = wc.height = 128;
      const w2 = wc.getContext('2d'); w2.fillStyle = '#000'; w2.fillRect(0, 0, 128, 128);
      w2.setTransform(128 / S, 0, 0, 128 / S, 0, 0); w2.lineCap = 'round'; w2.strokeStyle = w2.fillStyle = '#fff';
      w2.lineWidth = W(0.15); for (const i of rivers) w2.stroke(sh[i].path);
      for (const p of ponds) { w2.beginPath(); w2.arc(W(p.x), W(p.y), W(p.r * 0.95), 0, 7); w2.fill(); }
      water = new THREE.CanvasTexture(wc);
    }
    return { NG, hs, mountain, water, at: (u, v) => { const x = Math.min(NG - 0.001, Math.max(0, u * NG)), y = Math.min(NG - 0.001, Math.max(0, v * NG)), x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, N1 = NG + 1; return (hs[y0 * N1 + x0] * (1 - fx) + hs[y0 * N1 + x0 + 1] * fx) * (1 - fy) + (hs[(y0 + 1) * N1 + x0] * (1 - fx) + hs[(y0 + 1) * N1 + x0 + 1] * fx) * fy; } };
  }
  // árboles fuera de las cumbres rocosas
  for (let i = trees.length - 1; i >= 0; i--) if (terrain.at(trees[i].x, trees[i].y) > 0.14) trees.splice(i, 1);
  const topGeo = (() => {
    const gg = new THREE.PlaneGeometry(0.985, 0.985, terrain.NG, terrain.NG); gg.rotateX(-Math.PI / 2);
    const pa = gg.attributes.position;
    for (let i = 0; i < pa.count; i++) { const u = pa.getX(i) / 0.985 + 0.5, v = pa.getZ(i) / 0.985 + 0.5; pa.setY(i, TOP + terrain.at(u, v)); }
    gg.computeVertexNormals(); return gg;
  })();
  const waterGeo = terrain.water ? (() => { const gg = new THREE.PlaneGeometry(0.985, 0.985); gg.rotateX(-Math.PI / 2); gg.translate(0, TOP - 0.014, 0); return gg; })() : null;
  const waterMat = terrain.water ? new THREE.MeshStandardMaterial({ color: '#23577d', roughness: 0.18, metalness: 0, transparent: true, opacity: 0.86, alphaMap: terrain.water, normalMap: WATER_NORMAL, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.1, depthWrite: false }) : null;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = MAX_ANISO;
  const topMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 });
  const extras = grp => {
    for (const i of monks) { const p = d.feats[i].pos || [0.5, 0.5]; const m = monasteryMesh(); m.position.set(p[0] - 0.5, TOP, p[1] - 0.5); grp.add(m); }
    if (hub) { const w = wellMesh(); w.position.set(0, TOP, 0); grp.add(w); }
    for (const p of inns) { const m = innMesh(); m.position.set(p.x - 0.5, TOP, p.y - 0.5); m.rotation.y = p.a; grp.add(m); }
    for (const p of markets) { const m = marketMesh(); m.position.set(p[0] - 0.5, TOP, p[1] - 0.5); grp.add(m); }
    for (const p of cathedrals) { const m = cathedralMesh(); m.position.set(p[0] - 0.5, TOP, p[1] - 0.5); grp.add(m); }
    if (volcano) { const m = volcanoMesh(); m.position.set(volcano[0] - 0.5, TOP, volcano[1] - 0.5); grp.add(m); }
    if (portal) { const m = portalMesh(); m.position.set(portal[0] - 0.5, TOP, portal[1] - 0.5); grp.add(m); }
    if (d.abbeyTile) { const m = monasteryMesh(); m.scale.setScalar(1.35); m.position.set(0.05, TOP, -0.08); grp.add(m); }
    if (d.spring) for (let k = 0; k < 5; k++) {
      const a = k * 1.3 + 0.4, r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.025 + (k % 3) * 0.008), M('#8d8a82'));
      r.position.set(Math.cos(a) * 0.14, TOP + 0.01, Math.sin(a) * 0.14); r.castShadow = true; grp.add(r);
    }
  };
  const preview = paintPreview(cv, houses, trees, d, monks, roads, inns, markets);
  // murallas 3D sobre el trazo de la muralla, con torres en los extremos y en el medio
  const wallSegs = [], towers = [];
  const bez = (c, t) => { const u = 1 - t; return [0, 1].map(j => u * u * u * c[0][j] + 3 * u * u * t * c[1][j] + 3 * u * t * t * c[2][j] + t * t * t * c[3][j]); };
  for (const i of cities) for (const c of sh[i].wallCurves || []) {
    const N = 14, pts = Array.from({ length: N + 1 }, (_, k) => bez(c, k / N));
    for (let k = 0; k < N; k++) {
      const [a, b] = [pts[k], pts[k + 1]];
      wallSegs.push({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, len: Math.hypot(b[0] - a[0], b[1] - a[1]) + 0.004, a: Math.atan2(b[0] - a[0], b[1] - a[1]) });
    }
    for (const t of [0.07, 0.5, 0.93]) { const q = bez(c, t); towers.push({ x: q[0], y: q[1], big: t === 0.5 }); }
  }
  return { canvas: cv, preview, tex, topMat, topGeo, waterGeo, waterMat, terrain, h: (u, v) => terrain.at(u, v), mats: [sideMat, sideMat, topMat, bottomMat, sideMat, sideMat], spots, houses, trees, extras, roadLines, riverLines, fieldPts, cityPts, ponds, wallSegs, towers, goodPts };
}

// Versión "vista desde arriba" con casas, árboles y monasterio dibujados (para la tarjeta de la ficha)
function paintPreview(src, houses, trees, d, monks, roads, inns, markets) {
  const S = TS, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.drawImage(src, 0, 0);
  const W = x => x * S;
  const shade = (hex, k) => { const col = new THREE.Color(hex).offsetHSL(0, 0, k); return '#' + col.getHexString(); };
  // sombras
  g.fillStyle = 'rgba(30,20,10,.35)';
  for (const h of houses) { g.save(); g.translate(W(h.x + 0.012), W(h.y + 0.014)); g.rotate(-h.a); g.fillRect(-W(h.w * 0.6), -W(h.d * 0.6), W(h.w * 1.2), W(h.d * 1.2)); g.restore(); }
  for (const t of trees) { g.beginPath(); g.arc(W(t.x + 0.012), W(t.y + 0.014), W(t.s * 1.15), 0, 7); g.fill(); }
  // casas: techo a dos aguas visto desde arriba (cumbrera a lo largo de la profundidad)
  for (const h of [...houses].sort((a, b) => a.y - b.y)) {
    g.save(); g.translate(W(h.x), W(h.y)); g.rotate(-h.a);
    const w = W(h.w * 0.59), dd = W(h.d * 0.56);
    g.fillStyle = h.roof; g.fillRect(-w, -dd, w, dd * 2);
    g.fillStyle = shade(h.roof, -0.1); g.fillRect(0, -dd, w, dd * 2);
    g.strokeStyle = shade(h.roof, 0.12); g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, -dd); g.lineTo(0, dd); g.stroke();
    g.restore();
  }
  // árboles
  for (const t of trees) {
    const r = W(t.s * 1.15);
    g.fillStyle = shade(t.c, -0.05); g.beginPath(); g.arc(W(t.x), W(t.y), r, 0, 7); g.fill();
    g.fillStyle = shade(t.c, 0.08); g.beginPath(); g.arc(W(t.x) - r * 0.3, W(t.y) - r * 0.3, r * 0.55, 0, 7); g.fill();
  }
  // monasterio
  for (const i of monks) {
    const p = d.feats[i].pos || [0.5, 0.5];
    g.save(); g.translate(W(p[0]), W(p[1]));
    g.fillStyle = 'rgba(30,20,10,.35)'; g.fillRect(-W(0.12) + 6, -W(0.075) + 7, W(0.24), W(0.15));
    g.fillStyle = '#9a4430'; g.fillRect(-W(0.13), -W(0.075), W(0.26), W(0.075));
    g.fillStyle = '#7e3524'; g.fillRect(-W(0.13), 0, W(0.26), W(0.075));
    g.fillStyle = '#ece3cf'; g.fillRect(W(0.055), -W(0.035), W(0.07), W(0.07));
    g.fillStyle = '#8e3d2b'; g.beginPath(); g.moveTo(W(0.055), -W(0.035)); g.lineTo(W(0.125), -W(0.035)); g.lineTo(W(0.09), 0); g.closePath(); g.fill();
    g.fillStyle = '#6f2f20'; g.beginPath(); g.moveTo(W(0.055), W(0.035)); g.lineTo(W(0.125), W(0.035)); g.lineTo(W(0.09), 0); g.closePath(); g.fill();
    g.restore();
  }
  for (const p of inns) {
    g.save(); g.translate(W(p.x), W(p.y)); g.rotate(-p.a);
    g.fillStyle = 'rgba(30,20,10,.35)'; g.fillRect(-W(0.06) + 5, -W(0.05) + 6, W(0.12), W(0.1));
    g.fillStyle = '#5a3a26'; g.fillRect(-W(0.065), -W(0.05), W(0.065), W(0.1));
    g.fillStyle = '#47301f'; g.fillRect(0, -W(0.05), W(0.065), W(0.1));
    g.fillStyle = '#e9b93c'; g.fillRect(-W(0.015), W(0.05), W(0.03), W(0.015));
    g.restore();
  }
  for (const p of markets) {
    for (const [dx, dy, c] of [[-0.03, -0.02, '#c8372d'], [0.035, 0.01, '#2f63c4'], [-0.01, 0.04, '#e2a521']]) {
      g.fillStyle = c; g.beginPath(); g.arc(W(p[0] + dx), W(p[1] + dy), W(0.032), 0, 7); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2; g.stroke();
    }
  }
  // aljibe en los cruces
  if (roads.length >= 3) { g.fillStyle = '#8e3d2b'; g.fillRect(W(0.47), W(0.47), W(0.06), W(0.06)); }
  return c;
}

// casas y árboles como mallas sueltas (solo para la ficha fantasma)
function addPropMeshes(grp, info) {
  for (const h of info.houses) {
    const b = new THREE.Mesh(boxGeo, M(h.wall)); b.position.set(h.x - 0.5, TOP, h.y - 0.5); b.rotation.y = h.a; b.scale.set(h.w, h.h, h.d);
    const r = new THREE.Mesh(GABLE, M(h.roof)); r.position.set(h.x - 0.5, TOP + h.h, h.y - 0.5); r.rotation.y = h.a; r.scale.set(h.w * 1.18, h.w * 1.1, h.d * 1.12);
    grp.add(b, r);
  }
  for (const t of info.trees) {
    const s = t.s;
    const gy = TOP + info.h(t.x, t.y);
    const tr = new THREE.Mesh(trunkGeo, M('#5b3b22')); tr.position.set(t.x - 0.5, gy, t.y - 0.5); tr.scale.set(s * 0.6, s * 1.2, s * 0.6);
    const cr = t.pine ? new THREE.Mesh(pineGeo, M(t.c, { flatShading: true })) : new THREE.Mesh(crownGeo, M(t.c, { flatShading: true }));
    cr.position.set(t.x - 0.5, gy + (t.pine ? s * 0.6 : s * 1.9), t.y - 0.5);
    cr.scale.set(t.pine ? s : s * 1.1, t.pine ? s : s * 1.2, t.pine ? s : s * 1.1);
    grp.add(tr, cr);
  }
}

function monasteryMesh() {
  const g = new THREE.Group();
  const wall = M('#ece3cf'), roof = M('#8e3d2b');
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.13), wall); body.position.y = 0.05;
  const r = new THREE.Mesh(GABLE, roof); r.rotation.y = Math.PI / 2; r.scale.set(0.15, 0.14, 0.26); r.position.y = 0.1;
  const tower = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.2, 0.07), wall); tower.position.set(0.09, 0.1, 0);
  const tr = new THREE.Mesh(new THREE.ConeGeometry(0.056, 0.1, 4), roof); tr.rotation.y = Math.PI / 4; tr.position.set(0.09, 0.25, 0);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.005), M('#4a2f1c')); door.position.set(-0.04, 0.025, 0.066);
  for (const m of [body, r, tower, tr, door]) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
  return g;
}
function wellMesh() {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.035, 12), M('#9b968c')); base.position.y = 0.017;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.04, 4), M('#8e3d2b')); roof.position.y = 0.085; roof.rotation.y = Math.PI / 4;
  const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.07, 0.006), M('#5a3a20')); p1.position.set(0.028, 0.05, 0);
  const p2 = p1.clone(); p2.position.x = -0.028;
  for (const m of [base, roof, p1, p2]) { m.castShadow = true; g.add(m); }
  return g;
}

function innMesh() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.075, 0.09), M('#d9c4a0')); body.position.y = 0.0375;
  const r = new THREE.Mesh(GABLE, M('#4a3020')); r.scale.set(0.14, 0.12, 0.1); r.rotation.y = Math.PI / 2; r.position.y = 0.075;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 0.04), M('#3b2616')); beam.position.set(0, 0.06, 0.065);
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.022, 0.004), M('#e9b93c')); sign.position.set(0, 0.045, 0.082);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.025, 10), M('#7a4e2a')); barrel.position.set(0.075, 0.0125, 0.03);
  for (const m of [body, r, beam, sign, barrel]) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
  return g;
}
function volcanoMesh() {
  const g = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.17, 0.16, 14, 1, true), M('#5b4a40')); cone.position.y = 0.08;
  const lava = new THREE.Mesh(new THREE.CircleGeometry(0.058, 14), new THREE.MeshStandardMaterial({ color: '#ff5a1f', emissive: '#ff4010', emissiveIntensity: 2.4 }));
  lava.rotation.x = -Math.PI / 2; lava.position.y = 0.15;
  for (const m of [cone, lava]) { m.castShadow = true; g.add(m); }
  return g;
}
function portalMesh() {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 8, 24), new THREE.MeshStandardMaterial({ color: '#b07cff', emissive: '#8a4dff', emissiveIntensity: 1.8 }));
  ring.position.y = 0.075; ring.castShadow = true;
  const veil = new THREE.Mesh(new THREE.CircleGeometry(0.055, 20), new THREE.MeshBasicMaterial({ color: '#d9c2ff', transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
  veil.position.y = 0.075;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.015, 10), M('#7d7468')); base.position.y = 0.007;
  g.add(ring, veil, base);
  return g;
}
function cathedralMesh() {
  const g = new THREE.Group(), stone = M('#d8c7a2'), roof = M('#5d5a66');
  const nave = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.24), stone); nave.position.set(0, 0.045, 0.02);
  const nr = new THREE.Mesh(GABLE, roof); nr.scale.set(0.1, 0.06, 0.25); nr.position.set(0, 0.09, 0.02);
  const tr = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.075, 0.07), stone); tr.position.set(0, 0.0375, 0.04);
  const trr = new THREE.Mesh(GABLE, roof); trr.scale.set(0.08, 0.05, 0.25); trr.rotation.y = Math.PI / 2; trr.position.set(0, 0.075, 0.04);
  const parts = [nave, nr, tr, trr];
  for (const x of [-0.035, 0.035]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.17, 0.04), stone); t.position.set(x, 0.085, -0.1);
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 4), roof); sp.position.set(x, 0.215, -0.1); sp.rotation.y = Math.PI / 4;
    parts.push(t, sp);
  }
  const rose = new THREE.Mesh(new THREE.CircleGeometry(0.018, 12), M('#3a6fb3')); rose.position.set(0, 0.075, -0.121); rose.rotation.y = Math.PI; parts.push(rose);
  for (const m of parts) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
  return g;
}
function marketMesh() {
  const g = new THREE.Group();
  for (const [dx, dz, c] of [[-0.03, -0.02, '#c8372d'], [0.035, 0.01, '#2f63c4'], [-0.01, 0.04, '#e2a521']]) {
    const tent = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.04, 8), M(c)); tent.position.set(dx, 0.05, dz);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.03, 5), M('#5a3a20')); pole.position.set(dx, 0.015, dz);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.02), M('#8a5a32')); box.position.set(dx + 0.012, 0.006, dz + 0.01);
    for (const m of [tent, pole, box]) { m.castShadow = true; g.add(m); }
  }
  return g;
}
const GOOD_STYLE = { vino: ['#efdcf2', '#6b2a6e'], trigo: ['#f6e3a1', '#a7791c'], tela: ['#d7e6f5', '#2f5f9e'] };
function drawGood(g, kind, x, y, r) {
  const [bg, fg] = GOOD_STYLE[kind] || ['#eee', '#555'];
  g.save(); g.translate(x, y);
  g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(3, 4, r, 0, 7); g.fill();
  g.fillStyle = bg; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
  g.lineWidth = 3; g.strokeStyle = '#3d2b18'; g.stroke();
  g.fillStyle = fg; g.strokeStyle = fg; g.lineWidth = 3; g.lineCap = 'round';
  if (kind === 'vino') { // racimo de uvas
    for (const [a, b] of [[-0.3, -0.3], [0, -0.3], [0.3, -0.3], [-0.15, -0.02], [0.15, -0.02], [0, 0.26]]) { g.beginPath(); g.arc(a * r, b * r, r * 0.17, 0, 7); g.fill(); }
    g.beginPath(); g.moveTo(0, -r * 0.48); g.lineTo(r * 0.12, -r * 0.7); g.stroke();
  } else if (kind === 'trigo') { // espiga
    g.beginPath(); g.moveTo(0, r * 0.65); g.lineTo(0, -r * 0.6); g.stroke();
    for (let k = 0; k < 4; k++) { const y0 = -r * 0.45 + k * r * 0.25; for (const sx of [-1, 1]) { g.beginPath(); g.ellipse(sx * r * 0.14, y0, r * 0.1, r * 0.17, sx * 0.5, 0, 7); g.fill(); } }
  } else { // rollo de tela
    g.fillRect(-r * 0.5, -r * 0.35, r, r * 0.7);
    g.fillStyle = bg; for (let k = -1; k <= 1; k++) g.fillRect(-r * 0.5, k * r * 0.2 - r * 0.03, r, r * 0.06);
  }
  g.restore();
}

// ============ props instanciados (casas, árboles) ============
const MAXH = 6000, MAXT = 2500;
function inst(geo, mat, n) { const m = new THREE.InstancedMesh(geo, mat, n); m.count = 0; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; board.add(m); return m; }
const houseMesh = inst(boxGeo, new THREE.MeshStandardMaterial({ color: '#fff', roughness: 0.85 }), MAXH);
const roofMesh = inst(GABLE, new THREE.MeshStandardMaterial({ color: '#fff', roughness: 0.7 }), MAXH);
const WALL_H = 0.065, WALL_T = 0.03;
const wallGeo = (() => { // tramo de muralla de largo 1 con dos almenas arriba
  const parts = [new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)];
  for (const x of [-0.25, 0.25]) parts.push(new THREE.BoxGeometry(0.26, 0.28, 1).translate(x, 1.14, 0));
  return mergeGeometries(parts.map(g => g.toNonIndexed()));
})();
const towerGeo = new THREE.CylinderGeometry(1, 1.08, 1, 10); towerGeo.translate(0, 0.5, 0);
const towerRoofGeo = new THREE.ConeGeometry(1.25, 1, 10); towerRoofGeo.translate(0, 0.5, 0);
const MAXW = 9000, MAXTW = 2000, MAXWIN = 9000, MAXLAMP = 600;
// luz de la ciudad: ventanas que brillan (más de 1 → las toma el bloom), faroles con farol encendido
const winMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.55, 0.55) });
const winGeo = new THREE.PlaneGeometry(1, 1);
const lampPostGeo = (() => { const a = new THREE.CylinderGeometry(0.004, 0.006, 0.1, 6).translate(0, 0.05, 0), b = new THREE.BoxGeometry(0.03, 0.006, 0.006).translate(0.012, 0.098, 0); return mergeGeometries([a.toNonIndexed(), b.toNonIndexed()]); })();
const lampHeadGeo = new THREE.BoxGeometry(0.016, 0.02, 0.016).translate(0.026, 0.085, 0);
const lampHeadMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.0, 0.7) });
const winMesh = inst(winGeo, winMat, MAXWIN); winMesh.castShadow = false; winMesh.receiveShadow = false;
const lampPost = inst(lampPostGeo, new THREE.MeshStandardMaterial({ color: '#2a2420', roughness: 0.6, metalness: 0.4 }), MAXLAMP);
const lampHead = inst(lampHeadGeo, lampHeadMat, MAXLAMP); lampHead.castShadow = false;
// unas pocas luces de verdad sobre las ciudades más grandes cerca del centro
const cityLights = Array.from({ length: 6 }, () => { const l = new THREE.PointLight(0xffa24a, 0, 2.6, 2); board.add(l); return l; });
const wallMesh = inst(wallGeo, new THREE.MeshStandardMaterial({ color: '#cbb894', roughness: 0.95 }), MAXW);
const towerMesh = inst(towerGeo, new THREE.MeshStandardMaterial({ color: '#c2ad86', roughness: 0.95 }), MAXTW);
const towerRoofMesh = inst(towerRoofGeo, new THREE.MeshStandardMaterial({ color: '#9c3a26', roughness: 0.75 }), MAXTW);
const trunkGeo = new THREE.CylinderGeometry(0.12, 0.16, 1, 6); trunkGeo.translate(0, 0.5, 0);
const crownGeo = new THREE.IcosahedronGeometry(1, 0);
const pineGeo = new THREE.ConeGeometry(0.8, 2.2, 7); pineGeo.translate(0, 1.1, 0);
const trunkMesh = inst(trunkGeo, M('#5b3b22'), MAXT);
const crownMesh = inst(crownGeo, new THREE.MeshStandardMaterial({ color: '#fff', roughness: 0.9, flatShading: true }), MAXT);
const pineMesh = inst(pineGeo, new THREE.MeshStandardMaterial({ color: '#fff', roughness: 0.9, flatShading: true }), MAXT);

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);
// fichas apoyadas: todas las bases en una sola llamada y las caras de arriba agrupadas por tipo
const tileBodyGeo = new THREE.BoxGeometry(0.985, TOP, 0.985); tileBodyGeo.translate(0, TOP / 2 - 0.0008, 0);
const tileTopGeo = new THREE.PlaneGeometry(0.985, 0.985); tileTopGeo.rotateX(-Math.PI / 2); tileTopGeo.translate(0, TOP, 0);
const tileBodies = new THREE.InstancedMesh(tileBodyGeo, [sideMat, sideMat, noTopMat, bottomMat, sideMat, sideMat], 200); tileBodies.count = 0; tileBodies.castShadow = tileBodies.receiveShadow = true; board.add(tileBodies);
const tileTops = {}, tileWater = {};
function rebuildTiles() {
  const byType = {};
  let n = 0;
  for (const k in state.board) {
    const tl = state.board[k];
    _q.setFromAxisAngle(UP, -tl.rot * Math.PI / 2);
    _m.compose(_v.set(tl.x, 0, tl.y), _q, _s.set(1, 1, 1));
    if (n < 200) tileBodies.setMatrixAt(n++, _m);
    (byType[tl.id] ||= []).push(_m.clone());
    if (tileObjs[k]?.userData.body) tileObjs[k].userData.body.visible = false;
  }
  tileBodies.count = n; tileBodies.instanceMatrix.needsUpdate = true; tileBodies.computeBoundingSphere();
  for (const id in tileTops) if (!byType[id]) tileTops[id].count = 0;
  for (const id in tileWater) if (!byType[id]) tileWater[id].count = 0;
  for (const id in byType) {
    const info = tileInfo(id);
    let im = tileTops[id];
    if (!im) {
      im = tileTops[id] = new THREE.InstancedMesh(info.topGeo, info.topMat, 16);
      im.receiveShadow = true; im.castShadow = !!info.terrain.mountain; board.add(im);
    }
    byType[id].forEach((m, i) => im.setMatrixAt(i, m));
    im.count = byType[id].length; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
    if (info.waterGeo) {
      let wm = tileWater[id];
      if (!wm) { wm = tileWater[id] = new THREE.InstancedMesh(info.waterGeo, info.waterMat, 16); wm.renderOrder = 2; board.add(wm); }
      byType[id].forEach((m, i) => wm.setMatrixAt(i, m));
      wm.count = byType[id].length; wm.instanceMatrix.needsUpdate = true; wm.computeBoundingSphere();
    }
  }
}
function rebuildProps() {
  rebuildTiles();
  let h = 0, t = 0, c = 0, p = 0, w = 0, tw = 0, wn = 0, lp = 0;
  const cityCand = [];
  for (const k in state.board) {
    const tl = state.board[k], info = tileInfo(tl.id), yaw = -tl.rot * Math.PI / 2;
    const toW = (x, y) => { const r = rotPt([x, y], tl.rot); return [tl.x + r[0] - 0.5, tl.y + r[1] - 0.5]; };
    for (const ws of info.wallSegs) {
      if (w >= MAXW) break;
      const [wx, wz] = toW(ws.x, ws.y);
      _q.setFromAxisAngle(UP, ws.a + yaw + Math.PI / 2);
      _m.compose(_v.set(wx, TOP, wz), _q, _s.set(ws.len, WALL_H, WALL_T)); wallMesh.setMatrixAt(w++, _m);
    }
    for (const to of info.towers) {
      if (tw >= MAXTW) break;
      const [wx, wz] = toW(to.x, to.y), r = to.big ? 0.034 : 0.026, hh = to.big ? 0.13 : 0.095;
      _q.identity();
      _m.compose(_v.set(wx, TOP, wz), _q, _s.set(r, hh, r)); towerMesh.setMatrixAt(tw, _m);
      _m.compose(_v.set(wx, TOP + hh, wz), _q, _s.set(r, r * 1.9, r)); towerRoofMesh.setMatrixAt(tw++, _m);
    }
    for (const hs of info.houses) {
      if (h >= MAXH) break;
      const [wx, wz] = toW(hs.x, hs.y);
      _q.setFromAxisAngle(UP, hs.a + yaw);
      _m.compose(_v.set(wx, TOP, wz), _q, _s.set(hs.w, hs.h, hs.d)); houseMesh.setMatrixAt(h, _m); houseMesh.setColorAt(h, _c.set(hs.wall));
      _m.compose(_v.set(wx, TOP + hs.h, wz), _q, _s.set(hs.w * 1.18, hs.w * 1.1, hs.d * 1.12)); roofMesh.setMatrixAt(h, _m); roofMesh.setColorAt(h, _c.set(hs.roof));
      // ventanas encendidas: adelante siempre, atrás en la mitad de las casas
      for (const side of (h % 2 ? [1, -1] : [1])) {
        if (wn >= MAXWIN) break;
        _v2.set(0, 0, side * (hs.d / 2 + 0.002)).applyQuaternion(_q);
        const qq = side < 0 ? _q.clone().multiply(_lq2.setFromAxisAngle(UP, Math.PI)) : _q;
        _m.compose(_v.set(wx + _v2.x, TOP + hs.h * 0.5, wz + _v2.z), qq, _s.set(hs.w * 0.3, Math.min(hs.h * 0.32, 0.022), 1)); winMesh.setMatrixAt(wn++, _m);
      }
      h++;
    }
    if (info.houses.length >= 6) { let cx = 0, cz = 0; for (const hs of info.houses) { const [a, b] = toW(hs.x, hs.y); cx += a; cz += b; } cityCand.push([cx / info.houses.length, cz / info.houses.length]); }
    // faroles a la orilla de los caminos (uno cada tanto, siempre igual para cada ficha)
    info.roadLines.forEach((L, li) => {
      if (lp >= MAXLAMP || ((tl.x * 7 + tl.y * 13 + li * 5) & 3) === 3 || L.length < 3) return;
      const i0 = Math.floor(L.length / 2), a = L[i0], b2 = L[i0 + 1] || L[i0 - 1];
      const dx = b2[0] - a[0], dy = b2[1] - a[1], dl = Math.hypot(dx, dy) || 1, ox = -dy / dl * 0.07, oy = dx / dl * 0.07;
      const [lx, lz] = toW(a[0] + ox, a[1] + oy);
      _q.setFromAxisAngle(UP, Math.atan2(-(dy), dx) + yaw + Math.PI / 2);
      _m.compose(_v.set(lx, TOP + info.h(a[0] + ox, a[1] + oy), lz), _q, _s.set(1, 1, 1)); lampPost.setMatrixAt(lp, _m); lampHead.setMatrixAt(lp++, _m);
    });
    for (const tr of info.trees) {
      if (t >= MAXT) break;
      const [wx, wz] = toW(tr.x, tr.y), s = tr.s;
      _q.identity();
      const gy = TOP + info.h(tr.x, tr.y);
      _m.compose(_v.set(wx, gy, wz), _q, _s.set(s * 0.6, s * 1.2, s * 0.6)); trunkMesh.setMatrixAt(t++, _m);
      if (tr.pine) { _m.compose(_v.set(wx, gy + s * 0.6, wz), _q, _s.set(s, s, s)); pineMesh.setMatrixAt(p, _m); pineMesh.setColorAt(p++, _c.set(tr.c).offsetHSL(0, 0, -0.06)); }
      else { _q.setFromAxisAngle(UP, tr.x * 20); _m.compose(_v.set(wx, gy + s * 1.9, wz), _q, _s.set(s * 1.1, s * 1.2, s * 1.1)); crownMesh.setMatrixAt(c, _m); crownMesh.setColorAt(c++, _c.set(tr.c)); }
    }
  }
  syncLife();
  houseMesh.count = roofMesh.count = h; trunkMesh.count = t; crownMesh.count = c; pineMesh.count = p;
  wallMesh.count = w; towerMesh.count = towerRoofMesh.count = tw; winMesh.count = wn; lampPost.count = lampHead.count = lp;
  // luces de verdad sobre las 6 ciudades más cerca del centro del mapa
  const bc = boardCenter ? toBoard(boardCenter().clone()) : new THREE.Vector3();
  cityCand.sort((a, b) => Math.hypot(a[0] - bc.x, a[1] - bc.z) - Math.hypot(b[0] - bc.x, b[1] - bc.z));
  cityLights.forEach((l, i) => { const cc = cityCand[i]; l.intensity = cc ? 1.6 : 0; if (cc) l.position.set(cc[0], TOP + 0.3, cc[1]); });
  for (const m of [houseMesh, roofMesh, trunkMesh, crownMesh, pineMesh, wallMesh, towerMesh, towerRoofMesh, winMesh, lampPost, lampHead]) {
    m.instanceMatrix.needsUpdate = true; m.frustumCulled = true; m.computeBoundingSphere();
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}

// ============ seguidores ============
// Silueta clásica de seguidor de madera: cabeza redonda, brazos abiertos, piernas separadas.
function meepleShape() {
  const m = new THREE.Shape();
  m.moveTo(-0.1, 0);
  m.lineTo(-0.38, 0); m.quadraticCurveTo(-0.47, 0, -0.43, 0.08);
  m.lineTo(-0.25, 0.42); m.lineTo(-0.43, 0.49);
  m.quadraticCurveTo(-0.54, 0.53, -0.51, 0.6); m.quadraticCurveTo(-0.48, 0.66, -0.37, 0.66);
  m.lineTo(-0.15, 0.67);
  m.quadraticCurveTo(-0.25, 0.72, -0.25, 0.82); m.quadraticCurveTo(-0.25, 1, 0, 1);
  m.quadraticCurveTo(0.25, 1, 0.25, 0.82); m.quadraticCurveTo(0.25, 0.72, 0.15, 0.67);
  m.lineTo(0.37, 0.66); m.quadraticCurveTo(0.48, 0.66, 0.51, 0.6); m.quadraticCurveTo(0.54, 0.53, 0.43, 0.49);
  m.lineTo(0.25, 0.42); m.lineTo(0.43, 0.08); m.quadraticCurveTo(0.47, 0, 0.38, 0);
  m.lineTo(0.1, 0); m.quadraticCurveTo(0, 0.34, -0.1, 0);
  return m;
}
const MEEPLE_H = 0.22, MEEPLE_D = 0.5; // alto en unidades de ficha; espesor relativo al alto
const meepleGeo = (() => {
  const g = new THREE.ExtrudeGeometry(meepleShape(), { depth: MEEPLE_D - 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.035, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0.035, -(MEEPLE_D - 0.08) / 2);
  g.scale(MEEPLE_H, MEEPLE_H, MEEPLE_H);
  g.computeVertexNormals();
  return g;
})();
// veta de madera en gris claro: el color del jugador la tiñe
const woodTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), rnd = mulberry(7);
  g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 70; i++) {
    const x0 = rnd() * 256, w = 0.6 + rnd() * 2.2, amp = 2 + rnd() * 6, f = 0.01 + rnd() * 0.03, ph = rnd() * 6;
    g.strokeStyle = `rgba(60,40,20,${0.05 + rnd() * 0.12})`; g.lineWidth = w; g.beginPath();
    for (let y = 0; y <= 256; y += 8) { const x = x0 + Math.sin(y * f + ph) * amp; y ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
})();
// abad: túnica con capucha en punta
const abbotGeo = (() => {
  const m = new THREE.Shape();
  m.moveTo(-0.4, 0); m.lineTo(0.4, 0); m.quadraticCurveTo(0.34, 0.35, 0.27, 0.6); m.quadraticCurveTo(0.25, 0.69, 0.2, 0.73);
  m.quadraticCurveTo(0.29, 0.92, 0.12, 1.08); m.lineTo(0, 1.22); m.lineTo(-0.12, 1.08); m.quadraticCurveTo(-0.29, 0.92, -0.2, 0.73);
  m.quadraticCurveTo(-0.25, 0.69, -0.27, 0.6); m.quadraticCurveTo(-0.34, 0.35, -0.4, 0);
  const g = new THREE.ExtrudeGeometry(m, { depth: MEEPLE_D - 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.035, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0.035, -(MEEPLE_D - 0.08) / 2); g.scale(MEEPLE_H, MEEPLE_H, MEEPLE_H); g.computeVertexNormals();
  return g;
})();
// cerdo: cuerpo, cabeza, hocico, orejas y patas
const pigGeo = (() => {
  const P = [];
  const add = (geo, x, y, z, sx = 1, sy = 1, sz = 1) => { geo.scale(sx, sy, sz); geo.translate(x, y, z); P.push(geo.toNonIndexed()); };
  add(new THREE.SphereGeometry(1, 14, 10), 0, 0.075, 0, 0.065, 0.05, 0.095);
  add(new THREE.SphereGeometry(1, 12, 8), 0, 0.095, 0.085, 0.042, 0.04, 0.04);
  add(new THREE.CylinderGeometry(0.018, 0.02, 0.025, 10).rotateX(Math.PI / 2), 0, 0.09, 0.128);
  for (const sx of [-1, 1]) add(new THREE.ConeGeometry(0.014, 0.03, 6), sx * 0.026, 0.135, 0.08);
  for (const [x, z] of [[-0.035, -0.05], [0.035, -0.05], [-0.035, 0.05], [0.035, 0.05]]) add(new THREE.CylinderGeometry(0.012, 0.012, 0.04, 6), x, 0.02, z);
  add(new THREE.TorusGeometry(0.012, 0.004, 5, 10, Math.PI * 1.5), 0, 0.09, -0.1);
  return mergeGeometries(P);
})();
// alcalde (sombrero), carreta y granero
const mayorHatGeo = (() => { const a = new THREE.CylinderGeometry(0.05, 0.05, 0.006, 16).translate(0, MEEPLE_H + 0.005, 0), b = new THREE.CylinderGeometry(0.03, 0.032, 0.06, 16).translate(0, MEEPLE_H + 0.035, 0); return mergeGeometries([a.toNonIndexed(), b.toNonIndexed()]); })();
const wagonGeo = (() => { const P = [new THREE.BoxGeometry(0.16, 0.05, 0.1).translate(0, 0.065, 0), new THREE.BoxGeometry(0.16, 0.035, 0.008).translate(0, 0.1, 0.046), new THREE.BoxGeometry(0.16, 0.035, 0.008).translate(0, 0.1, -0.046), new THREE.BoxGeometry(0.1, 0.008, 0.008).translate(0.12, 0.05, 0)]; return mergeGeometries(P.map(g => g.toNonIndexed())); })();
const wheelsGeo = (() => { const P = []; for (const x of [-0.055, 0.055]) for (const z of [-0.058, 0.058]) P.push(new THREE.CylinderGeometry(0.032, 0.032, 0.012, 12).rotateX(Math.PI / 2).translate(x, 0.032, z).toNonIndexed()); return mergeGeometries(P); })();
const barnGeo = (() => { const P = [new THREE.BoxGeometry(0.17, 0.09, 0.12).translate(0, 0.045, 0)]; return mergeGeometries(P.map(g => g.toNonIndexed())); })();
const barnRoofGeo = (() => { const g = GABLE.clone(); g.scale(0.2, 0.08, 0.14); g.translate(0, 0.09, 0); return g; })();
const ROLE = { road: 'Ladrón', city: 'Caballero', monastery: 'Monje', field: 'Granjero', garden: 'Abad' };
const KIND_NAME = { normal: 'Seguidor', big: 'Seguidor grande', abbot: 'Abad', mayor: 'Alcalde', wagon: 'Carreta', builder: 'Constructor', pig: 'Cerdo', barn: 'Granero', princess: 'Princesa', fairy: 'Hada' };
function makePawn(color, opts = {}) {
  const outer = new THREE.Group(), inner = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, map: woodTex, roughness: 0.7, metalness: 0, transparent: !!opts.ghost, opacity: opts.ghost ? 0.55 : 1 });
  const kind = opts.kind || (opts.big ? 'big' : 'normal');
  const geo = kind === 'abbot' ? abbotGeo : kind === 'pig' ? pigGeo : kind === 'wagon' ? wagonGeo : kind === 'barn' ? barnGeo : meepleGeo;
  const m = new THREE.Mesh(geo, mat); m.castShadow = !opts.ghost; m.receiveShadow = true;
  if (kind === 'pig') mat.map = null;
  if (kind === 'mayor') { // alcalde: sombrero de copa oscuro
    const hm = new THREE.MeshStandardMaterial({ color: '#2b2420', roughness: 0.6, transparent: !!opts.ghost, opacity: opts.ghost ? 0.55 : 1 });
    const hat = new THREE.Mesh(mayorHatGeo, hm); hat.castShadow = !opts.ghost; inner.add(hat);
  }
  if (kind === 'wagon' || kind === 'barn') { // ruedas o techo en madera oscura
    const dm = new THREE.MeshStandardMaterial({ color: kind === 'wagon' ? '#4a3220' : '#6d3a24', roughness: 0.8, transparent: !!opts.ghost, opacity: opts.ghost ? 0.55 : 1 });
    const dd = new THREE.Mesh(kind === 'wagon' ? wheelsGeo : barnRoofGeo, dm); dd.castShadow = !opts.ghost; inner.add(dd);
  }
  if (kind === 'builder') m.scale.set(0.8, 1.12, 0.9);
  if (opts.farmer) { // el granjero va acostado boca arriba, como en el juego de mesa
    m.rotation.x = -Math.PI / 2; m.position.set(0, MEEPLE_H * MEEPLE_D / 2, MEEPLE_H / 2);
  }
  inner.add(m);
  inner.scale.setScalar(kind === 'big' ? 1.4 : kind === 'pig' ? 1.15 : 1);
  outer.add(inner);
  outer.userData.mat = mat;
  return outer;
}
// dragón: cuerpo, cuello, cabeza, cola y alas
const dragon3d = (() => {
  const g = new THREE.Group();
  const scale = STD('#8e1f16', { roughness: 0.45, metalness: 0.15 }), dark = STD('#4a0f0a', { roughness: 0.6 }), belly = STD('#d4a24a', { roughness: 0.55 }), horn = STD('#e8dcc0', { roughness: 0.4 });
  const memb = new THREE.MeshStandardMaterial({ color: '#6e1712', roughness: 0.7, side: THREE.DoubleSide, transparent: true, opacity: 0.94 });
  const add = (m, ...p) => { m.position.set(...p); m.castShadow = true; g.add(m); return m; };
  // cuerpo y panza
  const body = add(new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), scale), 0, 0, 0); body.scale.set(0.085, 0.072, 0.15);
  const bel = add(new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.45), belly), 0, -0.004, 0.005); bel.scale.set(0.078, 0.07, 0.14);
  // cuello curvo hecho de esferas y cabeza
  const neck = [[0, 0.04, 0.12, 0.045], [0, 0.075, 0.16, 0.038], [0, 0.11, 0.185, 0.033], [0, 0.14, 0.2, 0.03]];
  for (const [x, y, z, r] of neck) add(new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), scale), x, y, z);
  const head = add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 0.075), scale), 0, 0.16, 0.235); head.rotation.x = 0.25;
  const snout = add(new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.028, 0.055), scale), 0, 0.148, 0.285); snout.rotation.x = 0.3;
  const jaw = add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.012, 0.06), dark), 0, 0.128, 0.275); jaw.rotation.x = 0.45;
  for (const sd of [-1, 1]) {
    add(new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 6), STD('#ffd23c', { emissive: '#ffb000', emissiveIntensity: 2 })), sd * 0.022, 0.172, 0.262);
    const h1 = add(new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.05, 8), horn), sd * 0.02, 0.19, 0.215); h1.rotation.x = -0.9; h1.rotation.z = -sd * 0.3;
    const nost = add(new THREE.Mesh(new THREE.SphereGeometry(0.004, 6, 4), dark), sd * 0.01, 0.158, 0.312); void nost;
  }
  // púas del lomo
  for (let k = 0; k < 7; k++) { const sp = add(new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.03, 6), dark), 0, 0.065 - k * 0.004, 0.11 - k * 0.045); sp.rotation.x = -0.4; }
  // cola que se afina, con punta de flecha
  const tailPts = [[0, 0.01, -0.13, 0.04], [0, 0.0, -0.18, 0.032], [0, -0.01, -0.23, 0.025], [0.01, -0.015, -0.28, 0.018], [0.025, -0.015, -0.32, 0.012]];
  for (const [x, y, z, r] of tailPts) add(new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), scale), x, y, z);
  const spade = add(new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.04, 4), dark), 0.035, -0.015, -0.355); spade.rotation.x = -Math.PI / 2; spade.scale.set(1, 1, 0.3);
  // cuatro patas con garras
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const leg = add(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.07, 8), scale), sx * 0.055, -0.055, sz * 0.07); leg.rotation.x = sz * 0.3;
    for (let c = -1; c <= 1; c++) { const cl = add(new THREE.Mesh(new THREE.ConeGeometry(0.004, 0.018, 5), horn), sx * 0.055 + c * 0.007, -0.09, sz * 0.07 + 0.016); cl.rotation.x = Math.PI / 2; }
  }
  // alas con membrana y dedos
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0); wingShape.lineTo(0.34, 0.1); wingShape.quadraticCurveTo(0.3, 0.02, 0.27, -0.02); wingShape.quadraticCurveTo(0.22, 0.0, 0.2, -0.07);
  wingShape.quadraticCurveTo(0.15, -0.04, 0.12, -0.1); wingShape.quadraticCurveTo(0.07, -0.05, 0, -0.08); wingShape.lineTo(0, 0);
  const wingGeo2 = new THREE.ShapeGeometry(wingShape, 10); wingGeo2.rotateX(-Math.PI / 2);
  const mkWing = sd => {
    const w = new THREE.Group(), mm = new THREE.Mesh(wingGeo2, memb); mm.castShadow = true; w.add(mm);
    for (const [x, z] of [[0.34, -0.1], [0.27, 0.02], [0.2, 0.07], [0.12, 0.1]]) { const len = Math.hypot(x, z); const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.005, len, 5), dark); bone.position.set(x / 2, 0.002, z / 2); bone.rotation.z = Math.PI / 2; bone.rotation.y = Math.atan2(-z, x); w.add(bone); }
    w.scale.x = sd; w.position.set(sd * 0.04, 0.05, 0.03); g.add(w); return w;
  };
  const wl = mkWing(1), wr = mkWing(-1);
  g.userData = { wl, wr }; g.visible = false; g.scale.setScalar(1.6);
  return g;
})();
board.add(dragon3d);
// hada: figurita con vestido, alas de mariposa que brillan, varita con estrella y chispitas alrededor
const fairy3d = (() => {
  const g = new THREE.Group(), body = new THREE.Group();
  const skin = STD('#f4d6c0', { roughness: 0.5 }), dress = STD('#7fe0b0', { emissive: '#2a8a5a', emissiveIntensity: 0.6, roughness: 0.4 });
  const dr = new THREE.Mesh(lathe([[0, 0], [0.024, 0.002], [0.016, 0.03], [0.009, 0.05], [0, 0.052]], 16), dress);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, 0.02, 10), dress); torso.position.y = 0.058;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.011, 14, 10), skin); head.position.y = 0.078;
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), STD('#f6d36b', { roughness: 0.6 })); hair.position.y = 0.079; hair.rotation.x = -0.35;
  const bun = new THREE.Mesh(new THREE.SphereGeometry(0.006, 10, 8), STD('#f6d36b')); bun.position.set(0, 0.086, -0.01);
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.002, 0.02, 6), skin); legs.position.y = -0.008;
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.026, 6), skin); arm.position.set(0.013, 0.058, 0.006); arm.rotation.z = -1.0;
  const wand = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.03, 5), STD('#fff7d6')); wand.position.set(0.03, 0.07, 0.008); wand.rotation.z = -0.5;
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.006), new THREE.MeshStandardMaterial({ color: '#fff3a0', emissive: '#ffe066', emissiveIntensity: 3 })); star.position.set(0.038, 0.084, 0.008);
  body.add(dr, torso, head, hair, bun, legs, arm, wand, star);
  // alas de mariposa: dos de cada lado, translúcidas e iridiscentes
  const wingTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const q = c.getContext('2d');
    const gr = q.createRadialGradient(10, 32, 2, 10, 32, 60); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.4, 'rgba(160,255,220,.75)'); gr.addColorStop(0.8, 'rgba(190,150,255,.55)'); gr.addColorStop(1, 'rgba(190,150,255,0)');
    q.fillStyle = gr; q.fillRect(0, 0, 64, 64);
    q.strokeStyle = 'rgba(255,255,255,.7)'; q.lineWidth = 1.2; for (let k = 0; k < 4; k++) { q.beginPath(); q.moveTo(4, 32); q.quadraticCurveTo(30, 32 + (k - 1.5) * 10, 60, 32 + (k - 1.5) * 22); q.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const wmat = new THREE.MeshBasicMaterial({ map: wingTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const wingGeo = (w, h, dy) => { const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.bezierCurveTo(w * 0.3, h * 0.9, w, h, w, h * 0.3); sh.bezierCurveTo(w, -h * 0.1, w * 0.4, -h * 0.05, 0, 0); const gg = new THREE.ShapeGeometry(sh, 12); gg.translate(0, dy, 0); const uv = gg.attributes.uv, pa = gg.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, pa.getX(i) / w, 0.5 + pa.getY(i) / (h * 2)); return gg; };
  const upper = wingGeo(0.05, 0.045, 0.005), lower = wingGeo(0.035, -0.03, -0.002);
  const mkSide = sd => { const w = new THREE.Group(); for (const gg of [upper, lower]) w.add(new THREE.Mesh(gg, wmat)); w.scale.x = sd; w.position.set(0, 0.062, -0.006); body.add(w); return w; };
  const wl = mkSide(1), wr = mkSide(-1);
  // aura y chispitas
  const auraTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const q = c.getContext('2d'); const gr = q.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(200,255,230,.9)'); gr.addColorStop(0.35, 'rgba(140,255,200,.35)'); gr.addColorStop(1, 'rgba(140,255,200,0)'); q.fillStyle = gr; q.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); aura.scale.setScalar(0.16); aura.position.y = 0.06;
  const sparks = [];
  for (let k = 0; k < 10; k++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTex, color: k % 2 ? '#fff3a0' : '#b9ffe0', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); sp.scale.setScalar(0.018); sp.userData = { ph: k * 0.63, r: 0.035 + (k % 3) * 0.015, sp: 1.2 + (k % 4) * 0.35 }; g.add(sp); sparks.push(sp); }
  body.add(aura); g.add(body);
  g.traverse(m => { if (m.isMesh && m.material !== wmat) m.castShadow = true; });
  g.userData = { wl, wr, body, sparks }; g.visible = false; g.scale.setScalar(2.2);
  return g;
})();
board.add(fairy3d);
const _dTarget = new THREE.Vector3();
function updateCreatures(dt, time) {
  const d = state?.dragon;
  dragon3d.visible = !!d;
  if (d) {
    _dTarget.set(d.x, 0.32 + Math.sin(time * 1.6) * 0.04, d.y);
    if (dragon3d.position.lengthSq() === 0 || dragon3d.userData.jump) { dragon3d.position.copy(_dTarget); dragon3d.userData.jump = false; }
    const dir = _dTarget.clone().sub(dragon3d.position); dir.y = 0;
    if (dir.lengthSq() > 0.0004) dragon3d.rotation.y = Math.atan2(dir.x, dir.z);
    dragon3d.position.lerp(_dTarget, Math.min(1, dt * 3));
    const f = Math.sin(time * 7) * 0.55;
    dragon3d.userData.wl.rotation.z = f; dragon3d.userData.wr.rotation.z = -f;
  }
  const fa = state?.fairy;
  fairy3d.visible = !!fa;
  if (fa) {
    const m = fa.id != null && state.meeples.find(q => q.id === fa.id);
    const base = m ? spotWorld(m.x, m.y, m.li) : new THREE.Vector3(fa.x, TOP, fa.y);
    const ax = base.x + Math.cos(time * 1.1) * 0.13, az = base.z + Math.sin(time * 1.1) * 0.13;
    fairy3d.position.set(ax, base.y + 0.16 + Math.sin(time * 2.1) * 0.03, az);
    fairy3d.rotation.y = -time * 1.1 + Math.PI; // mira hacia donde vuela
    fairy3d.userData.body.rotation.z = Math.sin(time * 2.1) * 0.12;
    const f = 0.35 + Math.sin(time * 18) * 0.55; fairy3d.userData.wl.rotation.y = -f; fairy3d.userData.wr.rotation.y = f;
    for (const sp of fairy3d.userData.sparks) { const u = sp.userData, an = time * u.sp + u.ph; sp.position.set(Math.cos(an) * u.r, 0.04 + Math.sin(an * 1.7) * 0.03, Math.sin(an) * u.r); sp.material.opacity = 0.4 + 0.6 * Math.abs(Math.sin(an * 2.3)); }
  }
}
// los seguidores miran hacia la silla de su dueño
function faceSeat(obj, pl) { const v = seats.viewOffset(pl, state.players.length, 1, 0); obj.rotation.y = Math.atan2(v.x, v.z); }
function spotWorld(x, y, li) {
  const tl = state.board[R.key(x, y)];
  const info = tileInfo(tl.id), c0 = info.spots[li], sp = rotPt(c0, tl.rot);
  return new THREE.Vector3(tl.x + sp[0] - 0.5, TOP + Math.max(0, info.h(c0[0], c0[1])), tl.y + sp[1] - 0.5);
}
// altura del suelo en un punto del tablero (coordenadas de ficha)
function groundAt(x, z) {
  const tl = state?.board[R.key(Math.round(x), Math.round(z))];
  if (!tl) return TOP;
  const c0 = rotPt([x - tl.x + 0.5, z - tl.y + 0.5], 4 - (tl.rot % 4));
  return TOP + tileInfo(tl.id).h(c0[0], c0[1]);
}

// ============ estado de la vista ============
let state = null;
let rotTurns = 0;
let hover = null;
let hoverOpt = null;
const legal = new Map();
const tileObjs = {}, meepleObjs = {};
// Flechita sobre cada figura puesta, del color de su jugador, para encontrarlas en el mapa (se ve a través de las casas)
const arrowGeo = (() => { const c = new THREE.ConeGeometry(0.05, 0.1, 20); c.rotateX(Math.PI); c.translate(0, 0.05, 0); return c; })();
const arrowRimGeo = (() => { const c = new THREE.ConeGeometry(0.064, 0.126, 20); c.rotateX(Math.PI); c.translate(0, 0.055, 0); return c; })();
const arrowRim = new THREE.MeshBasicMaterial({ color: '#1a120b', side: THREE.BackSide, depthTest: false, transparent: true, opacity: 0.85 });
const arrowMats = {};
let showArrows = localStorage.getItem('comarca.arrows') !== '0';
function pinArrow(color) {
  const mat = (arrowMats[color] ||= new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.25), depthTest: false, transparent: true, toneMapped: false }));
  const g = new THREE.Group(); g.position.y = 0.3; g.visible = showArrows;
  const rim = new THREE.Mesh(arrowRimGeo, arrowRim), cone = new THREE.Mesh(arrowGeo, mat);
  rim.renderOrder = 6; cone.renderOrder = 7; g.add(rim, cone);
  return g;
}
const _camB = new THREE.Vector3();
function animArrows(time) {
  toBoard(_camB.copy(camera.position));
  for (const id in meepleObjs) {
    const g = meepleObjs[id], ar = g.userData.arrow; if (!ar) continue;
    ar.visible = showArrows; if (!showArrows) continue;
    // de lejos se agranda un poco para que se siga viendo
    const d = _camB.distanceTo(g.position), k = THREE.MathUtils.clamp(d / 6, 0.8, 2.6);
    ar.scale.setScalar(k / (g.scale.x || 1));
    ar.position.y = (0.26 + 0.06 * k + Math.sin(time * 3 + g.userData.ph) * 0.02) / (g.scale.y || 1);
    ar.rotation.y = time * 1.5;
  }
}
const pops = [];
let pendingProps = false;
// figura elegida en el panel (seguidor, grande, abad, constructor o cerdo)
let pickKind = 'normal';
function availKinds() {
  const ks = new Set(); for (const sp of R.meepleSpots(state)) sp.kinds.forEach(k => ks.add(k));
  const out = R.KINDS.filter(k => ks.has(k));
  if (R.princessTargets(state).length) out.push('princess');
  if (R.fairyTargets(state).length) out.push('fairy');
  return out;
}
function selKind() { const ks = availKinds(); return ks.includes(pickKind) ? pickKind : ks[0] || 'normal'; }
let abbeyMode = false;
const markerRed = new THREE.MeshBasicMaterial({ color: '#ff7a55', transparent: true, opacity: 0.4, depthWrite: false });
const markerAbbey = new THREE.MeshBasicMaterial({ color: '#d9c2ff', transparent: true, opacity: 0.45, depthWrite: false });
// aro clickeable sobre una figura o lugar
function addOpt(pos, data, pawnOpts) {
  const grp = new THREE.Group(); grp.position.copy(pos);
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: data.color || '#fff6d8', transparent: true, opacity: 0.9, depthWrite: false }));
  ring.position.y = 0.003;
  const pawn = pawnOpts ? makePawn(pawnOpts.color, pawnOpts) : new THREE.Group();
  if (!pawnOpts) pawn.userData.mat = { opacity: 1 };
  else faceSeat(pawn, state.cur);
  const hit = new THREE.Mesh(hitGeo, hitMat); hit.userData = data;
  let icon = null;
  if (data.princess != null || data.fairy != null) { // apunta a una figura que ya está: aro grande y un ícono flotando encima
    ring.geometry = bigRingGeo; hit.scale.set(1.7, 1.3, 1.7);
    icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: targetIcon(data.princess != null ? 'princess' : 'fairy'), depthTest: false, transparent: true }));
    icon.scale.set(0.2, 0.2, 1); icon.position.y = 0.38; icon.renderOrder = 5;
    grp.add(icon);
  }
  grp.add(ring, pawn, hit); grp.userData = { li: data.li, key: data.key, pawn, ring, hit, icon };
  optGroup.add(grp);
}

const markerGroup = new THREE.Group(); board.add(markerGroup);
const markerMat = new THREE.MeshBasicMaterial({ color: '#ffe9a8', transparent: true, opacity: 0.25, depthWrite: false });
const markerGeo = new THREE.PlaneGeometry(0.92, 0.92); markerGeo.rotateX(-Math.PI / 2);
const optGroup = new THREE.Group(); board.add(optGroup);
const ringGeo = new THREE.RingGeometry(0.085, 0.105, 32); ringGeo.rotateX(-Math.PI / 2);
const bigRingGeo = new THREE.RingGeometry(0.13, 0.17, 40); bigRingGeo.rotateX(-Math.PI / 2);
const targetIcons = {};
function targetIcon(kind) { // corona dorada (princesa) o chispa verde (hada) para marcar a quién se elige
  if (targetIcons[kind]) return targetIcons[kind];
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
  g.fillStyle = 'rgba(20,14,6,.78)'; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill();
  g.lineWidth = 6; g.strokeStyle = kind === 'princess' ? '#ffd76b' : '#9dffc4'; g.stroke();
  if (kind === 'princess') {
    g.fillStyle = '#f1c232'; g.strokeStyle = '#6b4a10'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(26, 88); g.lineTo(26, 46); g.lineTo(45, 64); g.lineTo(64, 34); g.lineTo(83, 64); g.lineTo(102, 46); g.lineTo(102, 88); g.closePath(); g.fill(); g.stroke();
  } else {
    g.fillStyle = '#9dffc4';
    g.beginPath(); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, r = k % 2 ? 14 : 38; g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); } g.closePath(); g.fill();
  }
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
  return (targetIcons[kind] = tx);
}
const hitGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.4, 12); hitGeo.translate(0, 0.2, 0);
const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });

const ghost = new THREE.Group(); ghost.visible = false; board.add(ghost);
let ghostTop = null, ghostId = null;
const ghostSide = new THREE.MeshStandardMaterial({ color: '#557a32', transparent: true, opacity: 0.8 });
function setGhostTile(id) {
  if (ghostId === id) return;
  ghost.clear(); ghostId = id;
  if (!id) return;
  const info = tileInfo(id);
  ghostTop = new THREE.MeshStandardMaterial({ map: info.tex, transparent: true, opacity: 0.92, roughness: 0.9 });
  const mesh = new THREE.Mesh(tileGeo, [ghostSide, ghostSide, noTopMat, ghostSide, ghostSide, ghostSide]);
  ghost.add(mesh, new THREE.Mesh(info.topGeo, ghostTop));
  if (info.waterGeo) ghost.add(new THREE.Mesh(info.waterGeo, info.waterMat));
  info.extras(ghost);
  addPropMeshes(ghost, info);
}

const lastPlacedOutline = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1.0, TOP + 0.01, 1.0)),
  new THREE.LineBasicMaterial({ color: '#ffe9a8', transparent: true, opacity: 0.9 }));
lastPlacedOutline.visible = false; board.add(lastPlacedOutline);

function makeTile(t) {
  const info = tileInfo(t.id), g = new THREE.Group();
  // esta malla individual solo se ve mientras la ficha viaja en la mano; apoyada, la dibujan las instancias
  const mesh = new THREE.Group();
  const body = new THREE.Mesh(tileGeo, [sideMat, sideMat, noTopMat, bottomMat, sideMat, sideMat]); body.castShadow = true;
  const top = new THREE.Mesh(info.topGeo, info.topMat); top.receiveShadow = true; top.castShadow = true;
  mesh.add(body, top); if (info.waterGeo) mesh.add(new THREE.Mesh(info.waterGeo, info.waterMat));
  g.add(mesh); g.userData.body = mesh; info.extras(g); mergeStatic(g, [mesh]);
  g.position.set(t.x, 0, t.y); g.rotation.y = -t.rot * Math.PI / 2;
  return g;
}

function clearScene() {
  for (const k in tileObjs) { board.remove(tileObjs[k]); delete tileObjs[k]; }
  for (const k in meepleObjs) { board.remove(meepleObjs[k]); delete meepleObjs[k]; }
  hands.clear();
  for (const p of pops) p.el.remove();
  pops.length = 0;
  setGhostTile(null);
  life.byTile = {}; life.ripples = [];
}

function sync(animate = true) {
  let changed = false;
  for (const k in tileObjs) if (!state.board[k]) { board.remove(tileObjs[k]); delete tileObjs[k]; changed = true; }
  for (const k in state.board) if (!tileObjs[k]) {
    const g = makeTile(state.board[k]); g.userData.tag = 'ficha'; board.add(g); tileObjs[k] = g; changed = true;
    if (animate) {
      const n = state.players.length, placer = state.phase === 'meeple' ? state.cur : (state.cur - 1 + n) % n;
      hands.carry(placer, g, toWorld(g.position.clone()), 'tile', () => sfx.place());
    }
  }
  if (changed) { if (animate && hands.busy('tile')) pendingProps = true; else rebuildProps(); fitBoard(!animate); }

  const ids = new Set(state.meeples.map(m => m.id));
  for (const id in meepleObjs) if (!ids.has(+id)) { board.remove(meepleObjs[id]); delete meepleObjs[id]; }
  for (const m of state.meeples) if (!meepleObjs[m.id]) {
    const g = makePawn(state.players[m.pl].color, { farmer: m.farmer, kind: m.kind || (m.big ? 'big' : 'normal') }); g.userData.tag = 'seguidor';
    g.position.copy(spotWorld(m.x, m.y, m.li));
    faceSeat(g, m.pl);
    const ar = pinArrow(state.players[m.pl].color); g.add(ar); g.userData.arrow = ar; g.userData.ph = m.id * 1.7;
    board.add(g); meepleObjs[m.id] = g;
    if (animate) hands.carry(m.pl, g, toWorld(g.position.clone()), 'pawn', () => sfx.meeple());
  }

  // casillas válidas
  legal.clear(); markerGroup.clear();
  if (abbeyMode && !(state.phase === 'place' && canAct() && R.abbeySpots(state).length)) abbeyMode = false;
  if (state.phase === 'place' && abbeyMode) {
    for (const s of R.abbeySpots(state)) { const mk = new THREE.Mesh(markerGeo, markerAbbey); mk.position.set(s.x, 0.004, s.y); mk.userData.abbey = s; markerGroup.add(mk); }
    setGhostTile(null);
  } else if (state.phase === 'place' && state.current && canAct()) {
    for (const s of R.legalSpots(state, state.current)) {
      legal.set(R.key(s.x, s.y), s);
      const mk = new THREE.Mesh(markerGeo, markerMat); mk.position.set(s.x, 0.004, s.y); markerGroup.add(mk);
    }
    setGhostTile(state.current);
  } else if (!(state.phase === 'place' && state.current)) setGhostTile(null);
  if (state.phase === 'dragon' && canAct()) for (const s of R.dragonMoves(state)) { const mk = new THREE.Mesh(markerGeo, markerRed); mk.position.set(s.x, 0.006, s.y); mk.userData.dragon = s; markerGroup.add(mk); }
  if (state.phase === 'gold' && canAct()) for (const s of R.goldTargets(state)) { const mk = new THREE.Mesh(markerGeo, markerGold); mk.position.set(s.x, 0.006, s.y); markerGroup.add(mk); }
  syncMinis();
  if (state.dragon) dragon3d.userData.jump = !dragon3d.visible;

  // opciones de seguidor
  optGroup.clear(); hoverOpt = null;
  if (state.phase === 'meeple' && canAct()) {
    const pc = state.players[state.cur].color;
    const kind = selKind();
    if (kind === 'princess' || kind === 'fairy') {
      for (const m of kind === 'princess' ? R.princessTargets(state) : R.fairyTargets(state)) addOpt(spotWorld(m.x, m.y, m.li), { [kind]: m.id, li: -1, color: kind === 'princess' ? '#ffd76b' : '#9dffc4' });
    } else for (const o of R.meepleOptions(state, kind)) {
      const tl = state.board[R.key(o.x, o.y)];
      const farmer = R.DEFS[tl.id].feats[o.li].t === 'field' && (kind === 'normal' || kind === 'big');
      addOpt(spotWorld(o.x, o.y, o.li), { li: o.li, x: o.x, y: o.y, color: o.portal ? '#d9c2ff' : undefined }, { color: pc, ghost: true, farmer, kind });
    }
    // la princesa se puede usar tocando directo al caballero con corona, sin elegirla antes en el panel
    if (kind !== 'princess' && kind !== 'fairy') for (const m of R.princessTargets(state)) addOpt(spotWorld(m.x, m.y, m.li), { princess: m.id, li: -1, color: '#ffd76b' });
  }
  if (state.phase === 'magic' && canAct()) for (const o of R.magicTargets(state, magicFig())) addOpt(spotWorld(o.x, o.y, o.li), { ...o, magic: magicFig(), color: magicFig() === 'mage' ? '#b07cff' : '#ff9d3c' });
  if (state.phase === 'flier' && canAct()) for (const o of R.flySpots(state)) addOpt(spotWorld(o.x, o.y, o.li), { ...o, land: true, color: '#9fd8ff' }, { color: state.players[state.cur].color, ghost: true, kind: 'normal' });
  if (state.phase === 'wagon' && canAct()) for (const o of R.wagonTargets(state)) addOpt(spotWorld(o.x, o.y, o.li), { li: o.li, x: o.x, y: o.y, wagon: true }, { color: state.players[R.actor(state)].color, ghost: true, kind: 'wagon' });
  if (state.last && state.phase === 'meeple') { lastPlacedOutline.visible = true; lastPlacedOutline.position.set(state.last.x, TOP / 2, state.last.y); }
  else lastPlacedOutline.visible = false;

  updateHUD();
  updateGhost();
}

// ============ reacciones rápidas ============
const EMOJIS = ['👏', '😂', '😮', '😡', '🤔', '🎉', '👍', '😭'];
let lastReact = 0;
$('#reactBar').innerHTML = `<button id="reactToggle" title="Reacciones"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8"/><circle cx="9" cy="10" r=".6" fill="currentColor"/><circle cx="15" cy="10" r=".6" fill="currentColor"/></svg></button><span class="emo">${EMOJIS.map(e => `<button data-e="${e}" title="Reaccionar">${e}</button>`).join('')}</span>`;
document.addEventListener('pointerdown', e => { if (!e.target.closest('#reactBar')) $('#reactBar').classList.remove('open'); });
$('#reactBar').onclick = ev => {
  if (ev.target.closest('#reactToggle')) { $('#reactBar').classList.toggle('open'); return; }
  const b = ev.target.closest('button[data-e]'); if (!b || !state) return;
  $('#reactBar').classList.remove('open');
  if (Date.now() - lastReact < 900) return; lastReact = Date.now();
  const e = b.dataset.e;
  if (net.mode === 'client') { if (net.watching) return; net.host?.open && net.host.send({ t: 'react', e }); }
  else if (net.mode === 'host') { broadcast({ t: 'react', seat: net.seat, e }); showReact(net.seat, e); }
  else showReact(state.cur, e);
};
function showReact(seat, e) {
  if (!state || !EMOJIS.includes(e) || !state.players[seat]) return;
  seats.emote(seat, e);
  const card = $('#players').children[seat];
  if (card) { const s = document.createElement('span'); s.className = 'react-pop'; s.textContent = e; card.appendChild(s); setTimeout(() => s.remove(), 2200); }
  sfx.click();
}

// ============ acciones ============
const snapInfo = () => state ? { current: state.current, turn: state.turn, phase: state.phase, cur: state.cur, laps: state.players.map(p => Math.floor(p.score / 50)) } : null;
function dispatch(a) {
  if (!state) return;
  if (state.paused != null) { toast('La partida está en pausa', '#c9a227', false); return; }
  if (net.mode && !canAct()) return;
  if (net.mode === 'client') { if (net.host?.open) net.host.send({ t: 'action', a }); return; }
  applyHere(a);
}
// aplica una acción en esta compu (partida local o anfitrión online) y reparte el estado
function applyHere(a) {
  const info = snapInfo(), prevTurn = state.turn, prevPhase = state.phase, prevLeft = state.dmove?.left;
  state = R.applyAction(state, a);
  stampTurn(prevTurn, prevPhase, prevLeft);
  if (state.phase === 'over' && !state.endedAt) state.endedAt = Date.now();
  afterState(info);
  if (net.mode === 'host') broadcastState();
}
// modo en vivo: cada turno nuevo arranca el reloj (lo lleva la compu que manda)
// Mover el dragón no gasta el reloj del turno: cada paso le da su propio tiempo a quien lo mueve,
// y cuando el dragón termina, quien jugó la ficha recupera lo que le quedaba.
const DRAGON_STEP_MS = 20000;
function stampTurn(prevTurn, prevPhase, prevLeft) {
  if (state.paused != null || !state.opts.timer || state.phase === 'over') return;
  const T = state.opts.timer * 1000, now = Date.now();
  if (state.phase === 'dragon' && state.dmove) {
    if (prevPhase !== 'dragon') state.turnLeft = Math.max(0, (state.deadline || now + T) - now);
    if (prevPhase !== 'dragon' || state.dmove.left !== prevLeft) { state.deadline = now + DRAGON_STEP_MS; state.clockMs = DRAGON_STEP_MS; }
  } else if (prevPhase === 'dragon' && state.turn === prevTurn) {
    const back = Math.max(15000, state.turnLeft ?? T);
    state.deadline = now + back; state.clockMs = Math.max(back, T); state.turnLeft = null;
  } else if (state.turn !== prevTurn || !state.deadline) { state.deadline = now + T; state.clockMs = T; }
}
function timeLeft() {
  if (!state || !state.opts.timer || state.phase === 'over') return null;
  if (state.paused != null) return state.paused;
  if (!state.deadline) return null;
  return state.deadline + (net.mode === 'client' ? net.skew || 0 : 0) - Date.now();
}
// Pausa: la maneja quien lleva la partida (anfitrión o esta compu). Congela el reloj y las jugadas.
const canPause = () => !!state && !!state.opts.timer && state.phase !== 'over' && net.mode !== 'client';
function togglePause() {
  if (!canPause()) return;
  if (state.paused != null) { state.deadline = Date.now() + state.paused; state.paused = null; state.pausedMs = (state.pausedMs || 0) + (Date.now() - (state.pauseAt || Date.now())); state.pauseAt = null; toast('Sigue la partida', '#2e9d58', false); }
  else { state.paused = Math.max(1000, (state.deadline || Date.now()) - Date.now()); state.deadline = null; state.pauseAt = Date.now(); toast('Partida en pausa', '#c9a227', false); }
  if (net.mode === 'host') broadcastState();
  save(); updatePause();
}
function updatePause() {
  const on = !!state && state.paused != null && state.phase !== 'over';
  $('#pauseBanner').hidden = !on;
  $('#pauseBanner').querySelector('small').textContent = net.mode === 'client' ? 'Esperá a que quien lleva la partida la reanude.' : 'Tocá ⏸ arriba (o la tecla P) para seguir.';
  const b = $('#btnPause'); b.hidden = !canPause(); b.classList.toggle('on', on); b.title = on ? 'Seguir (P)' : 'Pausar el reloj (P)';
}
$('#btnPause').onclick = togglePause;
document.addEventListener('keydown', e => { if ((e.key === 'p' || e.key === 'P') && !e.target.closest('input')) togglePause(); });
function toggleArrows() { showArrows = !showArrows; localStorage.setItem('comarca.arrows', showArrows ? '1' : '0'); $('#btnArrows').classList.toggle('on', showArrows); }
$('#btnArrows').onclick = toggleArrows; $('#btnArrows').classList.toggle('on', showArrows);
document.addEventListener('keydown', e => { if ((e.key === 'f' || e.key === 'F') && !e.target.closest('input') && !e.ctrlKey && !e.metaKey) toggleArrows(); });
let lastTick = -1, timedOut = '';
/** Cuánto lleva (o duró) la partida, sin contar las pausas. */
function gameElapsed() {
  if (!state?.startedAt) return null;
  const skew = net.mode === 'client' ? net.skew || 0 : 0;
  const end = state.endedAt ? state.endedAt + skew : state.pauseAt ? state.pauseAt + skew : Date.now();
  return Math.max(0, end - (state.startedAt + skew) - (state.pausedMs || 0));
}
const fmtDur = ms => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`; };
const longDur = ms => { const m = Math.round(ms / 60000); return m < 1 ? 'menos de un minuto' : m < 60 ? `${m} minuto${m === 1 ? '' : 's'}` : `${Math.floor(m / 60)} h ${m % 60} min`; };
setInterval(() => { const e = gameElapsed(), el = $('#gameClock'); if (!el) return; el.hidden = e == null; if (e != null) el.textContent = fmtDur(e); }, 500);
setInterval(() => {
  const left = timeLeft(), el = $('#timer'), bar = $('#timeBar');
  if (left == null) { el.hidden = true; bar.hidden = true; return; }
  const sec = Math.max(0, Math.ceil(left / 1000));
  el.hidden = false; bar.hidden = false;
  el.textContent = `${state.phase === 'dragon' ? '🐉 ' : ''}${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  el.classList.toggle('warn', sec <= 10);
  bar.firstElementChild.style.width = `${Math.max(0, Math.min(100, 100 * left / (state.clockMs || state.opts.timer * 1000)))}%`;
  bar.classList.toggle('warn', sec <= 10);
  if (sec <= 10 && sec > 0 && sec !== lastTick && canAct()) { lastTick = sec; sfx.tick(sec); }
  const tk = `${state.turn}:${state.phase}:${state.dmove?.left ?? ''}`;
  if (left <= 0 && timedOut !== tk && state.paused == null) {
    timedOut = tk;
    if (canAct() || net.mode !== 'client') sfx.timeout();
    if (net.mode !== 'client') {
      const mv = state.phase === 'dragon' ? R.dragonMoves(state) : [];
      applyHere(mv.length ? { type: 'dragon', ...mv[Math.floor(Math.random() * mv.length)] } : { type: 'timeout' });
    }
  }
}, 200);
// ============ sonido: música de fondo + efectos sintetizados ============
// Música medieval con licencias libres (lista y créditos tomados del juego Agartha de Patoje).
const TRACKS = [
  ['one-bard-band', 'One Bard Band', 'Alexander Nakarada', 'CC BY 4.0'],
  ['tavern-brawl', 'Tavern Brawl', 'Alexander Nakarada ft. Kevin MacLeod', 'CC BY 4.0'],
  ['forest-walk', 'Forest Walk', 'Alexander Nakarada', 'CC BY 4.0'],
  ['adventure', 'Adventure', 'Alexander Nakarada', 'CC BY 4.0'],
  ['now-we-ride', 'Now We Ride', 'Alexander Nakarada', 'CC BY 4.0'],
  ['old-tower-inn', 'Medieval: The Old Tower Inn', 'RandomMind', 'CC0'],
  ['kings-feast', "Medieval: King's Feast", 'RandomMind', 'CC0'],
  ['market-day', 'Market Day', 'RandomMind', 'CC0'],
  ['exploration', 'Medieval: Exploration', 'RandomMind', 'CC0'],
  ['rejoicing', 'Medieval: Rejoicing', 'RandomMind', 'CC0'],
  ['fireside-tales', 'Fireside Tales', 'Darren Curtis', 'CC BY 3.0'],
  ['ale-and-anecdotes', 'Ale And Anecdotes', 'Darren Curtis', 'CC BY 3.0'],
  ['a-robust-crew', 'A Robust Crew', 'Darren Curtis', 'CC BY 3.0'],
  ['minstrels-song', "Minstrel's Song", 'Keys of Moon', 'CC BY 4.0'],
  ['bustling-village', 'Bustling Village', 'PeriTune', 'CC BY 4.0'],
].map(([file, title, author, license]) => ({ file, title, author, license }));
const SND_KEY = 'comarca-sonido';
const snd = { ctx: null, unlocked: false, music: null, queue: [], now: null, cfg: { musicOn: true, musicVol: 0.3, sfxOn: true, sfxVol: 0.7 } };
try { Object.assign(snd.cfg, JSON.parse(localStorage.getItem(SND_KEY) || '{}')); if (localStorage.getItem('comarca-sound') === 'off') snd.cfg.sfxOn = false; } catch { }
const saveSnd = () => { try { localStorage.setItem(SND_KEY, JSON.stringify(snd.cfg)); } catch { } };
function audio() {
  if (!snd.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; snd.ctx = new AC(); }
  if (snd.ctx.state === 'suspended') snd.ctx.resume();
  return snd.ctx;
}
function nextTrack() {
  if (!snd.music) return;
  if (!snd.queue.length) {
    const a = TRACKS.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    if (snd.now && a[0].file === snd.now.file) a.push(a.shift());
    snd.queue = a;
  }
  snd.now = snd.queue.shift();
  snd.music.src = `music/${snd.now.file}.mp3`;
  if (snd.cfg.musicOn && snd.unlocked) snd.music.play().catch(() => { });
  renderSoundPanel();
}
function applyMusic() {
  if (!snd.music) { snd.music = new Audio(); snd.music.preload = 'none'; snd.music.addEventListener('ended', nextTrack); snd.music.addEventListener('error', () => setTimeout(nextTrack, 1500)); }
  snd.music.volume = snd.cfg.musicVol;
  if (snd.cfg.musicOn && snd.unlocked) { if (!snd.music.src) nextTrack(); else snd.music.play().catch(() => { }); }
  else snd.music.pause();
}
// el navegador solo deja sonar después de que tocaste algo en la página
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { snd.unlocked = true; audio(); applyMusic(); }, { once: true, capture: true });
// efectos
function sfxOut(ctx, vol) { const g = ctx.createGain(); g.gain.value = vol * snd.cfg.sfxVol; g.connect(ctx.destination); return g; }
function sfxReady() { if (!snd.cfg.sfxOn || !snd.unlocked) return null; const c = audio(); return c && c.state === 'running' ? c : null; }
function tone(freq, dur, { type = 'sine', gain = 0.3, at = 0, slide = 0, attack = 0.005 } = {}) {
  const c = sfxReady(); if (!c) return;
  const t = c.currentTime + at, o = c.createOscillator(), env = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(1, t + attack); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(env).connect(sfxOut(c, gain)); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, { gain = 0.4, at = 0, freq = 1200, q = 1 } = {}) {
  const c = sfxReady(); if (!c) return;
  const t = c.currentTime + at, buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const src = c.createBufferSource(), f = c.createBiquadFilter(); src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  src.connect(f).connect(sfxOut(c, gain)); src.start(t);
}
// campana: fundamental + parciales inarmónicos que se apagan rápido
function bell(t, freq, vol, dur = 1.6) {
  const ctx = sfxReady(); if (!ctx) return;
  const out = sfxOut(ctx, 1); out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(vol * snd.cfg.sfxVol, t + 0.008); out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  for (const [r, a, d] of [[1, 1, 1], [2.01, 0.45, 0.6], [2.76, 0.25, 0.4], [4.07, 0.12, 0.25]]) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = freq * r;
    g.gain.setValueAtTime(a, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur * d);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur);
  }
}
const sfx = {
  click() { noise(0.04, { freq: 2400, q: 3, gain: 0.3 }); tone(900, 0.05, { type: 'triangle', gain: 0.06 }); },
  place() { tone(140, 0.18, { slide: 70, gain: 0.5 }); noise(0.09, { freq: 500, q: 0.8, gain: 0.5 }); },
  meeple() { tone(520, 0.07, { type: 'triangle', gain: 0.22 }); tone(780, 0.09, { type: 'triangle', gain: 0.18, at: 0.05 }); noise(0.03, { freq: 3000, q: 4, gain: 0.22 }); },
  score() { [988, 1319, 1568].forEach((f, i) => tone(f, 0.22, { type: 'triangle', gain: 0.16, at: i * 0.07 })); },
  tick(sec) { const u = sec <= 3; noise(0.03, { freq: u ? 4200 : 3000, q: 6, gain: u ? 0.5 : 0.35 }); tone(u ? 1400 : 1000, 0.06, { type: 'square', gain: u ? 0.07 : 0.04 }); if (u) tone(1400, 0.06, { type: 'square', gain: 0.06, at: 0.15 }); },
  timeout() { tone(220, 0.6, { type: 'sawtooth', gain: 0.08, slide: 160, attack: 0.04 }); tone(110, 0.7, { type: 'triangle', gain: 0.2, slide: 80 }); },
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => tone(f, i === 3 ? 1.1 : 0.22, { type: 'triangle', gain: 0.2, at: i * 0.16 })); },
};
function playTurn(mine) {
  const ctx = sfxReady(); if (!ctx) return;
  const t = ctx.currentTime + 0.02;
  if (mine) { bell(t, 784, 0.22); bell(t + 0.14, 988, 0.2); bell(t + 0.28, 1175, 0.24, 2.2); } // sol-si-re: ¡te toca!
  else bell(t, 659, 0.07, 0.9); // toque suave cuando pasa el turno a otro
}
// clic de madera en botones
document.addEventListener('click', e => { const b = e.target.closest('button, input[type=checkbox]'); if (b && !b.disabled) sfx.click(); }, true);
// panel de sonido
function renderSoundPanel() {
  const c = snd.cfg, b = $('#btnSound');
  b.classList.toggle('muted', !c.musicOn && !c.sfxOn);
  b.title = 'Sonido y música';
  const el = $('#soundPanel'); if (!el) return;
  el.querySelector('#sMusic').checked = c.musicOn; el.querySelector('#sMusicVol').value = Math.round(c.musicVol * 100);
  el.querySelector('#sSfx').checked = c.sfxOn; el.querySelector('#sSfxVol').value = Math.round(c.sfxVol * 100);
  $('#btnSoundSetup')?.classList.toggle('muted', !c.musicOn && !c.sfxOn);
  el.querySelector('#sNow').innerHTML = snd.now ? `<b>${esc(snd.now.title)}</b><br>${esc(snd.now.author)} · ${snd.now.license}` : (c.musicOn ? 'La música arranca cuando tocás algo en la página.' : 'Música apagada');
}
const toggleSoundPanel = e => { e.stopPropagation(); snd.unlocked = true; const el = $('#soundPanel'); el.hidden = !el.hidden; el.classList.toggle('fromSetup', !$('#setup').hidden); renderSoundPanel(); };
$('#btnSound').onclick = toggleSoundPanel;
$('#btnSoundSetup').onclick = toggleSoundPanel;
document.addEventListener('pointerdown', e => { const el = $('#soundPanel'); if (!el.hidden && !el.contains(e.target) && !e.target.closest('#btnSound, #btnSoundSetup')) el.hidden = true; });
// Voz: "Bienvenido a la comarca" al entrar a una partida (usa el volumen de los efectos)
if ('speechSynthesis' in window) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); }
function speak(text) {
  if (!snd.cfg.sfxOn || !('speechSynthesis' in window)) return;
  const vs = speechSynthesis.getVoices();
  const v = vs.find(x => /^es[-_](AR|419|US|MX)/i.test(x.lang)) || vs.find(x => /^es/i.test(x.lang));
  const u = new SpeechSynthesisUtterance(text);
  if (v) u.voice = v;
  u.lang = v ? v.lang : 'es-ES'; u.rate = 0.9; u.pitch = 0.8; u.volume = Math.min(1, snd.cfg.sfxVol * 1.3);
  try { speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { }
}
$('#sMusic').onchange = e => { snd.cfg.musicOn = e.target.checked; saveSnd(); applyMusic(); renderSoundPanel(); };
$('#sMusicVol').oninput = e => { snd.cfg.musicVol = e.target.value / 100; saveSnd(); if (snd.music) snd.music.volume = snd.cfg.musicVol; };
$('#sSfx').onchange = e => { snd.cfg.sfxOn = e.target.checked; saveSnd(); renderSoundPanel(); if (snd.cfg.sfxOn) playTurn(true); };
$('#sSfxVol').oninput = e => { snd.cfg.sfxVol = e.target.value / 100; saveSnd(); };
$('#sSfxVol').onchange = () => sfx.meeple();
$('#sNext').onclick = () => { if (!snd.cfg.musicOn) { snd.cfg.musicOn = true; saveSnd(); } snd.unlocked = true; if (!snd.music) applyMusic(); nextTrack(); };
$('#sCredits').onclick = () => { $('#soundPanel').hidden = true; buildRules(); $('#help').hidden = false; setTimeout(() => $('#musicCredits')?.scrollIntoView({ block: 'start' }), 50); };
renderSoundPanel();
// si la pestaña está escondida, el título avisa
let titleBlink = 0;
function notifyTitle() {
  if (!document.hidden) return;
  clearInterval(titleBlink); let k = 0;
  titleBlink = setInterval(() => { document.title = k++ % 2 ? 'Comarca' : '¡Te toca! · Comarca'; }, 900);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { clearInterval(titleBlink); document.title = 'Comarca'; } });
function announceTurn(prev) {
  if (!state || state.phase !== 'place' || prev === state.cur) return;
  const mine = net.mode ? state.cur === net.seat : true;
  playTurn(mine);
  if (net.mode && mine) notifyTitle();
}

function afterState(info) {
  if (pending && (state.phase !== 'place' || !canAct())) setPending(null);
  state.players.forEach((p, i) => { if (info && Math.floor(p.score / 50) > (info.laps[i] ?? 0)) toast(`${p.name} dio la vuelta al tablero · ficha de ${Math.floor(p.score / 50) * 50}`, p.color); });
  if (!info || info.turn !== state.turn) pickKind = 'normal';
  for (const ev of state.events || []) { popup(ev); if (ev.pts > 0 || ev.goods) for (const p of ev.players || []) seats.react(p, 'cheer'); }
  if ((state.events || []).some(ev => ev.pts > 0)) setTimeout(() => sfx.score(), 350);
  if (state.current && (!info || info.current !== state.current || info.turn !== state.turn)) resetRotation();
  sync(true);
  if (net.mode !== 'client') save();
  if (net.mode && state.phase === 'place' && info && info.cur !== state.cur && state.cur === net.seat) toast('¡Es tu turno!', state.players[net.seat].color);
  if (info) announceTurn(info.cur);
  if (state.phase === 'over' && (!info || info.phase !== 'over')) { setTimeout(showOver, 1600); setTimeout(() => sfx.fanfare(), 1400); }
}
const canAct = () => !!state && (!net.mode || R.actor(state) === net.seat);

function resetRotation() {
  rotTurns = 0;
  const pv = $('#preview');
  pv.style.transition = 'none'; pv.style.transform = 'rotate(0deg)'; void pv.offsetWidth; pv.style.transition = '';
}
function rotate(dir) {
  if (!state || state.phase !== 'place') return;
  rotTurns += dir;
  $('#preview').style.transform = `rotate(${rotTurns * 90}deg)`;
  updateGhost();
}

// ============ input ============
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(), ground = new THREE.Plane(UP, -TOP);
function setPtr(e) { const r = canvas.getBoundingClientRect(); ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ptr, camera); }

function updateGhost() {
  if (!state || state.phase !== 'place' || !hover) { ghost.visible = false; return; }
  const L = legal.get(R.key(hover.x, hover.y));
  if (!L) { ghost.visible = false; return; }
  ghost.visible = true;
  ghost.position.x = hover.x; ghost.position.z = hover.y;
  const ok = L.rots.includes(mod4(rotTurns));
  ghostTop.color.set(ok ? '#ffffff' : '#ff8a80');
  ghostSide.color.set(ok ? '#557a32' : '#a33');
}

canvas.addEventListener('pointermove', e => {
  if (!state) return;
  setPtr(e);
  const p = new THREE.Vector3();
  if (ray.ray.intersectPlane(ground, p)) { toBoard(p);
    const h = { x: Math.round(p.x), y: Math.round(p.z) };
    if (!hover || hover.x !== h.x || hover.y !== h.y) { hover = h; updateGhost(); }
  }
  if (state.phase === 'meeple' || state.phase === 'wagon') {
    const hits = ray.intersectObjects(optGroup.children.map(g => g.userData.hit), false);
    const ho = hits.length ? hits[0].object.userData : null;
    if (ho !== hoverOpt) { hoverOpt = ho; showOptInfo(); }
    canvas.style.cursor = hoverOpt != null ? 'pointer' : '';
  } else canvas.style.cursor = hover && (legal.has(R.key(hover.x, hover.y)) || (state.phase === 'dragon' && R.dragonMoves(state).some(q => q.x === hover.x && q.y === hover.y)) || (abbeyMode && R.abbeySpots(state).some(q => q.x === hover.x && q.y === hover.y))) ? 'pointer' : '';
});
let downAt = null;
canvas.addEventListener('pointerdown', e => { downAt = { x: e.clientX, y: e.clientY, b: e.button, touch: e.pointerType === 'touch' }; });
// en pantallas táctiles: primer toque elige el lugar, después se confirma con el botón (o tocando de nuevo el mismo lugar)
let pending = null;
function setPending(p) {
  pending = p; $('#touchBar').hidden = !p;
  if (p) { hover = { x: p.x, y: p.y }; updateGhost(); }
}
function rotatePending(dir) {
  if (!pending) return;
  const L = legal.get(R.key(pending.x, pending.y)); if (!L) return;
  for (let k = 1; k <= 4; k++) if (L.rots.includes(mod4(rotTurns + dir * k))) { rotate(dir * k); break; }
}
$('#tbL').onclick = () => rotatePending(-1);
$('#tbR').onclick = () => rotatePending(1);
$('#tbX').onclick = () => setPending(null);
$('#tbOk').onclick = () => {
  if (!pending || state?.phase !== 'place') return setPending(null);
  const L = legal.get(R.key(pending.x, pending.y)), r = mod4(rotTurns);
  if (L && L.rots.includes(r)) { const p = pending; setPending(null); dispatch({ type: 'place', x: p.x, y: p.y, rot: r }); }
};
canvas.addEventListener('pointerup', e => {
  if (!downAt || !state) return;
  const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
  const btn = downAt.b, touch = downAt.touch; downAt = null;
  if (moved > 6 || btn !== 0) return;
  setPtr(e);
  if (!pov && !canAct()) { const o = pickAnimal(e.clientX, e.clientY); if (o) return enterPov(o); }
  if (pov) return;
  if (state.phase === 'place' && touch && canAct()) {
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(ground, p)) return; toBoard(p);
    const x = Math.round(p.x), y = Math.round(p.z), L = legal.get(R.key(x, y));
    if (!L) return setPending(null);
    if (pending && pending.x === x && pending.y === y) { $('#tbOk').click(); return; }
    setPending({ x, y });
    if (!L.rots.includes(mod4(rotTurns))) rotatePending(1);
    return;
  }
  if (state.phase === 'gold') {
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(ground, p)) return; toBoard(p);
    const x = Math.round(p.x), y = Math.round(p.z);
    if (R.goldTargets(state).some(q => q.x === x && q.y === y)) dispatch({ type: 'gold', x, y });
    return;
  }
  if (state.phase === 'dragon' || (state.phase === 'place' && abbeyMode)) {
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(ground, p)) return; toBoard(p);
    const x = Math.round(p.x), y = Math.round(p.z);
    if (state.phase === 'dragon') { if (R.dragonMoves(state).some(q => q.x === x && q.y === y)) dispatch({ type: 'dragon', x, y }); }
    else if (R.abbeySpots(state).some(q => q.x === x && q.y === y)) { abbeyMode = false; dispatch({ type: 'abbeyTile', x, y }); }
    return;
  }
  if (state.phase === 'place') {
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(ground, p)) return; toBoard(p);
    const x = Math.round(p.x), y = Math.round(p.z), L = legal.get(R.key(x, y));
    hover = { x, y };
    if (!L) return;
    const r = mod4(rotTurns);
    if (L.rots.includes(r)) dispatch({ type: 'place', x, y, rot: r });
    else { for (let k = 1; k < 4; k++) if (L.rots.includes(mod4(r + k))) { rotate(k); break; } }
  } else if (['meeple', 'wagon', 'magic', 'flier'].includes(state.phase) && !hands.busy('tile')) {
    const hits = ray.intersectObjects(optGroup.children.map(g => g.userData.hit), false);
    if (!hits.length) return;
    const u = hits[0].object.userData, c = state.players[state.cur].color;
    if (u.magic) return dispatch({ type: 'magic', fig: u.magic, x: u.x, y: u.y, li: u.li });
    if (u.land) return dispatch({ type: 'land', li: u.li });
    if (u.wagon) return dispatch({ type: 'wagon', x: u.x, y: u.y, li: u.li });
    if (u.princess != null) return dispatch({ type: 'princess', id: u.princess });
    if (u.fairy != null) return dispatch({ type: 'fairy', id: u.fairy });
    const t = optText(u.li, u.x, u.y);
    dispatch({ type: 'meeple', feat: u.li, x: u.x, y: u.y, kind: selKind() });
    if (t) toast(t.replace(/<[^>]+>/g, ''), c);
  }
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (!state || e.target.tagName === 'INPUT' || pov) return;
  const k = e.key.toLowerCase();
  if (k === 'r' || k === 'e') rotate(1);
  else if (k === 'q') rotate(-1);
  else if (k === 'c') viewBoard();
  else if (k === 'v') viewPlayers();
  else if ((k === ' ' || k === 'enter') && state.phase === 'meeple') { e.preventDefault(); dispatch({ type: 'meeple', feat: null }); }
  else if ((k === 'z' || k === 'backspace') && state.phase === 'meeple') dispatch({ type: 'undo' });
});
$('#rotL').onclick = () => rotate(-1);
$('#rotR').onclick = () => rotate(1);
$('#skip').onclick = () => dispatch({ type: 'meeple', feat: null });
$('#undo').onclick = () => dispatch({ type: 'undo' });
$('#btnCenter').onclick = () => viewBoard();
$('#btnPlayers').onclick = () => viewPlayers();

let camGoal = null;
function boardCenter() {
  const ks = Object.values(state.board);
  let x = 0, y = 0; for (const t of ks) { x += t.x; y += t.y; }
  return toWorld(new THREE.Vector3(x / ks.length, 0, y / ks.length));
}
function centerCamera(instant) {
  const off = camera.position.clone().sub(controls.target);
  const tgt = boardCenter();
  if (instant) { controls.target.copy(tgt); camera.position.copy(tgt).add(off); }
  else camGoal = tgt;
}
// vuelo suave de cámara (posición + objetivo)
let camFly = null;
function flyTo(pos, target, dur = 1.1, fov = 42) { camGoal = null; zoomGoal = null; camFly = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: target, t: 0, dur, f0: camera.fov, f1: fov }; }
function viewBoard() {
  if (pov) exitPov(true);
  if (!state) return;
  const tgt = boardCenter(), seat = Math.max(0, viewerSeat());
  const ks = Object.values(state.board);
  const S = board.scale.x, span = S * Math.max(4, ...ks.map(t => toWorld(new THREE.Vector3(t.x, 0, t.y)).distanceTo(tgt) / S));
  const off = seats.viewOffset(seat, state.players.length, 3 + span * 0.6, 5 + span * 1.05);
  flyTo(tgt.clone().add(off), tgt);
}
function viewPlayers() {
  if (!state) return;
  const seat = Math.max(0, viewerSeat()), n = state.players.length;
  // como si estuvieras sentado: a la altura de los ojos, mirando la mesa y a los demás
  const eye = seats.viewOffset(seat, n, 29, 14), tgt = new THREE.Vector3(0, 8, 0).add(seats.viewOffset(seat, n, -8, 0));
  flyTo(eye, tgt, 1.3, 78);
}

// ============ HUD ============
const MEEPLE_D2 = 'M40 100L12 100Q3 100 7 92L25 58L7 51Q-4 47-1 40Q2 34 13 34L35 33Q25 28 25 18Q25 0 50 0Q75 0 75 18Q75 28 65 33L87 34Q98 34 101 40Q104 47 93 51L75 58L93 92Q97 100 88 100L60 100Q50 66 40 100Z';
const PAWN_SVG = c => `<svg viewBox="-4 -2 108 104" width="13" height="13"><path d="${MEEPLE_D2}" fill="${c}"/></svg>`;
// qué hace cada cosa de la ficha (para el panel y el aviso al poner un seguidor)
function roleText(ft, kind = 'normal') {
  if (kind === 'builder') return `<b>Constructor</b> en ${ft.t === 'city' ? 'esta ciudad' : 'este camino'}: cada vez que la agrandes con una ficha jugás otro turno seguido. Vuelve cuando la construcción se cierra.`;
  if (kind === 'pig') return '<b>Cerdo</b> en este campo: al final tu granjero cobra 4 por ciudad completa en vez de 3.';
  if (kind === 'mayor') return '<b>Alcalde</b> en esta ciudad: para ver quién tiene más cuenta 1 por cada escudo de la ciudad (sin escudos no cuenta).';
  if (kind === 'wagon') return `<b>Carreta</b> en ${ft.t === 'city' ? 'esta ciudad' : ft.t === 'road' ? 'este camino' : 'este monasterio'}: cobra como un seguidor y, cuando la construcción puntúa, se puede mudar a otra sin terminar de al lado.`;
  if (kind === 'barn') return '<b>Granero</b> en este campo: los granjeros que haya cobran ya 3 por ciudad y vuelven. Desde ahora el campo es del granero: al final cobra 4 por ciudad completa.';
  if (kind === 'abbot') return `<b>Abad</b> en este ${ft.t === 'garden' ? 'jardín' : 'monasterio'}: cobra 9 cuando lo rodean las 8 fichas. En un turno podés retirarlo en vez de poner seguidor y cobrar 1 por ficha alrededor (él incluido).`;
  const g = kind === 'big' ? ' (cuenta como dos para la mayoría)' : '';
  if (ft.t === 'road') return `<b>Ladrón</b>${g} en este camino: al cerrarlo cobrás 1 punto por ficha${ft.inn ? ', el doble por la posada (0 si queda sin terminar)' : ''}.`;
  if (ft.t === 'city') return `<b>Caballero</b>${g} en esta ciudad: al cerrar la muralla cobrás ${ft.cathedral ? '3' : '2'} por ficha y por escudo${ft.cathedral ? ' por la catedral (0 si queda sin terminar)' : ''}${ft.good ? `. Quien la cierre se lleva el ${ft.good === 'tela' ? 'rollo de tela' : ft.good}` : ''}.`;
  if (ft.t === 'monastery') return `<b>Monje</b>${g} en este monasterio: cuando lo rodeen las 8 fichas de alrededor cobrás 9 puntos.`;
  if (ft.t === 'field') return `<b>Granjero</b>${g} en este campo: se queda acostado hasta el final y da 3 puntos por cada ciudad completa que toque.`;
  return '';
}
function tileText(id, mine = true) {
  const fs = R.DEFS[id].feats, n = t => fs.filter(f => f.t === t).length, out = [];
  if (n('river')) out.push('un tramo de río');
  if (n('city')) out.push((n('city') > 1 ? `${n('city')} ciudades` : 'una ciudad') + (fs.some(f => f.shield) ? ' con escudo' : '') + (fs.some(f => f.cathedral) ? ' y catedral' : '') + (fs.some(f => f.good) ? ` con ${fs.filter(f => f.good).map(f => f.good).join(' y ')}` : ''));
  if (n('road')) out.push((n('road') > 1 ? `un cruce de ${n('road')} caminos` : 'un camino') + (fs.some(f => f.inn) ? ' con posada' : ''));
  if (n('monastery')) out.push('un monasterio');
  if (n('garden')) out.push('un jardín');
  const dd = R.DEFS[id];
  if (dd.volcano) out.push('un volcán (aparece el dragón)');
  if (dd.dragon) out.push('la marca del dragón (el dragón se mueve)');
  if (dd.portal) out.push('un portal mágico');
  if (dd.flier != null) out.push('una máquina voladora');
  if (dd.ferryLake) out.push('un lago con balsa');
  if (dd.gold) out.push('oro');
  if (dd.magic) out.push('magia (movés al mago o a la bruja)');
  if (dd.bag) out.push('la bolsa del ladrón');
  if (dd.crop) out.push(`un círculo en el trigo (${{ road: 'ladrones', field: 'granjeros', city: 'caballeros' }[dd.crop]})`);
  if (fs.some(f => f.princess)) out.push('una princesa');
  if (n('field')) out.push(n('field') > 1 ? `${n('field')} campos` : 'un campo');
  const roles = [...new Set(fs.map(f => ROLE[f.t]).filter(Boolean))].filter(r => (r !== 'Granjero' || state?.opts.farmers) && (r !== 'Abad' || state?.opts.abbot));
  const list = out.length > 1 ? out.slice(0, -1).join(', ') + ' y ' + out.at(-1) : out[0];
  return `Tiene ${list}.` + (roles.length ? `<br>Después ${mine ? 'podés' : 'puede'} poner un ${roles.map(r => r.toLowerCase()).join(', un ').replace(/, un ([^,]+)$/, ' o un $1')}.` : '');
}
function optText(li, x, y) {
  if (li && typeof li === 'object') {
    if (li.princess != null) return '<b>Princesa</b>: echa a este caballero de la ciudad (vuelve a la mano de su dueño) y termina tu turno.';
    if (li.fairy != null) return '<b>Hada</b>: la ponés junto a esta figura tuya. No se la puede comer el dragón, sumás 1 al empezar cada turno y 3 cuando esa construcción puntúe.';
    if (li.wagon) return '<b>Carreta</b>: se muda a esta construcción sin terminar.';
    x = li.x; y = li.y; li = li.li;
  }
  if (li == null || !state?.last) return '';
  const tl = state.board[R.key(x ?? state.last.x, y ?? state.last.y)];
  return roleText(R.DEFS[tl.id].feats[li], selKind());
}
const KIND_PATH = { abbot: 'M10 100L90 100Q75 70 72 50Q70 43 66 40Q73 25 60 12L50 0L40 12Q27 25 34 40Q30 43 28 50Q25 70 10 100Z' };
const EXTRA_SVG = {
  mayor: c => `<svg viewBox="-4 -14 108 116" width="22" height="24"><path d="${MEEPLE_D2}" fill="${c}" stroke="#0006" stroke-width="3"/><rect x="34" y="-12" width="32" height="20" fill="#2b2420"/><rect x="24" y="6" width="52" height="6" fill="#2b2420"/></svg>`,
  wagon: c => `<svg viewBox="0 0 100 70" width="26" height="19"><rect x="8" y="12" width="74" height="30" rx="4" fill="${c}" stroke="#0006" stroke-width="3"/><path d="M82 30h16" stroke="#4a3220" stroke-width="5"/><circle cx="26" cy="52" r="14" fill="#4a3220"/><circle cx="66" cy="52" r="14" fill="#4a3220"/></svg>`,
  barn: c => `<svg viewBox="0 0 100 90" width="24" height="22"><path d="M8 40L50 8L92 40Z" fill="#6d3a24"/><rect x="16" y="38" width="68" height="46" fill="${c}" stroke="#0006" stroke-width="3"/><rect x="40" y="56" width="20" height="28" fill="#4a3220"/></svg>`,
  princess: () => `<svg viewBox="0 0 100 80" width="24" height="20"><path d="M10 70V25L30 45L50 10L70 45L90 25V70Z" fill="#f1c232" stroke="#6b4a10" stroke-width="5"/></svg>`,
  fairy: () => `<svg viewBox="0 0 100 100" width="22" height="22"><ellipse cx="30" cy="45" rx="24" ry="16" fill="#e8fff0" opacity=".8"/><ellipse cx="70" cy="45" rx="24" ry="16" fill="#e8fff0" opacity=".8"/><circle cx="50" cy="55" r="14" fill="#7dffb0"/></svg>`,
};
const PIG_SVG = c => `<svg viewBox="0 0 100 70" width="26" height="20"><ellipse cx="45" cy="38" rx="34" ry="22" fill="${c}" stroke="#0006" stroke-width="3"/><circle cx="80" cy="32" r="15" fill="${c}" stroke="#0006" stroke-width="3"/><ellipse cx="93" cy="34" rx="6" ry="8" fill="${c}" stroke="#0006" stroke-width="3"/><path d="M73 18l4-12 7 12z" fill="${c}"/><rect x="22" y="54" width="8" height="14" fill="${c}"/><rect x="56" y="54" width="8" height="14" fill="${c}"/></svg>`;
const kindSVG = (c, k, size = 22) => EXTRA_SVG[k] ? EXTRA_SVG[k](c) : k === 'pig' ? PIG_SVG(c)
  : `<svg viewBox="-4 -2 108 104" width="${k === 'big' ? size * 1.35 : size}" height="${k === 'big' ? size * 1.35 : size}"${k === 'builder' ? ' style="transform:scaleX(.8)"' : ''}><path d="${KIND_PATH[k] || MEEPLE_D2}" fill="${c}" stroke="#0006" stroke-width="3"/></svg>`;
const pickSVG = (c, big) => kindSVG(c, big ? 'big' : 'normal');
const KIND_NOTE = { normal: P => `te quedan ${P.meeples}`, big: () => 'cuenta como dos', abbot: () => 'monasterio o jardín', mayor: () => 'vale por los escudos', wagon: () => 'se muda al puntuar', builder: () => 'te da turno doble', pig: () => 'tu granjero cobra 4 por ciudad', barn: () => 'cobra los campos', princess: () => 'echa a un caballero', fairy: () => 'junto a una figura tuya' };
function renderExtra() {
  const el = $('#extraAct'), P = state.players[R.actor(state)];
  let h = '';
  if (state.phase === 'place' && canAct() && R.abbeySpots(state).length) h = `<button id="abbeyBtn" class="${abbeyMode ? 'on' : ''}"><span>${abbeyMode ? 'Elegí el hueco (o tocá de nuevo para cancelar)' : `Poner tu abadía en vez de esta ficha`}</span></button>`;
  if (state.phase === 'wagon' && canAct()) h = `<button id="wagonSkip"><span>No mudar la carreta</span></button>`;
  h += miniButtons();
  el.innerHTML = h;
  void P;
}
$('#extraAct').onclick = e => {
  const b = e.target.closest('[data-mini]');
  if (b) {
    const v = b.dataset.mini, [k, x, y] = v.split(':');
    if (k === 'ferry') dispatch({ type: 'ferry', a: +x, b: +y });
    else if (k === 'fig') { magicPick = x; sync(false); }
    else if (k === 'fly') dispatch({ type: 'fly' });
    else if (k === 'rob') dispatch({ type: 'robber', target: +x });
    else if (k === 'msg') dispatch({ type: 'message', take: x === '1' });
    else if (k === 'crop') dispatch({ type: 'crop', mode: x });
    return;
  }
  if (e.target.closest('#abbeyBtn')) { abbeyMode = !abbeyMode; sync(false); }
  else if (e.target.closest('#wagonSkip')) dispatch({ type: 'wagon', skip: true });
};
function renderPick() {
  const el = $('#pick');
  renderExtra();
  if (state.phase !== 'meeple' || !canAct()) { el.innerHTML = ''; return; }
  const P0 = state.players[state.cur], ks = availKinds(), sel = selKind(), ab = R.myAbbot(state);
  el.innerHTML = ks.map(k => `<button data-kind="${k}" class="${k === sel ? 'on' : ''}${(k === 'pig' || k === 'builder') && k !== sel ? ' glow' : ''}">${kindSVG(P0.color, k)}<span>${KIND_NAME[k]}<small>${KIND_NOTE[k](P0)}</small></span></button>`).join('') +
    (ks.includes('pig') && sel !== 'pig' ? '<div class="pickHint">🐷 <b>Podés poner el cerdo</b> en el campo donde ya tenés granjero: al final cobrás 4 por cada ciudad en vez de 3.</div>' : '') +
    (ks.includes('builder') && sel !== 'builder' ? '<div class="pickHint">🔨 <b>Podés poner el constructor</b> donde ya tenés un seguidor: cada vez que agrandes esa construcción jugás otra ficha.</div>' : '') +
    (ab ? `<button data-abbot="1" class="abbotBtn">${kindSVG(P0.color, 'abbot')}<span>Retirar el abad<small>cobrás ${R.abbotValue(state)} y termina el turno</small></span></button>` : '');
}

// ============ explicaciones de la tarjeta de cada jugador (al pasar el mouse o tocar) ============
const FIG_TIP = {
  big: 'Seguidor grande: vale por dos al ver quién tiene mayoría en una construcción.',
  abbot: 'Abad: va en un monasterio o un jardín. En tu turno, en vez de poner figura, lo podés retirar y cobrar lo que vale en ese momento.',
  mayor: 'Alcalde: va en una ciudad y su fuerza es la cantidad de escudos de esa ciudad (con 0 escudos no pesa).',
  wagon: 'Carreta: va en un camino, ciudad o monasterio. Cuando esa construcción puntúa, se puede mudar a otra sin terminar que esté conectada.',
  builder: 'Constructor: se pone en un camino o ciudad donde ya tenés un seguidor. Cada vez que agrandás esa construcción, jugás otra ficha (turno doble).',
  pig: 'Cerdo: se pone en un campo donde ya tenés un granjero. Si al final ganás ese campo, cobrás 4 por cada ciudad terminada en vez de 3.',
  barn: 'Granero: va en un campo de la ficha que ponés. Al final cobra los campos que toca, aunque otros tengan granjeros.',
};
const ROLE_TIP = {
  Caballero: 'Caballeros: seguidores en ciudades. Al cerrarse la ciudad cobran 2 por ficha y por escudo.',
  Ladrón: 'Ladrones: seguidores en caminos. Al cerrarse el camino cobran 1 por ficha.',
  Monje: 'Monjes: seguidores en monasterios. Cobran 9 cuando el monasterio queda rodeado de 8 fichas.',
  Granjero: 'Granjeros: seguidores acostados en campos. No vuelven hasta el final: ahí cobran 3 por cada ciudad terminada que toca su campo.',
  Abad: 'Abad en el tablero, en un monasterio o jardín.',
  Constructor: 'Constructor en el tablero: si agrandás su construcción, jugás otra ficha.',
  Cerdo: 'Cerdo en el tablero: tu granjero de ese campo cobra 4 por ciudad en vez de 3.',
  Alcalde: 'Alcalde en el tablero: pesa tanto como los escudos de su ciudad.',
  Carreta: 'Carreta en el tablero: al puntuar se muda a otra construcción conectada.',
  Granero: 'Granero en el tablero: cobra los campos al final.',
};
const tipEl = document.createElement('div'); tipEl.id = 'tip'; tipEl.hidden = true; document.body.appendChild(tipEl);
let tipFor = null;
function showTip(el) {
  tipFor = el; tipEl.innerHTML = el.dataset.tip; tipEl.hidden = false;
  const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  let x = r.left + r.width / 2 - w / 2, y = r.top - h - 8;
  if (y < 6) y = r.bottom + 8;
  tipEl.style.left = Math.max(6, Math.min(innerWidth - w - 6, x)) + 'px'; tipEl.style.top = y + 'px';
}
function hideTip() { tipFor = null; tipEl.hidden = true; }
document.addEventListener('pointerover', e => { if (e.pointerType === 'touch') return; const el = e.target.closest?.('[data-tip]'); if (el) showTip(el); else if (tipFor) hideTip(); });
document.addEventListener('click', e => { const el = e.target.closest?.('[data-tip]'); if (el && el !== tipFor) showTip(el); else hideTip(); });
setInterval(() => { if (tipFor && !tipFor.isConnected) { const k = tipFor.dataset.key, el = k && document.querySelector(`[data-key="${k}"]`); if (el) showTip(el); else hideTip(); } }, 300);
const tipAttr = (key, html) => `data-key="${key}" data-tip="${String(html).replace(/"/g, '&quot;')}"`;
// seguidores de cada jugador: los que tiene en la mano (llenos) y los que están en el tablero (huecos), y qué rol cumple cada uno
const ROLE_PL = { Ladrón: 'ladrones', Caballero: 'caballeros', Monje: 'monjes', Granjero: 'granjeros', Abad: 'abades', Constructor: 'constructores', Cerdo: 'cerdos', Alcalde: 'alcaldes', Carreta: 'carretas', Granero: 'graneros' };
const meepleIcon = (c, { off = false, size = 15, lying = false } = {}) =>
  `<svg viewBox="-4 -2 108 104" width="${size}" height="${size}" class="mi${lying ? ' lying' : ''}"><path d="${MEEPLE_D2}" fill="${off ? 'none' : c}" stroke="${off ? lighten(c) : c === '#2a2a30' ? '#8d8d99' : '#0005'}" stroke-width="${off ? 7 : 4}" opacity="${off ? 0.6 : 1}"/></svg>`;
function followersHTML(p, i) {
  const onBoard = state.meeples.filter(m => m.pl === i), kindOf = m => m.kind || (m.big ? 'big' : 'normal');
  const used = onBoard.filter(m => kindOf(m) === 'normal').length;
  const hand = `<span class="hand7" ${tipAttr(`h${i}`, `<b>Seguidores</b>: los llenos los tenés en la mano, los huecos están puestos en el tablero. Quedan ${7 - used} de 7.`)}>${Array.from({ length: 7 }, (_, k) => meepleIcon(p.color, { off: k >= 7 - used })).join('')}</span>`;
  const extra = [['big', 'Seguidor grande', 21], ['abbot', 'Abad', 17], ['mayor', 'Alcalde', 15], ['wagon', 'Carreta', 15], ['builder', 'Constructor', 15], ['pig', 'Cerdo', 15], ['barn', 'Granero', 15]]
    .filter(([k]) => (p[k === 'big' ? 'big' : k] || 0) + onBoard.filter(m => kindOf(m) === k).length > 0)
    .map(([k, t, sz]) => `<span class="bigp${p[k] > 0 ? '' : ' offk'}" ${tipAttr(`f${i}${k}`, `${FIG_TIP[k].replace(/^([^:]+):/, '<b>$1</b>:')}<br><i>${p[k] > 0 ? 'La tenés en la mano.' : 'Está puesta en el tablero.'}</i>`)}>${k === 'big' ? meepleIcon(p.color, { off: p.big <= 0, size: sz }) : kindSVG(p.color, k, sz)}</span>`).join('');
  const roles = {};
  for (const m of onBoard) {
    const k = kindOf(m), tl = state.board[R.key(m.x, m.y)];
    const r = { abbot: 'Abad', builder: 'Constructor', pig: 'Cerdo', mayor: 'Alcalde', wagon: 'Carreta', barn: 'Granero' }[k] || ROLE[R.DEFS[tl.id].feats[m.li].t];
    if (r) roles[r] = (roles[r] || 0) + 1;
  }
  const chips = Object.entries(roles).map(([r, n]) => `<span class="rc" ${tipAttr(`r${i}${r}`, ROLE_TIP[r] || r)}>${r === 'Cerdo' ? '' : meepleIcon(p.color, { size: 12, lying: r === 'Granjero' })}${n} ${n > 1 ? ROLE_PL[r] || r.toLowerCase() : r.toLowerCase()}</span>`).join('');
  const mini = (p.goldBars ? `<span class="rc" ${tipAttr(`g${i}`, `<b>Lingotes de oro</b>: al final valen 1 punto cada uno si tenés 1 a 3, 2 si tenés 4 a 6, 3 si tenés 7 a 9 y 4 si tenés 10 o más.`)}>oro ${p.goldBars}</span>` : '') + (p.robTarget >= 0 ? `<span class="rc" ${tipAttr(`t${i}`, `<b>Ladrón</b> (mini-expansión): está sobre ${esc(state.players[p.robTarget].name)}. La próxima vez que ese jugador cobre, se lleva la mitad. Si sigue ahí al final, +3.`)}>ladrón sobre ${esc(state.players[p.robTarget].name)}</span>` : '') + (state.opts.exp?.includes('messages') && p.track ? `<span class="rc" ${tipAttr(`m${i}`, '<b>Mensajes</b>: dónde están tus dos figuras en el marcador. Si en tu turno una cae en un múltiplo de 5, sacás un mensaje.')}>mensajes ${p.track[0]} · ${p.track[1]}</span>` : '');
  const crowns = mini + (state.king?.pl === i ? `<span class="rc crown" ${tipAttr(`k${i}`, `<b>Rey</b> (premio): lo tiene quien cerró la ciudad más grande hasta ahora (${state.king.size} fichas). Al final suma 1 por cada ciudad terminada del tablero. Lo pierde si alguien cierra una más grande.`)}>Rey</span>` : '') + (state.robber?.pl === i ? `<span class="rc crown" ${tipAttr(`b${i}`, `<b>Barón ladrón</b> (premio): lo tiene quien cerró el camino más largo hasta ahora (${state.robber.size} fichas). Al final suma 1 por cada camino terminado del tablero. Lo pierde si alguien cierra uno más largo.`)}>Barón ladrón</span>` : '') + (p.abbeyTile > 0 ? `<span class="rc" ${tipAttr(`a${i}`, '<b>Abadía</b>: tenés tu ficha de abadía sin jugar. En tu turno, en vez de la ficha que te tocó, podés ponerla en un hueco rodeado de fichas (botón "Poner tu abadía").')}>abadía</span>` : '');
  return `<div class="pw"><span class="hand">${hand}${extra}</span><span class="cnt">${p.meeples}/7</span></div>${chips || crowns ? `<div class="roles">${crowns}${chips}</div>` : ''}`;
}
// de quién es "lo tuyo": online tu asiento; en la misma compu, el jugador del turno
const mySeat = () => (net.mode ? Math.max(0, net.seat) : state.cur);
const openPl = new Set();
$('#players').addEventListener('click', e => { const el = e.target.closest('.pl'); if (!el || e.target.closest('[data-tip]')) return; const i = +el.dataset.pl; openPl.has(i) ? openPl.delete(i) : openPl.add(i); el.classList.toggle('open'); });
$('#mine').addEventListener('click', e => { if (e.target.id === 'btnTrack2') $('#track').classList.toggle('closed'); });
function updateHUD() {
  if (!state) return;
  const P = state.players, cur = P[state.cur];
  const goodsHTML = (p, i) => state.opts.exp?.includes('traders') ? `<div class="goods">${R.GOODS.map(k => `<span class="gd gd-${k}" ${tipAttr(`d${i}${k}`, `<b>${k[0].toUpperCase() + k.slice(1)}</b>: te la llevás al cerrar una ciudad que la tiene. Al final, quien tenga más de cada mercancía suma +10.`)}>${k} ${p.goods[k] || 0}</span>`).join('')}</div>` : '';
  const me = mySeat();
  $('#players').innerHTML = P.map((p, i) => `
    <div class="pl ${i === state.cur && state.phase !== 'over' ? 'on' : ''} ${openPl.has(i) ? 'open' : ''}" style="--pc:${p.color}" data-pl="${i}">
      <div class="pl-top ${net.mode && net.lobby[i] && net.lobby[i].online === false ? 'off-line' : ''}"><span class="dot"></span><span class="nm">${esc(p.name)}${net.mode && i === net.seat ? ' <span class="youtag">vos</span>' : ''}</span><span class="pc">${p.meeples}/7</span>${state.king?.pl === i ? '<span class="mini-tag">Rey</span>' : ''}${state.robber?.pl === i ? '<span class="mini-tag">Barón</span>' : ''}<span class="sc">${p.score}</span></div>
      <div class="pl-more">${followersHTML(p, i)}${goodsHTML(p, i)}</div>
    </div>`).join('');
  // a la derecha: solo lo tuyo
  const mp = P[me];
  $('#mine').innerHTML = mp ? `<div class="mine-top"><span class="dot" style="--pc:${mp.color}"></span><span class="nm">${net.mode ? 'Lo tuyo' : `Lo de ${esc(mp.name)}`}</span><b class="sc">${mp.score}</b></div>${followersHTML(mp, me)}${goodsHTML(mp, me)}<div class="mine-foot"><button id="btnTrack2" class="linkbtn">Ver tabla de puntos y fichas que quedan</button></div>` : '';
  updateTrack();
  const P0 = state.players[state.cur];
  renderPick();
  const riverPhase = state.phase === 'place' && state.current && R.DEFS[state.current].river;
  let msg = '';
  if (state.phase === 'over') msg = 'Partida terminada · <a href="#" id="showResults" style="color:var(--gold)">ver resultados</a>';
  else if (state.phase === 'dragon') { const a = P[R.actor(state)]; msg = `<span class="tag" style="background:#8f1d14">Dragón</span> <b style="color:${lighten(a.color)}">${esc(a.name)}</b> ${canAct() && net.mode ? '(vos) ' : ''}mueve al dragón · quedan ${state.dmove?.left} pasos`; }
  else if (state.phase === 'wagon') { const a = P[R.actor(state)]; msg = `<b style="color:${lighten(a.color)}">${esc(a.name)}</b> puede mudar su carreta`; }
  else if (MINI_PHASE[state.phase]) msg = `<b style="color:${lighten(cur.color)}">${esc(cur.name)}</b> · ${MINI_PHASE[state.phase]}`;
  else if (!canAct()) msg = `${net.watching ? '<span class="tag" style="background:#6b5638">Mirando</span> ' : ''}<b style="color:${lighten(cur.color)}">${esc(cur.name)}</b> está jugando…${net.code ? ` <span class="tag" style="background:#6b5638">Sala ${net.code}</span>` : ''}`;
  else if (state.phase === 'place') msg = `<b style="color:${lighten(cur.color)}">${esc(cur.name)}</b> · colocá la ficha${riverPhase ? ' <span class="tag">Fase del río</span>' : ''}`;
  else msg = `<b style="color:${lighten(cur.color)}">${esc(cur.name)}</b> · ${R.meepleSpots(state).length ? 'elegí un seguidor y dónde ponerlo, o terminá el turno' : 'terminá el turno'}`;
  $('#phase').innerHTML = msg;
  $('#left').textContent = `${R.remaining(state)} fichas`;
  const card = $('#tileCard');
  card.style.setProperty('--pc', cur.color);
  const alt = state.phase === 'dragon' || state.phase === 'wagon' || !!MINI_PHASE[state.phase];
  card.dataset.phase = alt ? 'meeple' : state.phase;
  card.classList.toggle('altphase', alt);
  if (state.phase === 'place' && state.current) drawPreview(state.current);
  const mine = canAct(), who = `<span class="dot" style="--pc:${cur.color}"></span>`;
  card.classList.toggle('waiting', !mine);
  $('#tileLabel').innerHTML = state.phase === 'meeple'
    ? (mine ? `${who}${net.mode ? 'Tus seguidores' : `Seguidores de ${esc(cur.name)}`}` : `${who}${esc(cur.name)} elige seguidor`)
    : mine ? `${who}${net.mode ? 'Tu ficha' : `Ficha de ${esc(cur.name)}`}` : `${who}Ficha de ${esc(cur.name)}`;
  $('#waitInfo').innerHTML = mine ? '' : state.phase === 'place' ? `Esperando a que ${esc(cur.name)} la coloque…` : `Esperando a que ${esc(cur.name)} termine el turno…`;
  $('#bagLeft').textContent = state.phase === 'place' ? `Quedan ${R.remaining(state)} en la bolsa` : '';
  $('#meepleInfo').innerHTML = MINI_PHASE[state.phase] ? (canAct() ? MINI_HELP[state.phase] || '' : `Esperá a que ${esc(cur.name)} decida…`) : state.phase === 'dragon' ? (canAct() ? 'Tocá una de las casillas rojas para mover al dragón. Se come las figuras de esa ficha.' : 'Esperá a que muevan al dragón…') : state.phase === 'wagon' ? (canAct() ? 'Tocá dónde querés mudar la carreta, o no la mudes.' : 'Esperá a que muevan la carreta…') : state.phase !== 'meeple' ? '' : !canAct() ? '' : R.meepleSpots(state).length ? '<b>1.</b> Elegí el seguidor. <b>2.</b> Tocá un círculo sobre la ficha.' : 'No hay lugar libre para un seguidor en esta ficha.';
  $('#tileInfo').innerHTML = state.phase === 'place' && state.current ? tileText(state.current, canAct()) : '';
  showOptInfo();
  $('#log').innerHTML = state.log.slice(-3).map(l => `<div>${esc(l)}</div>`).join('');
}
function drawPreview(id) {
  const pv = $('#preview'), g = pv.getContext('2d');
  g.clearRect(0, 0, pv.width, pv.height);
  g.drawImage(tileInfo(id).preview, 0, 0, pv.width, pv.height);
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const lighten = c => (c === '#2a2a30' ? '#b9b9c4' : c);

function popup(ev) {
  const el = document.createElement('div');
  el.className = 'pop';
  el.innerHTML = `+${ev.pts}<small>${esc(ev.label)}</small>`;
  el.style.color = lighten(state.players[ev.players[0]].color);
  $('#pops').appendChild(el);
  let pos;
  if (!ev.at) pos = controls.target.clone();
  else if (ev.at.li < 0) pos = new THREE.Vector3(ev.at.x, TOP, ev.at.y);
  else { try { pos = spotWorld(ev.at.x, ev.at.y, ev.at.li); } catch { pos = new THREE.Vector3(ev.at.x, 0, ev.at.y); } }
  if (ev.goods) el.innerHTML = `<small style="font-size:14px">${esc(ev.label)}</small>`;
  if (ev.at) toWorld(pos);
  pos.y += 0.3;
  pops.push({ el, pos, t: 0 });
}

function showOver() {
  if (!state || state.phase !== 'over') return;
  const ranked = state.players.map((p, i) => ({ ...p, i })).sort((a, b) => b.score - a.score);
  $('#ranking').innerHTML = ranked.map((p, k) => `<li style="--pc:${p.color}"><span class="pos">${k + 1}</span><span class="dot"></span><span class="nm">${esc(p.name)}</span><span class="sc">${p.score}</span></li>`).join('');
  // desglose: de dónde salió cada punto
  const cats = R.CATS.filter(c => ranked.some(p => p.byCat?.[c]));
  $('#breakdown').innerHTML = cats.length ? `<table><thead><tr><th></th>${cats.map(c => `<th>${c}</th>`).join('')}<th>Total</th></tr></thead><tbody>${ranked.map(p => `<tr style="--pc:${p.color}"><td><span class="dot"></span>${esc(p.name)}</td>${cats.map(c => `<td>${p.byCat?.[c] || '·'}</td>`).join('')}<td><b>${p.score}</b></td></tr>`).join('')}</tbody></table>` : '';
  const dur = gameElapsed();
  $('#duration').textContent = dur != null ? `La partida duró ${longDur(dur)} (${fmtDur(dur)}) · ${state.turn} turnos` : '';
  renderRematch();
  $('#over').hidden = false;
}

// ============ revancha ============
// Online: todos votan; si están todos arranca ya, si no a los 60 s arranca con los que dijeron que sí.
const REMATCH_MS = 60000;
let rematch = { votes: [], deadline: 0 };
function renderRematch() {
  const box = $('#rematchBox'); if (!box || !state) return;
  if (!net.mode) { box.innerHTML = `<button id="rematchBtn" class="big">¡Revancha!</button>`; return; }
  const lob = net.lobby.filter(p => p.online !== false);
  const voted = rematch.votes.includes(net.seat);
  const left = rematch.deadline ? Math.max(0, Math.ceil((rematch.deadline - Date.now()) / 1000)) : null;
  box.innerHTML = `<button id="rematchBtn" class="big" ${voted || net.watching ? 'disabled' : ''}>${voted ? '✓ Querés revancha' : '¡Revancha!'}</button>
    <div class="rm-list">${net.lobby.map((p, i) => p.online === false ? '' : `<span class="rm ${rematch.votes.includes(i) ? 'yes' : ''}" style="--pc:${p.color}">${rematch.votes.includes(i) ? '✓' : '…'} ${esc(p.name)}</span>`).join('')}</div>
    ${left != null ? `<p class="sub">${rematch.votes.length}/${lob.length} aceptaron · ${rematch.votes.length >= lob.length ? 'empieza ya' : `arranca en ${left} s con los que aceptaron`}</p>` : '<p class="sub">Si todos aceptan empieza enseguida; si no, al minuto arranca con los que dijeron que sí.</p>'}`;
}
$('#rematchBox').onclick = e => {
  if (!e.target.closest('#rematchBtn') || !state) return;
  if (!net.mode) return startRematch([...state.players.keys()]);
  if (net.mode === 'client') { net.host?.open && net.host.send({ t: 'rematch' }); return; }
  voteRematch(net.seat);
};
function voteRematch(seat) {
  if (!state || state.phase !== 'over' || seat < 0 || rematch.votes.includes(seat)) return;
  rematch.votes.push(seat);
  if (!rematch.deadline) rematch.deadline = Date.now() + REMATCH_MS;
  broadcast({ t: 'rematch', votes: rematch.votes, deadline: rematch.deadline });
  renderRematch();
  const online = net.lobby.map((p, i) => i).filter(i => net.lobby[i].online !== false);
  if (online.every(i => rematch.votes.includes(i))) startRematch(rematch.votes);
}
function startRematch(seatsIn) {
  const o = state.opts, keep = seatsIn.slice().sort((a, b) => a - b);
  if (keep.length < 2) { rematch = { votes: [], deadline: 0 }; broadcast({ t: 'rematch', votes: [], deadline: 0 }); toast('No alcanzan los jugadores para la revancha', '#c8372d', false); renderRematch(); return; }
  const base = net.mode ? keep.map(i => net.lobby[i]) : keep.map(i => state.players[i]);
  if (net.mode === 'host') {
    // los que no aceptaron quedan mirando
    for (const [id, c] of net.conns) if (!base.some(p => p.id === id)) (net.watchers ||= new Set()).add(id);
    net.lobby = base;
    net.seat = net.lobby.findIndex(p => p.id === 'host');
  }
  rematch = { votes: [], deadline: 0 };
  const st = R.newGame({ players: base.map(p => ({ name: p.name, color: p.color })), river: o.river, farmers: o.farmers, abbot: o.abbot, big: o.big, exp: o.exp, size: o.size, timer: o.timer });
  if (net.mode === 'host') broadcastLobby();
  begin(st);
  if (net.mode === 'host') broadcast({ t: 'state', state, now: Date.now(), fresh: true });
}
setInterval(() => {
  if (!state || state.phase !== 'over' || !rematch.deadline) return;
  if (!$('#over').hidden) renderRematch();
  if (net.mode === 'host' && Date.now() >= rematch.deadline) startRematch(rematch.votes);
}, 500);

// ============ guardado ============
function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch { } }
// las partidas guardadas con la versión 2 traían la semilla en el estado: se descartan
function loadSave() { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); return s && s.v === 3 ? s : null; } catch { return null; } }

// ============ pantalla de inicio ============
let setupPlayers = (() => {
  try { const s = JSON.parse(localStorage.getItem('comarca-players')); if (Array.isArray(s) && s.length >= 2) return s; } catch { }
  return [0, 1, 2, 3].map(i => ({ name: `Jugador ${i + 1}`, color: PALETTE[i] }));
})();
function renderSetup() {
  $('#count').innerHTML = [2, 3, 4, 5, 6].map(n => `<button class="${setupPlayers.length === n ? 'on' : ''}" data-n="${n}">${n}</button>`).join('');
  $('#plist').innerHTML = setupPlayers.map((p, i) => `
    <div class="prow"><button class="chip" data-i="${i}" style="background:${p.color}" title="Cambiar color"></button>
    <input data-i="${i}" value="${esc(p.name)}" maxlength="16"></div>`).join('');
  $('#continue').hidden = !loadSave() || setupMode !== 'local';
  if (typeof net !== 'undefined') {
    renderRoom();
    const online = setupMode === 'online';
    $('#optsBox').hidden = online && net.mode !== 'host';
    $('#start').hidden = online && net.mode !== 'host';
    $('#start').textContent = online ? `Empezar partida (${net.lobby.length} en la sala)` : 'Empezar partida';
    $('#start').disabled = online && net.lobby.length < 2;
  }
}
let setupSize = 'full', setupTimer = 0;
$('#pace').onclick = e => { const v = e.target.dataset.t; if (v == null) return; setupTimer = +v; $('#pace').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === v)); };
$('#size').onclick = e => { const v = e.target.dataset.size; if (!v) return; setupSize = v; $('#size').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.size === v)); };
$('#count').onclick = e => {
  const n = +e.target.dataset.n; if (!n) return;
  while (setupPlayers.length < n) { const c = PALETTE.find(c => !setupPlayers.some(p => p.color === c)); setupPlayers.push({ name: `Jugador ${setupPlayers.length + 1}`, color: c }); }
  setupPlayers.length = n; renderSetup();
};
$('#plist').oninput = e => { const i = e.target.dataset.i; if (i != null) setupPlayers[i].name = e.target.value; };
$('#plist').onclick = e => {
  const i = e.target.dataset.i; if (i == null || !e.target.classList.contains('chip')) return;
  const used = setupPlayers.map(p => p.color);
  let k = PALETTE.indexOf(setupPlayers[i].color);
  for (let t = 0; t < PALETTE.length; t++) { k = (k + 1) % PALETTE.length; if (!used.includes(PALETTE[k])) break; }
  setupPlayers[i].color = PALETTE[k]; renderSetup();
};
$('#start').onclick = () => {
  if (net.mode === 'host') return hostStart();
  if (net.mode === 'client') return;
  setupPlayers.forEach((p, i) => (p.name = p.name.trim() || `Jugador ${i + 1}`));
  try { localStorage.setItem('comarca-players', JSON.stringify(setupPlayers)); } catch { }
  const exp = [...document.querySelectorAll('[data-exp]:checked')].map(i => i.dataset.exp);
  begin(R.newGame({ players: setupPlayers, river: $('#optRiver').checked, farmers: $('#optFarmers').checked, abbot: $('#optAbbot').checked, big: $('#optBig').checked, exp, size: setupSize, timer: setupTimer }));
};
$('#continue').onclick = () => { const s = loadSave(); if (s) begin(s); };
// ============ menú de la partida (las tres rayas) ============
let menuConfirm = null;
function renderGameMenu() {
  const voting = resetVote.deadline > Date.now();
  $('#gameMenu').innerHTML = `
    <button data-m="back">Volver a la partida</button>
    <button data-m="rules">Reglas</button>
    <button data-m="tiles">Todas las fichas</button>
    <button data-m="reset" class="${menuConfirm === 'reset' ? 'warn' : ''}" ${net.watching || (voting && resetVote.votes.includes(net.seat)) ? 'disabled' : ''}>${menuConfirm === 'reset' ? (net.mode ? 'Sí, proponer reiniciar' : 'Sí, reiniciar desde cero') : net.mode ? (voting ? `Votación en curso (${resetVote.votes.length})` : 'Reiniciar partida (votación)') : 'Reiniciar partida'}</button>
    <button data-m="exit" class="${menuConfirm === 'exit' ? 'warn' : ''}">${menuConfirm === 'exit' ? (net.mode ? 'Sí, salir de la sala' : 'Sí, salir (queda guardada)') : 'Salir al menú principal'}</button>`;
}
$('#btnMenu').onclick = e => {
  e.stopPropagation();
  if (!state) { renderSetup(); $('#setup').hidden = false; return; }
  const el = $('#gameMenu'); menuConfirm = null; renderGameMenu(); el.hidden = !el.hidden;
};
document.addEventListener('pointerdown', e => { const el = $('#gameMenu'); if (!el.hidden && !el.contains(e.target) && !e.target.closest('#btnMenu')) el.hidden = true; });
$('#gameMenu').onclick = e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const m = b.dataset.m, el = $('#gameMenu');
  if (m === 'back') { el.hidden = true; return; }
  if (m === 'rules') { el.hidden = true; buildRules(); $('#help').hidden = false; return; }
  if (m === 'tiles') { el.hidden = true; showGallery(); return; }
  if (menuConfirm !== m) { menuConfirm = m; renderGameMenu(); return; } // segundo toque para confirmar
  el.hidden = true; menuConfirm = null;
  if (m === 'reset') return net.mode ? proposeReset() : restartSame();
  if (m === 'exit') return exitToMenu();
};
// salir al menú principal: en local la partida queda guardada; online te vas de la sala (si eras el anfitrión, otro toma el mando)
function exitToMenu() {
  if (net.mode) leaveNet(); else save(); // en local queda guardada para "Continuar partida"
  if (pov) exitPov(true);
  state = null; pendingProps = false; clearScene();
  board.visible = false; // el tablero no queda abierto detrás del menú
  $('#hud').hidden = true; $('#closeSetup').hidden = true;
  for (const id of ['#gameMenu', '#voteBar', '#povBar', '#soundPanel', '#tileInfoM', '#gallery', '#help', '#over']) { const el = $(id); if (el) el.hidden = true; }
  renderSetup(); $('#setup').hidden = false;
}
// reiniciar con los mismos jugadores y opciones
function restartSame() {
  if (!state) return;
  const o = state.opts, base = net.mode ? net.lobby : state.players;
  resetVote = { votes: [], deadline: 0, by: -1 };
  const st = R.newGame({ players: base.map(p => ({ name: p.name, color: p.color })), river: o.river, farmers: o.farmers, abbot: o.abbot, big: o.big, exp: o.exp, size: o.size, timer: o.timer });
  begin(st);
  toast('La partida se reinició desde cero', '#c9a227', false);
  if (net.mode === 'host') { broadcast({ t: 'resetVote', votes: [], deadline: 0, by: -1 }); broadcast({ t: 'state', state, now: Date.now(), fresh: true }); }
  renderVoteBar();
}
// votación para reiniciar (online): con la mayoría de los conectados se reinicia; si no, se cae a los 30 s
const RESET_MS = 30000;
let resetVote = { votes: [], deadline: 0, by: -1 };
function proposeReset() {
  if (net.mode === 'client') { net.host?.open && net.host.send({ t: 'resetVote' }); return; }
  voteReset(net.seat);
}
function voteReset(seat) {
  if (!state || seat < 0 || resetVote.votes.includes(seat)) return;
  if (!(resetVote.deadline > Date.now())) resetVote = { votes: [], deadline: Date.now() + RESET_MS, by: seat };
  resetVote.votes.push(seat);
  const online = net.lobby.filter(p => p.online !== false).length;
  if (resetVote.votes.length * 2 > online) return restartSame();
  broadcast({ t: 'resetVote', votes: resetVote.votes, deadline: resetVote.deadline, by: resetVote.by });
  renderVoteBar();
}
function renderVoteBar() {
  const el = $('#voteBar'), on = state && net.mode && resetVote.deadline > Date.now();
  el.hidden = !on; if (!on) return;
  const online = net.lobby.filter(p => p.online !== false).length, need = Math.floor(online / 2) + 1;
  const who = net.lobby[resetVote.by]?.name || 'Alguien', voted = resetVote.votes.includes(net.seat);
  el.innerHTML = `<b>${esc(who)}</b> propone reiniciar la partida · ${resetVote.votes.length}/${need} votos · ${Math.max(0, Math.ceil((resetVote.deadline - Date.now()) / 1000))} s
    ${voted || net.watching ? '<span class="muted">✓ votaste</span>' : '<button id="voteYes">Sí, reiniciar</button><button id="voteNo">No</button>'}`;
}
$('#voteBar').onclick = e => {
  if (e.target.id === 'voteYes') proposeReset();
  if (e.target.id === 'voteNo') $('#voteBar').hidden = true;
};
setInterval(() => {
  if (!resetVote.deadline) return;
  if (resetVote.deadline <= Date.now()) { resetVote = { votes: [], deadline: 0, by: -1 }; if (net.mode === 'host') broadcast({ t: 'resetVote', votes: [], deadline: 0, by: -1 }); }
  if (!$('#voteBar').hidden || resetVote.deadline) renderVoteBar();
}, 1000);
$('#closeSetup').onclick = () => { if (state) $('#setup').hidden = true; };
$('#btnHelp').onclick = () => ($('#help').hidden = false);
$('#help').onclick = e => { if (e.target.id === 'help' || e.target.dataset.close != null) $('#help').hidden = true; };
// ============ galería de fichas y ficha explicada ============
const SETS = [['Juego base', R.BASE], ['El Río', R.RIVER], ['Posadas y Catedrales', R.EXPANSIONS.inns], ['Comerciantes y Constructores', R.EXPANSIONS.traders], ['Rey y Ladrón', R.EXPANSIONS.king], ['La Princesa y el Dragón', R.EXPANSIONS.dragon], ['Abadía y Alcalde', [...R.EXPANSIONS.abbey, { ...R.DEFS.AB, count: 1 }]], ['Máquinas Voladoras', R.EXPANSIONS.flier], ['Los Transbordadores', R.EXPANSIONS.ferries], ['Las Minas de Oro', R.EXPANSIONS.gold], ['Mago y Bruja', R.EXPANSIONS.magic], ['Los Ladrones', R.EXPANSIONS.robbers], ['Círculos en el Trigo', R.EXPANSIONS.crop]];
const setOf = id => SETS.find(([, L]) => L.some(d => d.id === id))?.[0] || '';
const imgCache = {};
const tileImg = id => (imgCache[id] ||= tileInfo(id).preview.toDataURL('image/jpeg', 0.75));
function featureLines(id) {
  const d = R.DEFS[id], out = [];
  const seen = new Set();
  for (const ft of d.feats) {
    if (ft.t === 'river') { if (!seen.has('river')) out.push('<b>Río</b>: separa los campos y no se puede ocupar. Las fichas de río se juegan primero, siempre siguiendo el cauce.'); seen.add('river'); continue; }
    if (ft.t === 'garden') { out.push(roleText(ft, 'abbot')); continue; }
    const key = ft.t + (ft.inn ? 'i' : '') + (ft.cathedral ? 'c' : '') + (ft.good || '') + (ft.shield ? 's' : '') + (ft.t === 'field' && !ft.sides.length ? 'in' : '');
    if (seen.has(key)) continue; seen.add(key);
    let t = roleText(ft);
    if (ft.t === 'field' && !ft.sides.length) t = t.replace('en este campo', 'en este campo rodeado por la ciudad');
    if (ft.shield) t += ' Esta ciudad tiene <b>escudo</b>: suma como una ficha más.';
    if (t) out.push(t);
  }
  if (d.spring) out.unshift('<b>Nacimiento del río</b>: es la ficha inicial cuando se juega con el río.');
  if (d.lake) out.unshift('<b>Lago</b>: es la última ficha del río.');
  if (d.bridge) out.push('<b>Puente</b>: el camino cruza sin cortarse.');
  if (d.volcano) out.unshift('<b>Volcán</b>: al ponerla, el dragón aparece acá. En esta ficha no se puede poner seguidor.');
  if (d.dragon) out.unshift('<b>Dragón</b>: al ponerla, el dragón se mueve 6 casillas (cada jugador elige un paso, empezando por vos) y se come las figuras de las fichas por las que pasa. No vuelve atrás ni entra donde está el hada.');
  if (d.portal) out.unshift('<b>Portal mágico</b>: en vez de poner tu seguidor en esta ficha, podés ponerlo en cualquier construcción sin terminar y libre del tablero.');
  if (d.feats.some(f => f.princess)) out.unshift('<b>Princesa</b>: si esta ficha agranda una ciudad con caballeros, en vez de poner seguidor podés echar a uno de ellos.');
  if (d.feats.some(f => f.tunnel)) out.push('<b>Túnel</b>: el camino pasa por debajo de la ciudad sin cortarse.');
  if (d.feats.some(f => f.well)) out.push('<b>Aldea con pozo</b>: el camino sigue para los tres lados, no termina acá.');
  if (d.abbeyTile) out.unshift('<b>Abadía</b>: cada jugador tiene una. En vez de jugar la ficha que robaste la ponés en un hueco rodeado por las 4 fichas: encaja con todo y cierra los caminos y ciudades que toca.');
  return out;
}
function showTileInfo(id) {
  const d = R.DEFS[id], copies = d.count;
  $('#tileInfoBody').innerHTML = `<h3>${esc(d.name || id)}</h3><div class="meta">${esc(setOf(id))} · ${copies === 1 ? '1 copia' : `${copies} copias`} en la caja</div><img src="${tileImg(id)}" alt=""><ul>${featureLines(id).map(l => `<li>${l}</li>`).join('')}</ul>`;
  $('#tileInfoM').hidden = false;
}
function showGallery() {
  if (!$('#galleryBody').childElementCount) {
    $('#galleryBody').innerHTML = SETS.map(([name, L]) => `<div class="gset">${name} · ${L.reduce((a, d) => a + d.count, 0)} fichas</div><div class="ggrid">${L.map(d => `<button class="gtile" data-id="${d.id}"><img loading="lazy" src="${tileImg(d.id)}" alt=""><b>${esc(d.name || d.id)}</b>×${d.count}</button>`).join('')}</div>`).join('');
  }
  $('#gallery').hidden = false;
}
$('#galleryBody').onclick = e => { const b = e.target.closest('.gtile'); if (b) showTileInfo(b.dataset.id); };
$('#gallery').onclick = e => { if (e.target.id === 'gallery' || e.target.dataset.close != null) { $('#gallery').hidden = true; if (location.hash === '#losetas') history.replaceState(null, '', location.pathname + location.search); } };
$('#tileInfoM').onclick = e => { if (e.target.id === 'tileInfoM' || e.target.dataset.close != null) $('#tileInfoM').hidden = true; };
$('#openGallery').onclick = () => { $('#help').hidden = true; showGallery(); };
$('#btnTileInfo').onclick = () => { if (state?.current) showTileInfo(state.current); };
if (location.hash === '#losetas' || location.hash === '#fichas') setTimeout(showGallery, 300);
addEventListener('hashchange', () => { if (location.hash === '#losetas' || location.hash === '#fichas') showGallery(); });
// ---------- tabla de puntos (recorrido de 50 casillas) ----------
const TRK = (() => {
  const Wc = 14, Hc = 13, out = [];
  for (let c = 0; c < Wc; c++) out.push([c, 0]);
  for (let r = 1; r < Hc; r++) out.push([Wc - 1, r]);
  for (let c = Wc - 2; c >= 0; c--) out.push([c, Hc - 1]);
  for (let r = Hc - 2; r >= 1; r--) out.push([0, r]);
  return out;
})();
const CELL = 19;
$('#trackGrid').innerHTML = TRK.map(([c, r], i) => `<div class="tc ${i % 5 === 0 ? 'five' : ''}" style="left:${c * CELL}px;top:${r * CELL}px">${i % 10 === 0 ? i : ''}</div>`).join('') + '<div id="trackPawns"></div><div id="trackLegend"></div>';
function updateTrack() {
  if (!state) return;
  const meIdx = net.mode ? net.seat : state.cur, me = state.players[meIdx];
  if (me) $('#me').innerHTML = `<span class="dot" style="--pc:${me.color}"></span>${net.mode ? 'Tus puntos' : `Puntos de ${esc(me.name)}`} · ${me.meeples} seguidores${me.big ? ' + grande' : ''}<b>${me.score}</b>`;
  updateBag();
  const byCell = {};
  $('#trackPawns').innerHTML = state.players.map((p, i) => {
    const cell = p.score % 50, k = (byCell[cell] = (byCell[cell] || 0) + 1) - 1;
    const [c, r] = TRK[cell];
    return `<div class="tk" style="--pc:${p.color};left:${c * CELL + 3 + (k % 2) * 6}px;top:${r * CELL + 3 + Math.floor(k / 2) * 6 - (k % 2) * 2}px" title="${esc(p.name)}: ${p.score}"></div>`;
  }).join('');
  $('#trackLegend').innerHTML = [...state.players].map((p, i) => ({ ...p, i })).sort((a, b) => b.score - a.score).map(p => {
    const laps = Math.floor(p.score / 50);
    return `<div class="lg" style="--pc:${p.color}"><span class="dot"></span><span class="nm">${esc(p.name)}</span>${Array.from({ length: laps }, () => '<span class="lap">50</span>').join('')}<b>${p.score}</b></div>`;
  }).join('');
}
$('#btnTrack').onclick = () => $('#track').classList.toggle('closed');
function toast(text, color, badge = /vuelta/.test(text)) {
  const el = document.createElement('div'); el.className = 'toast'; el.style.setProperty('--pc', color);
  el.innerHTML = `${badge ? '<span class="lap big">50</span>' : `<span class="dot" style="--pc:${color}"></span>`}${esc(text)}`;
  document.body.appendChild(el); setTimeout(() => el.remove(), 3200);
}
$('#pick').onclick = e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.abbot) { dispatch({ type: 'abbot' }); return; }
  pickKind = b.dataset.kind; sync(false); updateHUD();
};
function showOptInfo() {
  const k = state?.phase === 'meeple' && canAct() ? selKind() : '';
  const t = state && state.phase === 'meeple' ? optText(hoverOpt) || (k === 'princess' ? 'Tocá el caballero marcado con la <b>corona</b> para echarlo de la ciudad.' : k === 'fairy' ? 'Tocá la figura tuya marcada para ponerle el <b>hada</b> al lado.' : '') : ''; $('#roleInfo').innerHTML = t || (state?.phase === 'meeple' && canAct() && R.meepleSpots(state).length ? 'Pasá el mouse por un círculo para ver qué hace esa figura.' : ''); }

// ---------- zoom rápido ----------
let zoomGoal = null;
function zoomBy(f) {
  const d = (zoomGoal ?? camera.position.distanceTo(controls.target)) * f;
  zoomGoal = Math.min(controls.maxDistance, Math.max(controls.minDistance, d));
}
$('#zoomIn').onclick = () => zoomBy(0.6);
$('#zoomOut').onclick = () => zoomBy(1.65);
controls.addEventListener('start', () => { zoomGoal = null; camFly = null; });
controls.zoomSpeed = 1.6;
addEventListener('keydown', e => { if (e.target.tagName === 'INPUT') return; if (e.key === '+' || e.key === '=') zoomBy(0.6); if (e.key === '-' || e.key === '_') zoomBy(1.65); });

$('#viewMap').onclick = () => { $('#over').hidden = true; for (const p of pops) p.el.remove(); pops.length = 0; };
$('#phase').onclick = e => { if (e.target.id === 'showResults') { e.preventDefault(); showOver(); } };
$('#again').onclick =() => { $('#over').hidden = true; renderSetup(); $('#setup').hidden = false; };

// ============ panel lateral: fichas que quedan ============
$('.sidetabs').onclick = e => {
  const t = e.target.dataset.tab; if (!t) return;
  $('.sidetabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $('#trackGrid').hidden = t !== 'score'; $('#bagGrid').hidden = t !== 'bag';
  $('#track').classList.remove('closed');
};
const thumbCache = {};
function thumb(id) {
  if (thumbCache[id]) return thumbCache[id];
  const c = document.createElement('canvas'); c.width = c.height = 96;
  c.getContext('2d').drawImage(tileInfo(id).preview, 0, 0, 96, 96);
  return (thumbCache[id] = c.toDataURL('image/jpeg', 0.8));
}
let bagKey = '';
function updateBag() {
  if ($('#bagGrid').hidden && bagKey) return;
  const ids = [...state.riverDeck, ...state.deck], cnt = {};
  for (const id of ids) cnt[id] = (cnt[id] || 0) + 1;
  const order = Object.keys(R.DEFS).filter(id => cnt[id]);
  const k = order.map(id => id + cnt[id]).join();
  if (k === bagKey) return; bagKey = k;
  $('#bagGrid').innerHTML = `<div class="bagnote">${ids.length} fichas en la bolsa${state.current ? ' · más la que está en juego' : ''}</div>` +
    order.map(id => `<div class="bag ${R.DEFS[id].river ? 'river' : ''}"><img src="${thumb(id)}" alt=""><span>×${cnt[id]}</span></div>`).join('');
}

// ============ reglas ilustradas ============
const MEEPLE_PATH = new Path2D(MEEPLE_D2);
function drawPawn2d(g, x, y, color, r) {
  g.save(); g.translate(x, y);
  g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(2, r * 1.05, r * 1.1, r * 0.3, 0, 0, 7); g.fill();
  const k = r * 2.2 / 100; g.translate(-50 * k, -r * 1.15); g.scale(k, k);
  g.fillStyle = color; g.strokeStyle = '#fff'; g.lineWidth = 2 / k * 0.5 * 2; g.lineJoin = 'round';
  g.fill(MEEPLE_PATH); g.stroke(MEEPLE_PATH);
  g.restore();
}
function ruleCanvas(cols, rows, items, cell = 110) {
  const c = document.createElement('canvas'); c.width = cols * cell; c.height = rows * cell;
  const g = c.getContext('2d');
  g.fillStyle = '#6e4423'; g.fillRect(0, 0, c.width, c.height);
  for (const it of items) {
    const x0 = it.x * cell, y0 = it.y * cell;
    if (it.ghost) {
      g.fillStyle = 'rgba(255,233,168,.12)'; g.fillRect(x0 + 4, y0 + 4, cell - 8, cell - 8);
      g.strokeStyle = 'rgba(255,233,168,.7)'; g.setLineDash([6, 5]); g.lineWidth = 2; g.strokeRect(x0 + 4, y0 + 4, cell - 8, cell - 8); g.setLineDash([]);
      if (it.text) { g.fillStyle = '#ffe9a8'; g.font = `700 ${cell * 0.22}px Cinzel, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(it.text, x0 + cell / 2, y0 + cell / 2); }
      continue;
    }
    const info = tileInfo(it.id);
    g.save(); g.translate(x0 + cell / 2, y0 + cell / 2); g.rotate((it.r || 0) * Math.PI / 2);
    g.drawImage(info.preview, -cell / 2 + 1, -cell / 2 + 1, cell - 2, cell - 2); g.restore();
    if (it.pawn != null) { const sp = rotPt(info.spots[it.pawn], it.r || 0); drawPawn2d(g, x0 + sp[0] * cell, y0 + sp[1] * cell, it.color || '#c8372d', cell * 0.12); }
  }
  for (const it of items) if (it.badge) {
    g.fillStyle = 'rgba(20,14,9,.85)'; const bw = cell * 0.9;
    g.fillRect(it.x * cell + (cell - bw) / 2, it.y * cell + cell - 30, bw, 24);
    g.fillStyle = '#e9c46a'; g.font = '700 14px "Alegreya Sans"'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(it.badge, it.x * cell + cell / 2, it.y * cell + cell - 18);
  }
  return c;
}
let rulesBuilt = false;
function buildRules() {
  if (rulesBuilt) return; rulesBuilt = true;
  const S = [
    ['Tu turno', ruleCanvas(3, 2, [{ id: 'V', x: 0, y: 1, r: 2 }, { id: 'U', x: 1, y: 1, r: 1 }, { ghost: true, x: 2, y: 1, text: '?' }, { ghost: true, x: 1, y: 0 }]),
      '<p><b>1.</b> Robás una ficha y la colocás junto a otra. <b>Todos los bordes tienen que coincidir</b>: ciudad con ciudad, camino con camino, pasto con pasto.</p><p><b>2.</b> Podés poner un seguidor en esa ficha: <b>ladrón</b> en un camino, <b>caballero</b> en una ciudad, <b>monje</b> en un monasterio o <b>granjero</b> en un campo, si nadie ocupa ya ese lugar.</p><p><b>3.</b> Se cobra todo lo que quedó terminado y esos seguidores vuelven a tu mano.</p>'],
    ['El río', ruleCanvas(2, 3, [{ id: 'RA', x: 1, y: 0 }, { id: 'RF', x: 1, y: 1 }, { id: 'RG', x: 1, y: 2, r: 3 }, { id: 'RL', x: 0, y: 2, r: 1 }]),
      '<p>La partida arranca en el <b>nacimiento</b>. Las primeras 12 fichas son de río y siempre continúan el cauce. La última es el <b>lago con monasterio</b>.</p><p>El río no puede doblar dos veces seguidas para el mismo lado.</p>'],
    ['Ciudades', ruleCanvas(2, 2, [{ id: 'E', x: 0, y: 0, r: 2 }, { id: 'E', x: 0, y: 1, r: 0, pawn: 0, badge: '4 puntos' }, { id: 'M', x: 1, y: 1, r: 1 }]),
      '<p>Una ciudad está completa cuando su muralla queda cerrada.</p><p><b>2 puntos por ficha</b> y <b>2 por cada escudo</b>. Si al final quedó abierta, vale la mitad.</p>'],
    ['Caminos', ruleCanvas(1, 3, [{ id: 'A', x: 0, y: 0 }, { id: 'U', x: 0, y: 1, pawn: 0, color: '#2f63c4' }, { id: 'W', x: 0, y: 2, r: 2, badge: '3 puntos' }]),
      '<p>Un camino se termina cuando sus dos puntas llegan a un cruce, una ciudad, un monasterio o se cierra sobre sí mismo.</p><p><b>1 punto por ficha</b>, terminado o no.</p>'],
    ['Monasterios', ruleCanvas(3, 3, [{ ghost: true, x: 0, y: 0 }, { ghost: true, x: 1, y: 0 }, { ghost: true, x: 2, y: 0 }, { ghost: true, x: 0, y: 1 }, { id: 'B', x: 1, y: 1, pawn: 0, color: '#1f8f52' }, { ghost: true, x: 2, y: 1 }, { ghost: true, x: 0, y: 2 }, { ghost: true, x: 1, y: 2 }, { ghost: true, x: 2, y: 2 }], 80),
      '<p>Cuando el monasterio queda rodeado por las <b>8 fichas</b> de alrededor, da <b>9 puntos</b>. Si no se completa, al final vale 1 por cada ficha (él incluido).</p>'],
    ['Campos', ruleCanvas(2, 2, [{ id: 'E', x: 0, y: 0, r: 2 }, { id: 'E', x: 0, y: 1, pawn: 1, color: '#e2a521' }, { id: 'V', x: 1, y: 1, r: 2 }, { id: 'U', x: 1, y: 0 }]),
      '<p>Los granjeros se quedan acostados en el campo hasta el final. Cada campo da <b>3 puntos por cada ciudad completa</b> que toque.</p><p>Caminos, ríos y murallas dividen los campos.</p>'],
    ['Mayoría', ruleCanvas(3, 1, [{ id: 'U', x: 0, y: 0, r: 1, pawn: 0 }, { id: 'U', x: 1, y: 0, r: 1 }, { id: 'U', x: 2, y: 0, r: 1, pawn: 0, color: '#2f63c4' }]),
      '<p>Si al unir fichas dos seguidores terminan en el mismo camino o ciudad, cobra <b>quien tenga más</b>. Si empatan, cobran todos los empatados.</p>'],
    ['El Abad', ruleCanvas(2, 1, [{ id: 'Eg', x: 0, y: 0, r: 0 }, { id: 'B', x: 1, y: 0 }]),
      '<p>Cada jugador tiene un <b>abad</b> que solo va en <b>monasterios</b> o <b>jardines</b>. Cobra 9 cuando quedan rodeados por las 8 fichas.</p><p>En tu turno, en vez de poner un seguidor, podés <b>retirarlo</b> y cobrar 1 punto por cada ficha alrededor (él incluido).</p>'],
    ['Posadas y Catedrales', ruleCanvas(3, 1, [{ id: 'IA', x: 0, y: 0 }, { id: 'IK', x: 1, y: 0 }, { id: 'IH', x: 2, y: 0 }]),
      '<p><b>Posada</b>: el camino cerrado vale <b>2 por ficha</b>, pero 0 si al final queda abierto.</p><p><b>Catedral</b>: la ciudad cerrada vale <b>3 por ficha y por escudo</b>, pero 0 si queda abierta.</p><p>El <b>seguidor grande</b> cuenta como dos para ver quién tiene más.</p>'],
    ['Comerciantes y Constructores', ruleCanvas(3, 1, [{ id: 'TQ', x: 0, y: 0 }, { id: 'TG', x: 1, y: 0 }, { id: 'TM', x: 2, y: 0 }]),
      '<p><b>Vino, trigo y tela</b>: se las lleva quien cierra la ciudad, aunque no tenga seguidores ahí. Al final, <b>+10</b> al que más tenga de cada una.</p><p><b>Constructor</b>: va en un camino o ciudad donde ya tenés un seguidor. Cada vez que lo agrandás, jugás <b>otro turno</b>.</p><p><b>Cerdo</b>: va en un campo con tu granjero; al final cobrás <b>4 por ciudad</b> en vez de 3.</p>'],
    ['Música', null,
      '<p id="musicCredits">Temas con licencias libres, descargados de chosic.com (lista armada por Patoje para su juego Agartha):</p><ul class="credits">' + TRACKS.map(t => `<li><b>${t.title}</b> · ${t.author} <small>(${t.license})</small></li>`).join('') + '</ul><p><small>Licencias: <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> · <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener">CC BY 3.0</a> · <a href="https://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener">CC0</a></small></p>'],
    ['Rey y Ladrón', ruleCanvas(3, 1, [{ id: 'K1', x: 0, y: 0 }, { id: 'K5', x: 1, y: 0 }, { id: 'K3', x: 2, y: 0 }]),
      '<p>Quien cierra la <b>ciudad más grande</b> hasta el momento se queda con el <b>Rey</b>; quien cierra el <b>camino más largo</b>, con el <b>Barón ladrón</b> (no confundir con los ladrones, que son seguidores en caminos). Pasan de mano cuando alguien cierra uno más grande.</p><p>Al final, el Rey suma 1 por cada ciudad terminada del tablero y el Barón ladrón 1 por cada camino terminado.</p>'],
    ['La Princesa y el Dragón', ruleCanvas(3, 1, [{ id: 'P1', x: 0, y: 0 }, { id: 'P14', x: 1, y: 0 }, { id: 'P11', x: 2, y: 0 }]),
      '<p><b>Volcán</b>: el dragón aparece ahí. <b>Ficha con dragón</b>: se mueve 6 casillas, un paso por jugador empezando por quien la puso, y se come todas las figuras de las fichas que pisa.</p><p><b>Hada</b>: en vez de poner seguidor, la ponés junto a una figura tuya. La protege del dragón, te da 1 punto al empezar cada turno y 3 cuando esa construcción puntúa.</p><p><b>Princesa</b>: en vez de poner seguidor, echás a un caballero de esa ciudad. <b>Portal mágico</b>: podés poner el seguidor en cualquier lugar libre y sin terminar del tablero.</p>'],
    ['Abadía y Alcalde', ruleCanvas(3, 1, [{ id: 'AB', x: 0, y: 0 }, { id: 'M1', x: 1, y: 0 }, { id: 'M11', x: 2, y: 0 }]),
      '<p><b>Abadía</b>: una por jugador. En vez de jugar la ficha robada la ponés en un hueco rodeado por 4 fichas; cierra todo lo que toca y es un monasterio.</p><p><b>Alcalde</b>: solo en ciudades; cuenta 1 por cada escudo. <b>Carreta</b>: en camino, ciudad o monasterio; cuando puntúa se puede mudar a algo sin terminar de al lado.</p><p><b>Granero</b>: en un campo. Los granjeros que haya cobran ya y se van; al final el granero cobra 4 por ciudad completa del campo.</p>'],
    ['Tabla de puntos', null,
      '<p>Cada vez que alguien pasa los 50 puntos recibe una <span class="lap">50</span> y sigue dando vueltas. La tabla está en el panel de la derecha, junto con las fichas que quedan en la bolsa.</p><p><b>Controles:</b> clic en una casilla brillante para colocar · <b>R</b>/<b>Q</b> rotar · <b>WASD</b>, flechas o arrastrar para mover · clic derecho para girar · <b>+</b>/<b>−</b> o rueda para zoom · <b>C</b> ver el tablero · <b>V</b> mirar a los jugadores · <b>Espacio</b> terminar turno.</p>'],
  ];
  const body = $('#rulesBody'); body.innerHTML = '';
  for (const [title, cv, html] of S) {
    const sec = document.createElement('div'); sec.className = 'rsec';
    if (cv) sec.appendChild(cv); else sec.style.gridTemplateColumns = '1fr';
    const txt = document.createElement('div'); txt.innerHTML = `<h3>${title}</h3>${html}`; sec.appendChild(txt);
    body.appendChild(sec);
  }
}
$('#btnHelp').onclick = () => { buildRules(); $('#help').hidden = false; };

// ============ online: salas con código (PeerJS, sin servidor propio) ============
const net = { mode: null, peer: null, conns: new Map(), host: null, code: null, seat: 0, lobby: [], started: false };
const PEER_PREFIX = 'comarca-sala-';
// Relay (TURN) de Metered para cuando dos casas no logran conectarse directo (routers con NAT estricto).
// Las credenciales quedan públicas: lo peor que puede pasar es que alguien gaste el cupo gratis.
const TURN = { username: '24c02eeeaadce473011d9afa', credential: 'TAAyEDRHBJz/uJok' };
const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun.relay.metered.ca:80'] },
  { urls: 'turn:global.relay.metered.ca:80', ...TURN },
  { urls: 'turn:global.relay.metered.ca:80?transport=tcp', ...TURN },
  { urls: 'turn:global.relay.metered.ca:443', ...TURN },
  { urls: 'turns:global.relay.metered.ca:443?transport=tcp', ...TURN },
];
// ?relay=1 obliga a pasar todo por el relay (para probarlo)
const FORCE_RELAY = new URLSearchParams(location.search).has('relay');
async function peerOptions() {
  return { config: { iceServers: ICE_SERVERS, ...(FORCE_RELAY ? { iceTransportPolicy: 'relay' } : {}) } };
}
const netMsg = t => ($('#netMsg').textContent = t || '');
function genCode() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from({ length: 5 }, () => A[Math.floor(Math.random() * A.length)]).join(''); }
function myName() { const n = $('#onName').value.trim(); if (n) try { localStorage.setItem('comarca-name', n); } catch { } return n; }
function leaveNet() { try { net.peer?.destroy(); } catch { } Object.assign(net, { mode: null, peer: null, conns: new Map(), host: null, code: null, seat: 0, lobby: [], started: false }); renderSetup(); }
function setMode(m) {
  $('#modeTabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  $('#localBox').hidden = m !== 'local'; $('#onlineBox').hidden = m !== 'online';
  setupMode = m; renderSetup();
}
let setupMode = 'local';
$('#modeTabs').onclick = e => { const m = e.target.dataset.mode; if (!m) return; if (m === 'local' && net.mode && !net.started) leaveNet(); setMode(m); };

function renderRoom() {
  const inRoom = !!net.mode && !!net.code && (net.mode === 'host' || net.lobby.length > 0);
  $('#onJoin').hidden = inRoom; $('#onRoom').hidden = !inRoom;
  if (!inRoom) return;
  $('#roomCode').textContent = net.code;
  $('#roomPlayers').innerHTML = net.lobby.map((p, i) => `<div class="rp ${p.online === false ? 'off-line' : ''}" style="--pc:${p.color}">${i === net.seat && !net.started ? '<button class="dot pick" data-color="1" title="Cambiar mi color"></button>' : '<span class="dot"></span>'}<span class="nm">${esc(p.name)}${i === net.seat ? ' <span class="youtag">vos</span>' : ''}</span><span class="host">${i === 0 ? 'crea la sala' : p.online === false ? 'desconectado' : ''}</span></div>`).join('');
  $('#roomWait').hidden = net.mode !== 'client';
}

// cambiar el color en la sala: el anfitrión le asigna el siguiente color libre
function cycleColor(i) {
  if (net.mode !== 'host' || net.started || i < 0 || !net.lobby[i]) return;
  const used = net.lobby.map(p => p.color);
  let k = PALETTE.indexOf(net.lobby[i].color);
  for (let t = 0; t < PALETTE.length; t++) { k = (k + 1) % PALETTE.length; if (!used.includes(PALETTE[k])) break; }
  net.lobby[i].color = PALETTE[k];
  broadcastLobby();
}
$('#roomPlayers').onclick = e => {
  if (!e.target.closest('[data-color]')) return;
  if (net.mode === 'host') cycleColor(net.seat); else net.host?.open && net.host.send({ t: 'color' });
};
async function createRoom() {
  if (typeof Peer === 'undefined') return netMsg('No se pudo cargar la librería online (PeerJS). Revisá tu conexión.');
  const name = myName(); if (!name) return netMsg('Poné tu nombre primero.');
  netMsg('Creando sala…');
  net.mode = 'host'; net.code = genCode(); net.seat = 0;
  net.lobby = [{ name, color: PALETTE[0], id: 'host', online: true }];
  const opts = await peerOptions();
  if (net.mode !== 'host') return;
  const peer = (net.peer = new Peer(PEER_PREFIX + net.code, opts));
  peer.on('open', () => { peer.wasOpen = true; netMsg(location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? 'Ojo: el juego está en localhost. Para que tus amigos entren, el juego tiene que estar publicado en una dirección pública.' : ''); renderSetup(); });
  peer.on('error', e => {
    if (e.type === 'unavailable-id' && !peer.wasOpen) { peer.destroy(); net.mode = null; return createRoom(); }
    if (e.type === 'unavailable-id' || ['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected'].includes(e.type)) return keepHostReachable(peer);
    netMsg('Error de conexión: ' + e.type);
  });
  hostPeerEvents(peer);
}
// Lo que hace el anfitrión con su conexión (se usa al crear la sala y al tomar el mando si se va el anfitrión)
function hostPeerEvents(peer) {
  // Si el navegador corta la conexión con el servidor de encuentro (pestaña en segundo plano,
  // celular que cambia de app, wifi que parpadea), los que ya están siguen conectados pero nadie
  // nuevo puede encontrar la sala. Volvemos a registrarla enseguida y cada vez que la pestaña vuelve.
  peer.on('disconnected', () => keepHostReachable(peer));
  peer.on('connection', conn => {
    conn.lastSeen = Date.now();
    conn.on('data', m => { conn.lastSeen = Date.now(); if (m.t !== 'ping') hostOnData(conn, m); });
    conn.on('close', () => dropConn(conn));
  });
}
function dropConn(conn) {
  if (net.conns.get(conn.peer) !== conn) return;
  const i = net.lobby.findIndex(p => p.id === conn.peer);
  net.conns.delete(conn.peer);
  try { conn.close(); } catch { }
  if (i < 0) return;
  if (net.started) net.lobby[i].online = false; else net.lobby.splice(i, 1);
  broadcastLobby(); if (state) updateHUD();
}
let reconnectTimer = 0;
function keepHostReachable(peer, delay = 800) {
  if (net.mode !== 'host' || net.peer !== peer || peer.destroyed || !peer.disconnected) return;
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    if (net.peer !== peer || peer.destroyed || !peer.disconnected) return;
    try { peer.reconnect(); } catch { }
    keepHostReachable(peer, Math.min(delay * 2, 8000)); // si sigue sin red, reintenta con espera creciente
  }, delay);
}
setInterval(() => { if (net.peer) keepHostReachable(net.peer); }, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && net.peer) keepHostReachable(net.peer, 0); });
window.addEventListener('online', () => { if (net.peer) keepHostReachable(net.peer, 0); });

function hostOnData(conn, m) {
  if (m.t === 'hello') {
    let p = net.lobby.find(q => q.name === m.name && q.online === false);
    if (!p && net.started) {
      // la partida ya empezó: entra a mirar
      net.conns.set(conn.peer, conn); (net.watchers ||= new Set()).add(conn.peer);
      conn.send({ t: 'welcome', seat: -1, code: net.code, watching: true }); conn.send({ t: 'state', state, now: Date.now() });
      toast(`${String(m.name || 'Alguien').slice(0, 16)} está mirando la partida`, '#c9a227', false);
      return;
    }
    if (!p) {
      if (net.lobby.length >= 6) return conn.send({ t: 'error', msg: 'La sala está llena (máximo 6).' });
      let name = String(m.name || 'Jugador').slice(0, 16);
      while (net.lobby.some(q => q.name === name)) name += '·';
      p = { name, color: PALETTE.find(c => !net.lobby.some(q => q.color === c)), id: conn.peer, online: true };
      net.lobby.push(p);
    } else { p.id = conn.peer; p.online = true; }
    net.conns.set(conn.peer, conn);
    broadcastLobby();
    if (net.started) { conn.send({ t: 'welcome', seat: net.lobby.indexOf(p), code: net.code }); conn.send({ t: 'state', state, now: Date.now() }); }
    if (state) updateHUD();
  } else if (m.t === 'action') {
    const seat = net.lobby.findIndex(p => p.id === conn.peer);
    if (!state || seat !== R.actor(state) || state.phase === 'over' || m.a?.type === 'timeout' || state.paused != null) return;
    applyHere(m.a);
  } else if (m.t === 'react') {
    const seat = net.lobby.findIndex(p => p.id === conn.peer);
    if (seat < 0) return;
    broadcast({ t: 'react', seat, e: m.e }); showReact(seat, m.e);
  } else if (m.t === 'rematch') {
    voteRematch(net.lobby.findIndex(p => p.id === conn.peer));
  } else if (m.t === 'resetVote') {
    voteReset(net.lobby.findIndex(p => p.id === conn.peer));
  } else if (m.t === 'color') {
    cycleColor(net.lobby.findIndex(p => p.id === conn.peer));
  }
}
function broadcast(m) { for (const c of net.conns.values()) if (c.open) c.send(m); }
function broadcastLobby() {
  const players = net.lobby.map(({ name, color, online }) => ({ name, color, online }));
  const hostSeat = net.lobby.findIndex(p => p.id === 'host');
  for (const c of net.conns.values()) if (c.open) c.send({ t: 'lobby', players, seat: net.lobby.findIndex(p => p.id === c.peer), code: net.code, hostSeat });
  renderSetup();
  if (state) { updateHUD(); updateSkip(); }
}
function broadcastState() { broadcast({ t: 'state', state, now: Date.now() }); }
function hostStart() {
  if (net.lobby.length < 2) return netMsg('Hacen falta al menos 2 jugadores en la sala.');
  const exp = [...document.querySelectorAll('[data-exp]:checked')].map(i => i.dataset.exp);
  net.started = true;
  broadcastLobby();
  begin(R.newGame({ players: net.lobby, river: $('#optRiver').checked, farmers: $('#optFarmers').checked, abbot: $('#optAbbot').checked, big: $('#optBig').checked, exp, size: setupSize, timer: setupTimer }));
  broadcastState();
}
async function joinRoom(codeArg) {
  if (typeof Peer === 'undefined') return netMsg('No se pudo cargar la librería online (PeerJS). Revisá tu conexión.');
  const name = myName(); if (!name) return netMsg('Poné tu nombre primero.');
  const code = (codeArg || $('#joinCode').value).trim().toUpperCase();
  if (code.length !== 5) return netMsg('El código tiene 5 letras.');
  netMsg('Conectando…');
  net.mode = 'client'; net.code = code; net.lobby = [];
  const opts = await peerOptions();
  if (net.mode !== 'client' || net.code !== code) return;
  const peer = (net.peer = new Peer(opts));
  const giveUp = setTimeout(() => {
    if (net.peer !== peer || net.lobby.length) return;
    netMsg('No se pudo entrar a la sala. Pedile a quien la creó que vuelva a la pestaña del juego y probá de nuevo. Si sigue sin andar, puede ser tu red (datos móviles o wifi con restricciones).');
    try { peer.destroy(); } catch { }
    net.mode = null; net.code = null; renderSetup();
  }, 15000);
  peer.on('open', () => connectToHost(peer, () => clearTimeout(giveUp)));
  peer.on('error', e => { netMsg(e.type === 'peer-unavailable' ? 'No hay ninguna sala con ese código.' : 'Error de conexión: ' + e.type); if (!net.started) leaveNet(); });
}
function connectToHost(peer, onOpen) {
  const conn = (net.host = peer.connect(PEER_PREFIX + net.code, { reliable: true }));
  conn.on('open', () => { onOpen?.(); net.migrating = false; net.lastSeen = Date.now(); conn.send({ t: 'hello', name: myName() || net.lobby[net.seat]?.name }); });
  conn.on('data', clientOnData);
  conn.on('close', () => {
    if (net.host !== conn || net.mode !== 'client') return;
    if (net.started && state) return hostLeft();
    toast('Se perdió la conexión con la sala', '#c8372d', false); netMsg('Se perdió la conexión con la sala.');
  });
  return conn;
}
function clientOnData(m) {
  net.lastSeen = Date.now();
  if (m.t === 'ping') return;
  if (m.t === 'lobby') { net.lobby = m.players; net.hostSeat = m.hostSeat ?? 0; if (m.seat >= 0) { net.seat = m.seat; net.watching = false; } else if (net.started) { net.watching = true; net.seat = -1; } netMsg(''); renderSetup(); if (state && net.started) updateHUD(); }
  else if (m.t === 'welcome') { net.seat = m.seat; if (m.watching) { net.watching = true; toast('La partida ya había empezado: entraste a mirar', '#c9a227', false); } }
  else if (m.t === 'error') { netMsg(m.msg); leaveNet(); }
  else if (m.t === 'react') showReact(m.seat, m.e);
  else if (m.t === 'rematch') { rematch = { votes: m.votes, deadline: m.deadline ? m.deadline + (net.skew || 0) : 0 }; renderRematch(); }
  else if (m.t === 'resetVote') { const isNew = !(resetVote.deadline > Date.now()) && m.votes.length; resetVote = { votes: m.votes, deadline: m.deadline ? m.deadline + (net.skew || 0) : 0, by: m.by }; renderVoteBar(); if (isNew && !m.votes.includes(net.seat)) sfx.score(); }
  else if (m.t === 'state') {
    if (m.now) net.skew = Date.now() - m.now;
    if (!net.started || !state || m.fresh) { net.started = true; rematch = { votes: [], deadline: 0 }; begin(m.state); }
    else { const info = snapInfo(); state = m.state; afterState(info); updatePause(); }
  }
}

// Latido: la conexión directa entre navegadores no siempre avisa cuando la otra pestaña se cierra,
// así que cada 2 s todos mandan un "sigo acá". Si el anfitrión calla 7 s, se busca uno nuevo;
// si un jugador calla 10 s, el anfitrión lo marca desconectado.
setInterval(() => {
  if (net.mode === 'host') {
    broadcast({ t: 'ping' });
    for (const c of [...net.conns.values()]) if (Date.now() - (c.lastSeen || 0) > 10000) dropConn(c);
  } else if (net.mode === 'client' && net.host?.open) {
    try { net.host.send({ t: 'ping' }); } catch { }
    if (net.started && state && !net.migrating && Date.now() - (net.lastSeen || Date.now()) > 7000) { try { net.host.close(); } catch { } hostLeft(); }
  }
}, 2000);

// ============ si se va el anfitrión, la partida sigue ============
// Todos tienen el último estado. Se elige un nuevo anfitrión siempre igual en todas las compus:
// el primer jugador conectado (en orden de asiento) que no sea el que se fue. Ese registra la
// MISMA sala (mismo código y link) y los demás se vuelven a conectar solos, por su nombre.
// Si el elegido tampoco está, a los pocos segundos lo intenta el siguiente.
function hostLeft() {
  if (net.migrating) return;
  net.migrating = true;
  const gone = net.hostSeat ?? 0;
  if (net.lobby[gone]) net.lobby[gone].online = false;
  toast('Se fue quien llevaba la partida: buscando nuevo anfitrión…', '#c9a227', false);
  updateHUD();
  const order = net.lobby.map((p, i) => i).filter(i => i !== gone && net.lobby[i].online !== false);
  const rank = net.watching ? -1 : order.indexOf(net.seat);
  const t0 = Date.now();
  const tryJoin = () => {
    if (!net.migrating || net.mode !== 'client') return;
    if (Date.now() - t0 > 120000) { net.migrating = false; toast('No se pudo seguir la partida online', '#c8372d', false); return; }
    try { connectToHost(net.peer); } catch { }
    if (rank >= 0 && Date.now() - t0 >= 1500 + rank * 6000) claimHost();
    setTimeout(tryJoin, 2500);
  };
  setTimeout(tryJoin, 1200);
}
let claiming = false;
async function claimHost() {
  if (claiming || net.mode !== 'client') return;
  claiming = true;
  const opts = await peerOptions();
  const peer = new Peer(PEER_PREFIX + net.code, opts);
  peer.on('open', () => { claiming = false; if (net.mode === 'client' && net.migrating) becomeHost(peer); else peer.destroy(); });
  peer.on('error', e => { if (e.type === 'unavailable-id') { claiming = false; try { peer.destroy(); } catch { } } });
  setTimeout(() => { if (claiming) { claiming = false; try { peer.destroy(); } catch { } } }, 8000);
}
function becomeHost(peer) {
  const old = net.peer;
  const left = timeLeft();
  net.mode = 'host'; net.migrating = false; net.host = null; net.conns = new Map(); net.watchers = new Set();
  net.lobby = net.lobby.map((p, i) => ({ ...p, id: i === net.seat ? 'host' : null, online: i === net.seat }));
  net.peer = peer; peer.wasOpen = true;
  peer.on('error', e => { if (['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected'].includes(e.type)) keepHostReachable(peer); });
  hostPeerEvents(peer);
  try { old?.destroy(); } catch { }
  if (state && state.opts.timer && state.paused == null && left != null) state.deadline = Date.now() + Math.max(5000, left);
  toast('Ahora llevás vos la partida', '#2e9d58', false);
  save(); broadcastLobby(); updatePause(); updateSkip();
}
// Si le toca a alguien desconectado, quien lleva la partida puede pasarle el turno
function updateSkip() {
  const b = $('#skipAway'); if (!b) return;
  const a = state && R.actor(state);
  b.hidden = !(state && net.mode === 'host' && state.phase !== 'over' && net.lobby[a] && net.lobby[a].online === false);
  if (!b.hidden) b.textContent = `Pasar el turno de ${state.players[a].name} (desconectado)`;
}
$('#skipAway').onclick = () => { if (state && state.paused == null) applyHere({ type: 'timeout' }); updateSkip(); };
$('#createRoom').onclick = createRoom;
$('#joinRoom').onclick = () => joinRoom();
$('#joinCode').onkeydown = e => { if (e.key === 'Enter') joinRoom(); };
$('#copyLink').onclick = async () => {
  const url = `${location.origin}${location.pathname}?sala=${net.code}`;
  try { await navigator.clipboard.writeText(url); $('#copyLink').textContent = '¡Copiado!'; setTimeout(() => ($('#copyLink').textContent = 'Copiar link'), 1500); } catch { prompt('Copiá este link:', url); }
};
try { $('#onName').value = localStorage.getItem('comarca-name') || ''; } catch { }
{
  const sala = new URLSearchParams(location.search).get('sala');
  if (sala) { $('#joinCode').value = sala.toUpperCase(); setTimeout(() => setMode('online'), 0); }
}

function begin(st) {
  board.visible = true;
  clearScene();
  state = st;
  resetRotation();
  $('#setup').hidden = true; $('#over').hidden = true; $('#hud').hidden = false;
  $('#closeSetup').hidden = false;
  seats.setPlayers(state.players);
  hands.reset();
  hands.hidden = viewerSeat();
  if (net.mode !== 'client' && state.opts.timer && state.phase !== 'over') { state.deadline = Date.now() + state.opts.timer * 1000; state.clockMs = state.opts.timer * 1000; }
  if (net.mode !== 'client' && !state.startedAt) state.startedAt = Date.now();
  sync(false);
  centerCamera(true);
  const off = seats.viewOffset(Math.max(0, viewerSeat()), state.players.length);
  camera.position.copy(controls.target).add(off);
  if (net.mode !== 'client') save();
  if (state.phase === 'over') showOver();
  else if (net.mode) announceTurn(-1);
  updatePause(); updateSkip();
  if (!begin.welcomed) { begin.welcomed = true; setTimeout(() => speak('Bienvenido a la comarca'), 500); }
}
// ============ mini-expansiones: interfaz ============
const MINI_PHASE = {
  ferry: 'elegí qué caminos une la balsa', gold: 'elegí dónde va el segundo lingote', magic: 'mové al mago o a la bruja',
  flier: 'elegí dónde aterriza el seguidor', message: 'leé tu mensaje', crop: 'círculo en el trigo: ¿agregar o sacar?',
};
const MINI_HELP = {
  ferry: 'La balsa une dos muelles del lago; los otros caminos terminan ahí.',
  gold: 'Tocá una ficha vecina (marcada en dorado) para poner el otro lingote.',
  magic: 'Elegí la figura y tocá un círculo: ciudad o camino sin terminar. Mago: +1 por ficha. Bruja: la mitad.',
  flier: 'Tocá un círculo de la ficha donde cayó el dado.',
  message: '', crop: '',
};
const SIDE_NAME = ['norte', 'este', 'sur', 'oeste'];
const markerGold = new THREE.MeshBasicMaterial({ color: '#f1c232', transparent: true, opacity: 0.45, depthWrite: false });
let magicPick = 'mage';
function magicFig() {
  const ok = f => R.magicTargets(state, f).length > 0;
  if (!ok(magicPick)) magicPick = ok('mage') ? 'mage' : 'witch';
  return magicPick;
}
function miniButtons() {
  if (!state || !canAct()) return '';
  const P = state.players[state.cur];
  let h = '';
  if (state.phase === 'ferry') {
    const t = state.board[R.key(state.ferry.x, state.ferry.y)];
    const side = li => SIDE_NAME[(R.DEFS[t.id].feats[li].sides[0] + t.rot) % 4];
    h += R.ferryPairs(state).map(([a, b]) => `<button data-mini="ferry:${a}:${b}"><span>⛵ Unir ${side(a)} con ${side(b)}</span></button>`).join('');
  }
  if (state.phase === 'magic') {
    h += ['mage', 'witch'].filter(f => R.magicTargets(state, f).length).map(f => `<button data-mini="fig:${f}" class="${magicFig() === f ? 'on' : ''}"><span>${f === 'mage' ? '🧙 Mago (+1 por ficha)' : '🧹 Bruja (la mitad)'}</span></button>`).join('');
  }
  if (state.phase === 'meeple' && R.canFly(state)) h += `<button data-mini="fly"><span>🛩 Lanzar un seguidor con la máquina voladora (dado 1 a 3)</span></button>`;
  if (state.phase === 'meeple' && state.bagTile && (P.robber > 0 || P.robTarget >= 0)) {
    h += state.players.map((q, i) => i === state.cur ? '' : `<button data-mini="rob:${i}"><span>🗡 Poner tu ladrón sobre ${esc(q.name)}</span></button>`).join('');
  }
  if (state.phase === 'message') {
    const v = R.messageValue(state);
    h += `<div class="msgcard">✉ <b>${R.MESSAGES[state.message]}</b></div>
      <button data-mini="msg:1"><span>Hacerlo${state.message === 4 ? '' : ` (+${v})`}</span></button>
      <button data-mini="msg:0"><span>Mejor sumar 2 puntos</span></button>`;
  }
  if (state.phase === 'crop') {
    const t = state.board[R.key(state.last.x, state.last.y)], who = { road: 'ladrón', field: 'granjero', city: 'caballero' }[R.DEFS[t.id].crop];
    h += `<button data-mini="crop:add"><span>➕ Todos agregan un ${who} donde ya tienen uno</span></button><button data-mini="crop:remove"><span>➖ Todos sacan un ${who}</span></button>`;
  }
  return h;
}
// figuras de las minis en el tablero: lingotes, mago, bruja y balsas
const miniGroup = new THREE.Group(); board.add(miniGroup);
const goldMat = new THREE.MeshStandardMaterial({ color: '#f1c232', metalness: 0.6, roughness: 0.3 });
const goldGeo = new THREE.BoxGeometry(0.09, 0.035, 0.05);
// mago y bruja: figuras talladas con túnica, cara, sombrero y su objeto
function figureMesh(kind) {
  const g = new THREE.Group(), witch = kind === 'witch';
  const robeC = witch ? '#1d1a22' : '#3b2a7a', trimC = witch ? '#5b2a6e' : '#d6b25a', skin = witch ? '#9fbf7a' : '#e9c6a0', hatC = witch ? '#141216' : '#2b2a6e';
  // túnica acampanada
  const robe = new THREE.Mesh(lathe([[0, 0], [0.075, 0], [0.072, 0.02], [0.058, 0.08], [0.042, 0.14], [0.034, 0.17], [0, 0.175]]), STD(robeC, { roughness: 0.85 }));
  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.073, 0.006, 6, 24), STD(trimC, { metalness: witch ? 0 : 0.6, roughness: 0.4 })); hem.rotation.x = Math.PI / 2; hem.position.y = 0.006;
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.006, 6, 20), STD(trimC, { metalness: witch ? 0 : 0.6, roughness: 0.4 })); belt.rotation.x = Math.PI / 2; belt.position.y = 0.115;
  // chal / capa
  const cape = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.07, 0.12, 20, 1, true, Math.PI * 0.55, Math.PI * 0.9), STD(witch ? '#4a2156' : '#25185a', { side: THREE.DoubleSide })); cape.position.set(0, 0.11, -0.004);
  // brazos (mangas anchas) y manos
  const parts = [robe, hem, belt, cape];
  for (const sd of [-1, 1]) {
    const sl = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.024, 0.075, 10), STD(robeC)); sl.position.set(sd * 0.05, 0.13, 0.012); sl.rotation.z = sd * 0.5; sl.rotation.x = -0.5;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), STD(skin)); hand.position.set(sd * 0.066, 0.1, 0.04);
    parts.push(sl, hand);
  }
  // cabeza, ojos, nariz
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.03, 18, 14), STD(skin, { roughness: 0.6 })); head.position.y = 0.205;
  parts.push(head);
  for (const sd of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 8, 6), STD('#111')); e.position.set(sd * 0.011, 0.212, 0.027); parts.push(e); }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.007, witch ? 0.034 : 0.014, 8), STD(skin)); nose.rotation.x = Math.PI / 2 + (witch ? 0.35 : 0); nose.position.set(0, 0.203, 0.03 + (witch ? 0.012 : 0.004)); parts.push(nose);
  if (!witch) { // barba larga del mago
    const beard = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.085, 12), STD('#eeeae2', { roughness: 0.9 })); beard.rotation.x = Math.PI; beard.position.set(0, 0.155, 0.02); parts.push(beard);
  } else { // pelo largo de la bruja
    const hair = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.07, 14, 1, true, Math.PI * 0.6, Math.PI * 0.8), STD('#3a2a40', { side: THREE.DoubleSide })); hair.position.set(0, 0.185, -0.004); parts.push(hair);
  }
  // sombrero de ala ancha y punta (la de la bruja, torcida)
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.004, 24), STD(hatC)); brim.position.y = 0.228;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.01, 20), STD(witch ? '#7a2f8f' : '#d6b25a', { metalness: witch ? 0 : 0.5 })); band.position.y = 0.236;
  const cone1 = new THREE.Mesh(new THREE.ConeGeometry(0.033, 0.07, 20), STD(hatC)); cone1.position.y = 0.266;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.05, 14), STD(hatC)); tip.position.set(witch ? 0.012 : 0, 0.312, witch ? -0.008 : 0); tip.rotation.z = witch ? -0.6 : 0; tip.rotation.x = witch ? 0.3 : 0;
  parts.push(brim, band, cone1, tip);
  if (!witch) for (let k = 0; k < 4; k++) { const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.006), STD('#ffe38a', { emissive: '#ffd24a', emissiveIntensity: 1.2 })); const an = k * 1.6; st.position.set(Math.cos(an) * 0.025, 0.255 + (k % 2) * 0.015, Math.sin(an) * 0.025); parts.push(st); }
  // objeto: bastón con cristal (mago) o escoba (bruja)
  if (!witch) {
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.29, 8), STD('#6b4a2a')); staff.position.set(0.075, 0.145, 0.045);
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.018, 1), STD('#9fd8ff', { emissive: '#5ab8ff', emissiveIntensity: 2.2, roughness: 0.2 })); orb.position.set(0.075, 0.3, 0.045);
    parts.push(staff, orb);
  } else {
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.27, 8), STD('#7a5a34')); stick.position.set(0.07, 0.12, 0.045); stick.rotation.z = 0.18;
    const straw = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.07, 12, 1, true), STD('#c9a24a', { side: THREE.DoubleSide, roughness: 1 })); straw.position.set(0.094, 0.0, 0.045); straw.rotation.z = Math.PI + 0.18;
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.007, 0.002, 5, 10), STD('#5b2a6e')); tie.rotation.x = Math.PI / 2; tie.position.set(0.088, 0.035, 0.045);
    parts.push(stick, straw, tie);
  }
  for (const m of parts) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
  g.scale.setScalar(1.35);
  return g;
}
const goodsGroup = new THREE.Group(); board.add(goodsGroup);
const plinthGeo = (() => { const a = new THREE.CylinderGeometry(0.055, 0.068, 0.05, 16).translate(0, 0.025, 0); const b = new THREE.CylinderGeometry(0.044, 0.055, 0.03, 16).translate(0, 0.065, 0); return mergeGeometries([a.toNonIndexed(), b.toNonIndexed()]); })();
const plinthMat = new THREE.MeshStandardMaterial({ color: '#9c8f7a', roughness: 0.85 });
const padGeo = new THREE.RingGeometry(0.022, 0.04, 24); padGeo.rotateX(-Math.PI / 2);
const beamGeo = new THREE.CylinderGeometry(0.075, 0.032, 0.2, 20, 1, true); beamGeo.translate(0, 0.1, 0);
const HOLO = { vino: '#d58cff', trigo: '#ffd25a', tela: '#7cc8ff' };
const holoTex = {};
function holoIcon(kind) { // ícono de la mercancía como holograma: trazos claros con brillo, fondo transparente
  if (holoTex[kind]) return holoTex[kind];
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
  const col = HOLO[kind] || '#ffffff';
  const grd = g.createRadialGradient(64, 64, 10, 64, 64, 62); grd.addColorStop(0, col + '55'); grd.addColorStop(1, col + '00');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = col; g.lineWidth = 4; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.stroke();
  g.shadowColor = col; g.shadowBlur = 10;
  g.translate(64, 64); const r = 46; const lt = '#' + new THREE.Color(col).lerp(new THREE.Color('#fff'), 0.2).getHexString(); g.fillStyle = lt; g.strokeStyle = lt; g.lineWidth = 6; g.lineCap = 'round';
  if (kind === 'vino') {
    for (const [a, b] of [[-0.3, -0.25], [0, -0.25], [0.3, -0.25], [-0.15, 0.03], [0.15, 0.03], [0, 0.3]]) { g.beginPath(); g.arc(a * r, b * r, r * 0.16, 0, 7); g.fill(); }
    g.beginPath(); g.moveTo(0, -r * 0.42); g.lineTo(r * 0.14, -r * 0.68); g.stroke();
  } else if (kind === 'trigo') {
    g.beginPath(); g.moveTo(0, r * 0.7); g.lineTo(0, -r * 0.65); g.stroke();
    for (let k = 0; k < 4; k++) { const y0 = -r * 0.5 + k * r * 0.26; for (const sx of [-1, 1]) { g.beginPath(); g.ellipse(sx * r * 0.15, y0, r * 0.1, r * 0.18, sx * 0.5, 0, 7); g.fill(); } }
  } else {
    g.fillRect(-r * 0.55, -r * 0.38, r * 1.1, r * 0.76);
    g.fillStyle = col; for (let k = -1; k <= 1; k++) g.fillRect(-r * 0.55, k * r * 0.22 - r * 0.035, r * 1.1, r * 0.07);
  }
  g.setTransform(1, 0, 0, 1, 0, 0); g.shadowBlur = 0; g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,.35)';
  for (let y = 0; y < 128; y += 4) g.fillRect(0, y, 128, 1.5); // líneas de barrido
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
  return (holoTex[kind] = tx);
}
const holoMats = {};
function holoMat(kind) {
  return (holoMats[kind] ||= {
    icon: new THREE.SpriteMaterial({ map: holoIcon(kind), color: new THREE.Color(1.15, 1.15, 1.15), transparent: true, depthWrite: false, toneMapped: false }),
    beam: new THREE.MeshBasicMaterial({ color: HOLO[kind], transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    pad: new THREE.MeshBasicMaterial({ color: new THREE.Color(HOLO[kind]).multiplyScalar(1.6), transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }),
  });
}
// cada ciudad con mercancía muestra su ícono flotando sobre un zócalo de piedra hasta que se cierra y alguien se la lleva
function syncGoods() {
  goodsGroup.clear();
  if (!state) return;
  for (const t of Object.values(state.board)) {
    const info = tileInfo(t.id);
    for (const gp of info.goodPts || []) {
      const g = state.feats[R.find(state, t.base + gp.li)];
      if (g && (g.done || g.open === 0)) continue;
      const q = rotPt(gp.p, t.rot), M = holoMat(gp.kind), grp = new THREE.Group();
      grp.position.set(t.x + q[0] - 0.5, TOP, t.y + q[1] - 0.5);
      const plinth = new THREE.Mesh(plinthGeo, plinthMat); plinth.castShadow = true;
      const pad = new THREE.Mesh(padGeo, M.pad); pad.position.y = 0.081;
      const beam = new THREE.Mesh(beamGeo, M.beam); beam.position.y = 0.081;
      const icon = new THREE.Sprite(M.icon); icon.scale.set(0.26, 0.26, 1); icon.position.y = 0.36; icon.renderOrder = 3;
      grp.add(plinth, pad, beam, icon); grp.userData.icon = icon; grp.userData.ph = Math.abs(t.x * 7 + t.y * 13) % 6.28;
      goodsGroup.add(grp);
    }
  }
}
function animGoods(time) {
  for (const grp of goodsGroup.children) {
    const ic = grp.userData.icon, ph = grp.userData.ph;
    ic.position.y = 0.36 + Math.sin(time * 2 + ph) * 0.02;
  }
  for (const k in holoMats) holoMats[k].icon.opacity = 0.85 + Math.sin(time * 14) * 0.06 - (Math.sin(time * 3.7) > 0.985 ? 0.4 : 0); // parpadeo de holograma
}
function syncMinis() {
  miniGroup.clear();
  syncGoods();
  if (!state) return;
  for (const [k, n] of Object.entries(state.gold || {})) {
    const [x, y] = k.split(',').map(Number);
    for (let i = 0; i < n; i++) { const b = new THREE.Mesh(goldGeo, goldMat); b.position.set(x - 0.3 + (i % 3) * 0.1, TOP + 0.02 + Math.floor(i / 3) * 0.035, y + 0.32); b.castShadow = true; miniGroup.add(b); }
  }
  for (const fig of ['mage', 'witch']) {
    const o = state[fig]; if (!o) continue;
    const m = figureMesh(fig); m.position.copy(spotWorld(o.x, o.y, o.li)); m.position.x += 0.12; faceSeat(m, viewerSeat() >= 0 ? viewerSeat() : 0); miniGroup.add(m);
  }
  for (const f of state.ferries || []) {
    const t = state.board[R.key(f.x, f.y)]; if (!t) continue;
    const dirs = [f.a, f.b].map(li => (R.DEFS[t.id].feats[li].sides[0] + t.rot) % 4).map(sd => [[0, -1], [1, 0], [0, 1], [-1, 0]][sd]);
    const boat = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, 0.08), new THREE.MeshStandardMaterial({ color: '#7a5230' }));
    boat.position.set(t.x + (dirs[0][0] + dirs[1][0]) * 0.07, TOP + 0.015, t.y + (dirs[0][1] + dirs[1][1]) * 0.07);
    boat.rotation.y = -Math.atan2(dirs[1][1] - dirs[0][1], dirs[1][0] - dirs[0][0]);
    boat.castShadow = true; miniGroup.add(boat);
  }
}

renderSetup();
// acceso de depuración desde la consola
window.__THREE_GAME_DIAGNOSTICS__ = { renderer: renderer.info, get state() { return state && { phase: state.phase, tiles: Object.keys(state.board).length }; } };
window.comarca = {
  net,
  // solo para probar (link con ?debug): carga un estado de partida y lo reparte si sos quien la lleva
  ...(new URLSearchParams(location.search).has('debug') ? { load(st) { if (net.mode === 'client') return 'solo quien lleva la partida'; begin(st); if (net.mode === 'host') broadcast({ t: 'state', state, now: Date.now(), fresh: true }); return 'ok'; } } : {}),
  breakdown() {
    const out = {}; let total = 0;
    scene.traverseVisible(o => { if (!(o.isMesh || o.isPoints || o.isSprite)) return; let p = o, tag = 'otros'; while (p) { if (p.userData.tag) { tag = p.userData.tag; break; } p = p.parent; } const key = tag + (o.isInstancedMesh ? ' (inst)' : ''); out[key] = (out[key] || 0) + 1; total++; });
    return { total, ...out };
  },
  view(k) { if (k === 'board') viewBoard(); else viewPlayers(); },
  async measure(ms = 3000) {
    const t0 = performance.now(); let n = 0, worst = 0, last = t0;
    await new Promise(res => { const f = () => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; n++; if (now - t0 < ms) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
    const i = renderer.info;
    return { fps: Math.round(n / (ms / 1000)), worstMs: Math.round(worst), calls: i.render.calls, tris: i.render.triangles, geos: i.memory.geometries, tex: i.memory.textures, dpr: renderer.getPixelRatio() };
  },
  get state() { return state; }, dispatch, R,
  previewURL(id) { return tileInfo(id).preview.toDataURL('image/jpeg', 0.7); },
  ghostTest(id) { setGhostTile(id); ghost.visible = true; ghost.position.set(0, 0.12, 0); return ghost.children.length; },
  options() { return optGroup.children.map(g => ({ li: g.userData.li, scr: this.toScreen(g.position.x, g.position.z, TOP + 0.1) })); },
  cam(p, t) { camFly = null; camGoal = null; zoomGoal = null; camera.position.set(...p); controls.target.set(...t); controls.update(); },
  board() { return BS; },
  camAt(x, y, dx, dy, dz) { const t = toWorld(new THREE.Vector3(x, TOP, y)); this.cam([t.x + dx, t.y + dy, t.z + dz], [t.x, t.y, t.z]); },
  animals() { return animalsOnScreen().map(o => ({ kind: o.kind, sx: Math.round(o.sx), sy: Math.round(o.sy), front: o.front })); },
  pov() { return pov && { kind: pov.kind }; },
  toScreen(x, y, z = TOP) { const v = toWorld(new THREE.Vector3(x, z, y)).project(camera); return [Math.round((v.x + 1) / 2 * innerWidth), Math.round((1 - v.y) / 2 * innerHeight)]; },
};

// ============ tablero vivo: animales, gente, peces y pájaros ============
function lifeInst(geo, mat, n, shadow = true) { const m = new THREE.InstancedMesh(geo, mat, n); m.count = 0; m.castShadow = shadow; m.frustumCulled = false; board.add(m); return m; }
const LMAX = 500;
const lBody = lifeInst(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: '#fff', roughness: 1 }), LMAX);
const lHead = lifeInst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#fff', roughness: 1 }), LMAX);
const pBodyGeo = new THREE.CylinderGeometry(0.55, 0.95, 2.4, 8); pBodyGeo.translate(0, 1.2, 0);
const pHeadGeo = new THREE.SphereGeometry(0.62, 10, 8); pHeadGeo.translate(0, 3, 0);
const lPBody = lifeInst(pBodyGeo, new THREE.MeshStandardMaterial({ color: '#fff', roughness: 0.9 }), LMAX);
const lPHead = lifeInst(pHeadGeo, M('#e8bb94'), LMAX);
const fishGeo = new THREE.ConeGeometry(0.35, 1.6, 6); fishGeo.rotateZ(-Math.PI / 2);
const lFish = lifeInst(fishGeo, new THREE.MeshStandardMaterial({ color: '#fff', roughness: 0.3, metalness: 0.4 }), 200, false);
const rippleGeo = new THREE.RingGeometry(0.75, 1, 24); rippleGeo.rotateX(-Math.PI / 2);
const lRipple = lifeInst(rippleGeo, new THREE.MeshBasicMaterial({ color: '#d8f0ff', transparent: true, opacity: 0.55, depthWrite: false }), 200, false);
// pájaro tipo gaviota: el frente es +x, las alas salen hacia ±z; ala en dos tramos (el de afuera se dobla más al aletear) y punta oscura
function wingPart(z0, z1, front0, back0, front1, back1, c0, c1) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([front0, 0, z0, back0, 0, z0, front1, 0, z1, back0, 0, z0, back1, 0, z1, front1, 0, z1], 3));
  const C = c => new THREE.Color(c).toArray();
  g.setAttribute('color', new THREE.Float32BufferAttribute([...C(c0), ...C(c0), ...C(c1), ...C(c0), ...C(c1), ...C(c1)], 3));
  g.computeVertexNormals(); return g;
}
const birdMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 });
const innerL = wingPart(0.08, 0.62, 0.22, -0.22, 0.16, -0.26, '#f3efe6', '#e6e1d6');
const outerL = wingPart(0, 0.62, 0.16, -0.26, -0.18, -0.36, '#e6e1d6', '#3a3836');
const mirrorZ = g => { const m = g.clone(); m.scale(1, 1, -1); return m; };
const lWinIL = lifeInst(innerL, birdMat, 20), lWinIR = lifeInst(mirrorZ(innerL), birdMat, 20);
const lWinOL = lifeInst(outerL, birdMat, 20), lWinOR = lifeInst(mirrorZ(outerL), birdMat, 20);
const birdBodyGeo = (() => {
  const body = new THREE.SphereGeometry(1, 12, 8); body.scale(0.42, 0.11, 0.11);
  const head = new THREE.SphereGeometry(0.085, 10, 8); head.translate(0.4, 0.04, 0);
  const beak = new THREE.ConeGeometry(0.03, 0.12, 6); beak.rotateZ(-Math.PI / 2); beak.translate(0.52, 0.03, 0);
  const tail = new THREE.ConeGeometry(0.1, 0.24, 4); tail.rotateZ(Math.PI / 2); tail.scale(1, 0.25, 1); tail.translate(-0.46, 0.01, 0);
  const parts = [body, head, beak, tail].map(g => g.toNonIndexed());
  const cols = ['#f6f3ec', '#f6f3ec', '#e8a23a', '#d9d4c8'];
  parts.forEach((g, i) => { const c = new THREE.Color(cols[i]).toArray(); g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => c).flat(), 3)); });
  return mergeGeometries(parts);
})();
const lBird = lifeInst(birdBodyGeo, birdMat, 20);
const life = { byTile: {}, ripples: [], birds: Array.from({ length: 9 }, (_, i) => ({ r: 0.55 + Math.random() * 0.5, h: 1.4 + Math.random() * 1.1, sp: (0.12 + Math.random() * 0.08) * (i % 3 ? 1 : -1), ph: Math.random() * 6.28, fl: Math.random() * 6.28, wob: Math.random() * 6.28 })) };
let boardBox = { n: -1, cx: 0, cz: 0, r: 3 };
function birdCenter() { // centro y tamaño del tablero (no de la cámara): los pájaros dan vueltas sobre el mapa
  const ks = Object.keys(state.board);
  if (boardBox.n !== ks.length) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const k of ks) { const t = state.board[k]; x0 = Math.min(x0, t.x); x1 = Math.max(x1, t.x); z0 = Math.min(z0, t.y); z1 = Math.max(z1, t.y); }
    boardBox = { n: ks.length, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, r: Math.max(2.5, Math.hypot(x1 - x0, z1 - z0) / 2 + 1.2) };
  }
  return boardBox;
}
const CLOTHES = ['#8a3b2c', '#3b5f8a', '#5f7d3a', '#a27a3a', '#6d4b7a', '#c9b48a', '#3d3d3d'];

function spawnTile(t) {
  const info = tileInfo(t.id), rnd = mulberry(hashStr(R.key(t.x, t.y)) + t.rot * 7);
  const toW = ([x, y]) => { const r = rotPt([x, y], t.rot); return [t.x + r[0] - 0.5, t.y + r[1] - 0.5]; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const A = [];
  if (info.fieldPts.length >= 5 && rnd() < 0.42) {
    const pts = info.fieldPts.map(toW), cow = rnd() < 0.3, n = cow ? 1 + Math.floor(rnd() * 2) : 1 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) A.push({ k: 'herd', pts, p: [...pick(pts)], tg: null, wait: rnd() * 4, cow, s: cow ? 0.04 : 0.032, yaw: rnd() * 6, ph: rnd() * 6, sp: 0.03 });
  }
  for (const L of info.roadLines) if (rnd() < 0.45) A.push({ k: 'walker', line: L.map(toW), t: rnd(), dir: rnd() < 0.5 ? 1 : -1, sp: 0.06 + rnd() * 0.05, side: (rnd() < 0.5 ? 1 : -1) * 0.016, c: pick(CLOTHES), ph: rnd() * 6, yaw: 0 });
  if (info.cityPts.length > 6) {
    const pts = info.cityPts.map(toW), n = 1 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) A.push({ k: 'citizen', pts, p: [...pick(pts)], tg: null, wait: rnd() * 3, sp: 0.05, c: pick(CLOTHES), ph: rnd() * 6, yaw: rnd() * 6 });
  }
  for (const L of info.riverLines) if (rnd() < 0.8) A.push({ k: 'fish', line: L.map(toW), timer: 1 + rnd() * 6, j: -1, c: rnd() < 0.5 ? '#e8833a' : '#b9c6d2' });
  for (const pd of info.ponds) if (pd.r > 0.2) for (let k = 0; k < 2; k++) {
    const line = Array.from({ length: 9 }, (_, i) => toW([pd.x + Math.cos(i * 0.7 + k * 3) * pd.r * 0.6, pd.y + Math.sin(i * 0.7 + k * 3) * pd.r * 0.6]));
    A.push({ k: 'fish', line, timer: 2 + rnd() * 5, j: -1, c: '#e8833a' });
  }
  return A;
}
function syncLife() {
  if (!state) return;
  for (const k in life.byTile) if (!state.board[k]) delete life.byTile[k];
  for (const k in state.board) if (!life.byTile[k]) life.byTile[k] = spawnTile(state.board[k]);
}
const _v2 = new THREE.Vector3();
const _lq = new THREE.Quaternion(), _lq2 = new THREE.Quaternion(), _ax = new THREE.Vector3(1, 0, 0), _az = new THREE.Vector3(0, 0, 1);
function lineAt(line, t) {
  const f = Math.max(0, Math.min(0.9999, t)) * (line.length - 1), i = Math.floor(f), u = f - i, a = line[i], b = line[i + 1];
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, Math.atan2(-(b[1] - a[1]), b[0] - a[0])];
}
// ============ mirar por los ojos de un animal ============
// Tocás una oveja, una vaca o un pájaro mientras no es tu turno (o doble clic en cualquier momento) y la cámara pasa a sus ojos.
// WASD lo mueve (el pájaro vuela: espacio sube, shift baja). Cuando te toca, Esc o el botón, volvés al tablero.
let pov = null;
const povKeys = new Set();
addEventListener('keydown', e => { if (!pov) return; const k = e.key.toLowerCase(); povKeys.add(k === ' ' ? 'space' : k); if (k === 'escape') exitPov(); if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault(); }, true);
addEventListener('keyup', e => { const k = e.key.toLowerCase(); povKeys.delete(k === ' ' ? 'space' : k); });
addEventListener('blur', () => povKeys.clear());
const pk = (...ks) => ks.some(k => povKeys.has(k)) ? 1 : 0;
function povWalk(a, dt) {
  const turn = pk('a', 'arrowleft') - pk('d', 'arrowright'), go = pk('w', 'arrowup') - pk('s', 'arrowdown');
  a.yaw += turn * 2.4 * dt;
  if (!go) return false;
  const sp = 0.32 * go, nx = a.p[0] + Math.cos(a.yaw) * sp * dt, nz = a.p[1] - Math.sin(a.yaw) * sp * dt;
  if (state.board[R.key(Math.round(nx), Math.round(nz))]) { a.p[0] = nx; a.p[1] = nz; } // no se cae del tablero
  return true;
}
function povFly(bd, dt, c) {
  const f = bd.free, turn = pk('a', 'arrowleft') - pk('d', 'arrowright'), go = pk('w', 'arrowup') - pk('s', 'arrowdown'), up = pk('space') - pk('shift');
  f.yaw += turn * 1.8 * dt; f.bank += (-turn * 0.55 - f.bank) * Math.min(1, dt * 4);
  const sp = 0.9 + go * 0.6;
  f.x += Math.cos(f.yaw) * sp * dt; f.z -= Math.sin(f.yaw) * sp * dt;
  f.y = Math.max(0.5, Math.min(4, f.y + up * 1.1 * dt));
  const dx = f.x - c.cx, dz = f.z - c.cz, d = Math.hypot(dx, dz), lim = c.r * 1.15; // no se aleja del mapa
  if (d > lim) { f.x = c.cx + dx / d * lim; f.z = c.cz + dz / d * lim; }
}
function animalsOnScreen() {
  const out = [], v = new THREE.Vector3();
  for (const k in life.byTile) for (const a of life.byTile[k]) if (a.k === 'herd') out.push({ a, kind: a.cow ? 'cow' : 'sheep', p: [a.p[0], groundAt(a.p[0], a.p[1]) + 0.04, a.p[1]] });
  for (const bd of life.birds) if (bd.last) out.push({ a: bd, kind: 'bird', p: bd.last });
  return out.map(o => { toWorld(v.set(o.p[0], o.p[1], o.p[2])).project(camera); return { ...o, sx: (v.x + 1) / 2 * innerWidth, sy: (1 - v.y) / 2 * innerHeight, front: v.z < 1 }; });
}
function pickAnimal(x, y) {
  let best = null, bd = 34;
  for (const o of animalsOnScreen()) { if (!o.front) continue; const d = Math.hypot(o.sx - x, o.sy - y); if (d < bd) { bd = d; best = o; } }
  return best;
}
const POV_NAME = { sheep: 'una oveja', cow: 'una vaca', bird: 'un pájaro' };
function enterPov(o) {
  exitPov(true);
  pov = { a: o.a, kind: o.kind, turn: state.turn, mine: canAct() };
  if (o.kind === 'bird') { const [x, y, z, yaw] = o.a.last; o.a.free = { x, y, z, yaw, bank: 0 }; }
  else o.a.ctrl = true;
  camFly = null; camGoal = null; zoomGoal = null;
  controls.enabled = false; camera.near = 0.01; camera.fov = 70; camera.updateProjectionMatrix();
  $('#povBar').hidden = false;
  $('#povBar').innerHTML = `👁 Estás viendo como <b>${POV_NAME[o.kind]}</b> · <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> para moverte${o.kind === 'bird' ? ' · <kbd>Espacio</kbd> sube, <kbd>Shift</kbd> baja' : ''} <button id="povExit">Volver al tablero (Esc)</button>`;
}
function exitPov(silent) {
  if (!pov) return;
  if (pov.kind === 'bird') pov.a.free = null; else { pov.a.ctrl = false; pov.a.tg = null; pov.a.wait = 1; }
  pov = null; povKeys.clear();
  controls.enabled = true; camera.near = 0.1; camera.updateProjectionMatrix();
  $('#povBar').hidden = true;
  if (!silent && state) viewBoard();
}
$('#povBar').onclick = e => { if (e.target.id === 'povExit') exitPov(); };
const _pe = new THREE.Vector3(), _pl = new THREE.Vector3();
function povCamera() {
  if (!pov) return;
  // vuelve al tablero cuando es tu turno (online) o cuando cambia el turno (en esta compu)
  const back = !state || (net.mode ? canAct() && (!pov.mine || state.turn !== pov.turn) : state.turn !== pov.turn);
  if (back) return exitPov();
  let x, y, z, yaw;
  if (pov.kind === 'bird') { [x, y, z, yaw] = pov.a.last || [0, 1, 0, 0]; }
  else { const a = pov.a, s2 = a.s; x = a.p[0] + Math.cos(a.yaw) * s2 * 1.6; z = a.p[1] - Math.sin(a.yaw) * s2 * 1.6; y = groundAt(x, z) + s2 * 1.35; yaw = a.yaw; }
  const fx = Math.cos(yaw), fz = -Math.sin(yaw);
  if (pov.kind === 'bird') { _pe.set(x - fx * 0.35, y + 0.1, z - fz * 0.35); _pl.set(x + fx * 1.2, y - 0.25, z + fz * 1.2); }
  else { _pe.set(x, y, z); _pl.set(x + fx, y - 0.04, z + fz); }
  toWorld(_pe); toWorld(_pl);
  camera.position.lerp(_pe, 0.35); camera.lookAt(_pl); controls.target.copy(_pl);
}
canvas.addEventListener('dblclick', e => { if (!state) return; const o = pickAnimal(e.clientX, e.clientY); if (o) enterPov(o); });
function wander(a, dt, speed, waitMin, waitMax) {
  if (a.wait > 0) { a.wait -= dt; return false; }
  if (!a.tg) {
    const near = a.pts.filter(q => Math.hypot(q[0] - a.p[0], q[1] - a.p[1]) < 0.35 && (q[0] !== a.p[0] || q[1] !== a.p[1]));
    a.tg = near.length ? near[Math.floor(Math.random() * near.length)] : a.pts[Math.floor(Math.random() * a.pts.length)];
  }
  const dx = a.tg[0] - a.p[0], dz = a.tg[1] - a.p[1], d = Math.hypot(dx, dz);
  if (d < 0.01) { a.tg = null; a.wait = waitMin + Math.random() * (waitMax - waitMin); return false; }
  const st = Math.min(d, speed * dt);
  a.p[0] += (dx / d) * st; a.p[1] += (dz / d) * st;
  const goal = Math.atan2(-dz, dx); let dy = goal - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); a.yaw += dy * Math.min(1, dt * 6);
  return true;
}
function updateLife(dt, time) {
  let b = 0, p = 0, f = 0, r = 0;
  const put = (mesh, i, x, y, z, q, sx, sy, sz, col) => { _m.compose(_v.set(x, y, z), q, _s.set(sx, sy, sz)); mesh.setMatrixAt(i, _m); if (col) mesh.setColorAt(i, _c.set(col)); };
  for (const k in life.byTile) for (const a of life.byTile[k]) {
    if (a.k === 'herd' && b < LMAX) {
      const moving = a.ctrl ? povWalk(a, dt) : wander(a, dt, a.sp, 2, 7);
      const s = a.s, bob = moving ? Math.abs(Math.sin(time * 9 + a.ph)) * 0.004 : 0;
      _lq.setFromAxisAngle(UP, a.yaw);
      const gy = groundAt(a.p[0], a.p[1]);
      put(lBody, b, a.p[0], gy + s * 0.95 + bob, a.p[1], _lq, s * 1.35, s * 0.85, s * 0.95, a.cow ? (a.ph > 3 ? '#6b4a35' : '#efe9dc') : '#f3f0e6');
      const graze = !moving && Math.sin(time * 1.5 + a.ph) > -0.3;
      const hx = Math.cos(a.yaw) * s * 1.35, hz = -Math.sin(a.yaw) * s * 1.35;
      put(lHead, b, a.p[0] + hx, gy + s * (graze ? 0.55 : 1.25) + bob, a.p[1] + hz, _lq, s * 0.7, s * 0.6, s * 0.55, a.cow ? '#4a3326' : '#2b2622');
      b++;
    } else if (a.k === 'walker' && p < LMAX) {
      a.t += a.dir * a.sp * dt;
      if (a.t > 1 || a.t < 0) { a.dir *= -1; a.t = Math.max(0, Math.min(1, a.t)); }
      const [x, z, yaw0] = lineAt(a.line, a.t), yaw = a.dir > 0 ? yaw0 : yaw0 + Math.PI;
      const ox = -Math.sin(yaw0) * a.side, oz = -Math.cos(yaw0) * a.side;
      _lq.setFromAxisAngle(UP, yaw);
      const bob = Math.abs(Math.sin(time * 11 + a.ph)) * 0.005, sc = 0.015;
      put(lPBody, p, x + ox, TOP + bob, z + oz, _lq, sc, sc, sc, a.c); put(lPHead, p, x + ox, TOP + bob, z + oz, _lq, sc, sc, sc); p++;
    } else if (a.k === 'citizen' && p < LMAX) {
      const moving = wander(a, dt, a.sp, 1, 4);
      _lq.setFromAxisAngle(UP, a.yaw);
      const bob = moving ? Math.abs(Math.sin(time * 11 + a.ph)) * 0.005 : 0, sc = 0.015;
      put(lPBody, p, a.p[0], TOP + bob, a.p[1], _lq, sc, sc, sc, a.c); put(lPHead, p, a.p[0], TOP + bob, a.p[1], _lq, sc, sc, sc); p++;
    } else if (a.k === 'fish') {
      if (a.j < 0) { a.timer -= dt; if (a.timer <= 0) { a.j = 0; a.t0 = 0.1 + Math.random() * 0.8; } }
      else {
        a.j += dt / 0.75;
        const [x, z, yaw] = lineAt(a.line, a.t0 + a.j * 0.12);
        if (a.j >= 1) { a.j = -1; a.timer = 3 + Math.random() * 7; life.ripples.push({ x, z, t: 0 }); }
        else if (f < 200) {
          if (a.j < 0.05) life.ripples.push({ x, z, t: 0 });
          _lq.setFromAxisAngle(UP, yaw); _lq2.setFromAxisAngle(_az, Math.cos(a.j * Math.PI) * 0.9); _lq.multiply(_lq2);
          put(lFish, f++, x, TOP - 0.012 + Math.sin(a.j * Math.PI) * 0.09, z, _lq, 0.026, 0.026, 0.026, a.c);
        }
      }
    }
  }
  for (let i = life.ripples.length - 1; i >= 0; i--) {
    const q = life.ripples[i]; q.t += dt;
    if (q.t > 0.9 || r >= 200) { life.ripples.splice(i, 1); continue; }
    const sc = 0.012 + q.t * 0.07; _lq.identity();
    put(lRipple, r++, q.x, TOP - 0.011, q.z, _lq, sc, 1, sc);
  }
  // pájaros
  let w = 0;
  if (state) {
    const c = birdCenter();
    const pos = (bd, t) => { const a = bd.ph + t * bd.sp, R0 = c.r * bd.r * (1 + 0.18 * Math.sin(2 * a + bd.wob)); return [c.cx + Math.cos(a) * R0, c.cz + Math.sin(a) * R0 * 0.85]; };
    for (const bd of life.birds) {
      let [x, z] = pos(bd, time), [x2, z2] = pos(bd, time + 0.05);
      let yaw = Math.atan2(-(z2 - z), x2 - x), bank = Math.sign(bd.sp) * 0.35;
      if (bd.free) { povFly(bd, dt, c); x = bd.free.x; z = bd.free.z; yaw = bd.free.yaw; bank = bd.free.bank; }
      // ratos aleteando y ratos planeando con las alas un poco arriba
      const flapping = Math.sin(time * 0.5 + bd.fl) > 0.35;
      const f = flapping ? Math.sin(time * 11 + bd.ph * 5) * 0.55 : 0.12 + Math.sin(time * 1.3 + bd.ph) * 0.04;
      const y = bd.free ? bd.free.y : bd.h + Math.sin(time * 0.6 + bd.ph) * 0.12;
      bd.last = [x, y, z, yaw];
      const S = 0.16;
      _lq.setFromAxisAngle(UP, yaw); _lq2.setFromAxisAngle(_ax, bank); _lq.multiply(_lq2);
      put(lBird, w, x, y, z, _lq, S, S, S);
      const base = _lq.clone();
      // tramo de adentro, y el de afuera desde la punta del de adentro con más ángulo
      for (const [inner, outer, sg] of [[lWinIL, lWinOL, -1], [lWinIR, lWinOR, 1]]) {
        _lq2.setFromAxisAngle(_ax, sg * f); const qi = base.clone().multiply(_lq2);
        put(inner, w, x, y, z, qi, S, S, S);
        _v2.set(0, 0, -sg * 0.62 * S).applyQuaternion(qi);
        _lq2.setFromAxisAngle(_ax, sg * f * 0.8); const qo = qi.clone().multiply(_lq2);
        put(outer, w, x + _v2.x, y + _v2.y, z + _v2.z, qo, S, S, S);
      }
      w++;
    }
  }
  lBody.count = lHead.count = b; lPBody.count = lPHead.count = p; lFish.count = f; lRipple.count = r; lWinIL.count = lWinIR.count = lWinOL.count = lWinOR.count = lBird.count = w;
  for (const m of [lBody, lHead, lPBody, lPHead, lFish, lRipple, lWinIL, lWinIR, lWinOL, lWinOR, lBird]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
}

// ============ loop ============
// post-proceso: render HDR (HalfFloat + MSAA) → bloom solo para lo que brilla de verdad (llamas) → salida con tone mapping
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());
// resolución adaptativa: baja si el juego va lento y sube cuando hay margen
const DPR_MAX = Math.min(devicePixelRatio, 2), DPR_MIN = 1;
let dpr = Math.min(DPR_MAX, 1.5), perf = { t: 0, n: 0 };
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(dpr); composer.setPixelRatio(dpr);
  renderer.setSize(w, h, false); composer.setSize(w, h);
  bloom.resolution.set(w * dpr / 2, h * dpr / 2);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
function adaptQuality(dt) {
  if (document.hidden) return;
  perf.t += dt; perf.n++;
  if (perf.t < 2) return;
  const ms = (perf.t / perf.n) * 1000; perf = { t: 0, n: 0 };
  const next = ms > 24 ? Math.max(DPR_MIN, dpr - 0.25) : ms < 13 ? Math.min(DPR_MAX, dpr + 0.25) : dpr;
  if (next !== dpr) { dpr = next; resize(); }
}
addEventListener('resize', resize); resize();

const clock = new THREE.Clock();
const _p = new THREE.Vector3();
// mover la cámara con WASD o las flechas (desliza sobre la mesa en la dirección en que mirás)
const held = new Set(), _fw = new THREE.Vector3(), _rt = new THREE.Vector3(), _mv = new THREE.Vector3();
const MOVE_KEYS = { w: [0, 1], arrowup: [0, 1], s: [0, -1], arrowdown: [0, -1], a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0] };
addEventListener('keydown', e => { const k = e.key.toLowerCase(); if (MOVE_KEYS[k] && e.target.tagName !== 'INPUT' && !e.metaKey && !e.ctrlKey) { held.add(k); if (k.startsWith('arrow')) e.preventDefault(); } });
addEventListener('keyup', e => held.delete(e.key.toLowerCase()));
addEventListener('blur', () => held.clear());
function moveWASD(dt) {
  if (!held.size) return;
  let f = 0, r = 0; for (const k of held) { f += MOVE_KEYS[k][1]; r += MOVE_KEYS[k][0]; }
  if (!f && !r) return;
  camFly = null; camGoal = null;
  camera.getWorldDirection(_fw); _fw.y = 0;
  if (_fw.lengthSq() < 1e-6) _fw.set(0, 0, -1);
  _fw.normalize(); _rt.crossVectors(_fw, camera.up).normalize();
  const dist = camera.position.distanceTo(controls.target), speed = Math.max(2, dist * 0.6);
  _mv.copy(_fw).multiplyScalar(f).addScaledVector(_rt, r).normalize().multiplyScalar(speed * dt);
  // no dejar que la vista se vaya lejos del tablero
  const lim = 26, nx = controls.target.x + _mv.x, nz = controls.target.z + _mv.z;
  if (Math.abs(nx) > lim) _mv.x = 0; if (Math.abs(nz) > lim) _mv.z = 0;
  controls.target.add(_mv); camera.position.add(_mv);
}
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05), time = clock.elapsedTime;
  if (camFly) {
    camFly.t += dt / camFly.dur;
    const k = Math.min(1, camFly.t), e = k * k * (3 - 2 * k);
    camera.position.lerpVectors(camFly.p0, camFly.p1, e);
    controls.target.lerpVectors(camFly.t0, camFly.t1, e);
    camera.fov = camFly.f0 + (camFly.f1 - camFly.f0) * e; camera.updateProjectionMatrix();
    if (k >= 1) camFly = null;
  }
  if (camGoal) {
    const d = camGoal.clone().sub(controls.target).multiplyScalar(Math.min(1, dt * 6));
    controls.target.add(d); camera.position.add(d);
    if (d.length() < 0.001) camGoal = null;
  }
  if (zoomGoal != null) {
    const off = camera.position.clone().sub(controls.target);
    const d = off.length(), nd = d + (zoomGoal - d) * Math.min(1, dt * 8);
    camera.position.copy(controls.target).add(off.multiplyScalar(nd / d));
    if (Math.abs(zoomGoal - nd) < 0.01) zoomGoal = null;
  }
  if (!pov) { moveWASD(dt); slideBoard(dt); controls.update(); }
  updateLife(dt, time);
  povCamera();
  animGoods(time);
  animArrows(time);
  updateCreatures(dt, time);
  WATER_NORMAL.offset.set(time * 0.035, time * 0.022);
  sun.target.position.copy(controls.target);
  sun.position.copy(controls.target).add(_p.set(3, 18, 2));

  hands.update(dt);
  if (pendingProps && !hands.busy('tile')) { pendingProps = false; if (state) rebuildProps(); }
  hall.update(dt, time);
  if (state) seats.update(dt, time, camera, state.phase === 'over' ? -1 : state.cur, viewerSeat(), controls.target);
  optGroup.visible = !hands.busy('tile');

  markerMat.opacity = 0.3 + Math.sin(time * 3) * 0.1;
  if (ghost.visible) {
    ghost.position.y = 0.12 + Math.sin(time * 3) * 0.02;
    const goal = -rotTurns * Math.PI / 2;
    ghost.rotation.y += (goal - ghost.rotation.y) * Math.min(1, dt * 14);
  } else ghost.rotation.y = -rotTurns * Math.PI / 2;
  for (const o of optGroup.children) {
    const on = o.userData.hit.userData === hoverOpt;
    o.userData.pawn.userData.mat.opacity = on ? 1 : 0.5 + Math.sin(time * 4) * 0.1;
    o.userData.ring.scale.setScalar(on ? 1.25 : 1 + Math.sin(time * 4) * 0.06);
    if (o.userData.icon) { o.userData.icon.position.y = 0.38 + Math.sin(time * 3) * 0.03; o.userData.icon.scale.setScalar(on ? 0.25 : 0.2); }
  }

  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i]; p.t += dt;
    _p.copy(p.pos); _p.y += p.t * 0.25; _p.project(camera);
    p.el.style.left = ((_p.x + 1) / 2) * innerWidth + 'px';
    p.el.style.top = ((1 - _p.y) / 2) * innerHeight + 'px';
    p.el.style.opacity = p.t < 2 ? 1 : Math.max(0, 1 - (p.t - 2) / 0.6);
    if (p.t > 2.6) { p.el.remove(); pops.splice(i, 1); }
  }
  adaptQuality(dt);
  renderer.info.reset();
  composer.render(dt);
});
