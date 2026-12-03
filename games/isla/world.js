// games/isla/world.js — la parte 3D de "La Isla": misma sala, mesa, personajes y manos que Comarca (hall.js),
// y encima la isla de hexágonos hecha a mano con geometría de Three.js (sin modelos descargados).
import * as THREE from 'three';
import { createQuality } from '../../core/quality.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildHall, Seats, Hands, mergeStatic, TABLE_R } from '../../core/hall.js?v=10';
import * as R from './rules.js?v=3';

export { THREE };
export const H = 0.16;          // grosor de los hexágonos de tierra
export const SEA_Y = 0.07;      // altura del agua

// ============ escena (igual que Comarca) ============
export const canvas = document.querySelector('#c');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();
export const scene = new THREE.Scene();
scene.background = new THREE.Color('#0b0806');
scene.fog = new THREE.Fog('#0b0806', 80, 190);
export const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 500);
camera.position.set(0, 26, 30);
export const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.12;
controls.maxPolarAngle = 1.3; controls.minDistance = 4; controls.maxDistance = 80;
controls.screenSpacePanning = false;
controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
scene.add(new THREE.HemisphereLight(0xffe0bc, 0x1c120a, 0.25));
{ const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.08; pm.dispose(); }
export const sun = new THREE.DirectionalLight(0xffcf98, 0.85);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 60 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

export function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function woodTexture() {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); g.fillStyle = '#6e4423'; g.fillRect(0, 0, S, S);
  const rnd = mulberry(99);
  for (let i = 0; i < 260; i++) {
    const y0 = rnd() * S, dark = rnd() < 0.55, k1 = 1 + Math.floor(rnd() * 3), ph = rnd() * 6;
    g.strokeStyle = dark ? `rgba(45,24,10,${0.04 + rnd() * 0.1})` : `rgba(180,120,70,${0.03 + rnd() * 0.07})`;
    g.lineWidth = 1 + rnd() * 4; g.beginPath();
    for (let x = 0; x <= S; x += 8) { const y = y0 + Math.sin((x / S) * Math.PI * 2 * k1 + ph) * 10 + Math.sin((x / S) * Math.PI * 2 * 7 + ph * 2) * 2; x === 0 ? g.moveTo(x, y) : g.lineTo(x, y); }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO;
  return t;
}
const tableWood = woodTexture(); tableWood.repeat.set(1, 1.6);
export const hall = buildHall(scene, tableWood);
export const seats = new Seats(scene);
export const hands = new Hands(scene, seats);

// ============ la isla vive en su propio grupo (1 unidad = radio de un hexágono) ============
export const board = new THREE.Group(); scene.add(board);
export const toWorld = v => v.multiplyScalar(board.scale.x).add(board.position);
const island = new THREE.Group(); board.add(island);
let islandHalf = { x: 16, z: 14 };
export const islandSpan = () => Math.max(islandHalf.x, islandHalf.z);
export const getIslandHalf = () => islandHalf;       // terreno fijo
const pieces = new THREE.Group(); board.add(pieces);       // pueblos, ciudades, caminos
export const optGroup = new THREE.Group(); board.add(optGroup); // lugares donde se puede construir
function fitIsland(layout) {
  const T = R.topo(layout);
  let mx = 0, mz = 0;
  for (const p of T.sea) { mx = Math.max(mx, Math.abs(p.x)); mz = Math.max(mz, Math.abs(p.z)); }
  const s = Math.min(2.7, (TABLE_R.x - 2.5) / (mx + 1.1), (TABLE_R.z - 2.5) / (mz + 1.2));
  board.scale.setScalar(s); board.position.set(0, 0, 0);
  islandHalf = { x: (mx + 1) * s, z: (mz + 1) * s };
  return s;
}

// ============ texturas pintadas ============
function canvasTex(size, paint, rep = 1) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  paint(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO;
  if (rep !== 1) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); }
  return t;
}
function speckle(g, S, rnd, n, cols, rMin, rMax, alpha = 0.5) {
  for (let i = 0; i < n; i++) { g.globalAlpha = alpha * (0.5 + rnd() * 0.5); g.fillStyle = cols[Math.floor(rnd() * cols.length)]; g.beginPath(); g.ellipse(rnd() * S, rnd() * S, rMin + rnd() * (rMax - rMin), rMin + rnd() * (rMax - rMin), rnd() * 3, 0, 7); g.fill(); }
  g.globalAlpha = 1;
}
const GROUND = {
  bosque: (g, S, r) => { g.fillStyle = '#2e5226'; g.fillRect(0, 0, S, S); speckle(g, S, r, 900, ['#24421e', '#3b6530', '#4a3a22', '#1d3618'], 2, 9); speckle(g, S, r, 300, ['#6b5530', '#7d6338'], 1, 3, 0.6); },
  pradera: (g, S, r) => { g.fillStyle = '#6aa241'; g.fillRect(0, 0, S, S); speckle(g, S, r, 700, ['#5e9438', '#7cb64e', '#88c25a'], 3, 10, 0.45); g.strokeStyle = '#8fcf5f'; g.globalAlpha = 0.5; for (let i = 0; i < 900; i++) { const x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); g.lineTo(x + r() * 3 - 1.5, y - 4 - r() * 5); g.stroke(); } g.globalAlpha = 1; speckle(g, S, r, 140, ['#fff8e0', '#f6e05a', '#f1b6d8'], 1.2, 2.4, 0.9); },
  campo: (g, S, r) => { g.fillStyle = '#c9a03a'; g.fillRect(0, 0, S, S); g.save(); g.translate(S / 2, S / 2); g.rotate(0.5); for (let y = -S; y < S; y += 18) { g.fillStyle = (y / 18) % 2 ? '#d8b24c' : '#b88d2e'; g.fillRect(-S, y, 2 * S, 12); } g.restore(); speckle(g, S, r, 500, ['#e6c35e', '#a37a22', '#f0d27a'], 1, 4, 0.5); },
  cerro: (g, S, r) => { g.fillStyle = '#a4573a'; g.fillRect(0, 0, S, S); speckle(g, S, r, 600, ['#8f4630', '#b86a48', '#7a3a26', '#c98a62'], 3, 14, 0.45); g.strokeStyle = '#6b2e1d'; g.globalAlpha = 0.5; for (let i = 0; i < 60; i++) { let x = r() * S, y = r() * S; g.lineWidth = 1 + r(); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += r() * 30 - 15; y += r() * 30 - 15; g.lineTo(x, y); } g.stroke(); } g.globalAlpha = 1; },
  montana: (g, S, r) => { g.fillStyle = '#7b7d7c'; g.fillRect(0, 0, S, S); speckle(g, S, r, 900, ['#6a6c6b', '#8e908e', '#5a5c5b', '#a0a29f'], 2, 9, 0.5); speckle(g, S, r, 200, ['#5f7a45'], 3, 8, 0.4); },
  desierto: (g, S, r) => { g.fillStyle = '#dcc285'; g.fillRect(0, 0, S, S); g.strokeStyle = '#c8aa68'; g.lineWidth = 2; g.globalAlpha = 0.55; for (let y = 0; y < S; y += 14) { g.beginPath(); for (let x = 0; x <= S; x += 8) { const yy = y + Math.sin(x / 40 + y) * 5; x ? g.lineTo(x, yy) : g.moveTo(x, yy); } g.stroke(); } g.globalAlpha = 1; speckle(g, S, r, 300, ['#e9d49c', '#b8975a'], 1, 3, 0.6); },
};
const texLoader = new THREE.TextureLoader();
// texturas CC0 de Poly Haven (assets/isla), achicadas a 512 px
function photo(name, rep = 1, srgb = true) {
  const t = texLoader.load(`assets/isla/${name}.jpg`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = MAX_ANISO;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const groundMat = {
  pradera: new THREE.MeshStandardMaterial({ map: photo('pasto', 1.3), roughness: 0.95 }),
  bosque: new THREE.MeshStandardMaterial({ map: photo('bosque', 1.2), roughness: 0.95 }),
  cerro: new THREE.MeshStandardMaterial({ map: photo('arcilla', 1.2), roughness: 0.95 }),
  montana: new THREE.MeshStandardMaterial({ map: photo('pedregal', 1.2), roughness: 0.9 }),
  desierto: new THREE.MeshStandardMaterial({ map: photo('arena', 1.1), roughness: 0.95 }),
  campo: new THREE.MeshStandardMaterial({ map: canvasTex(512, (g, S) => GROUND.campo(g, S, mulberry(77))), roughness: 0.95 }),
};
const rockMat = new THREE.MeshStandardMaterial({ map: photo('roca', 1), normalMap: photo('roca_normal', 1, false), roughness: 0.85, flatShading: true });
const clayMat = new THREE.MeshStandardMaterial({ map: photo('arcilla', 0.6), roughness: 0.95 });
// borde claro de cada ficha (como un cartón grueso pintado)
const rimTex = canvasTex(256, (g, S) => { g.fillStyle = '#e9d8ab'; g.fillRect(0, 0, S, S); speckle(g, S, mulberry(4), 500, ['#dcc897', '#f3e5bd', '#cdb886'], 1, 4, 0.45); });
const rimMat = new THREE.MeshStandardMaterial({ map: rimTex, roughness: 0.8 });
const sideTex = canvasTex(128, (g) => {
  const rnd = mulberry(31), gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, '#6f9a3a'); gr.addColorStop(0.14, '#557a2c'); gr.addColorStop(0.2, '#6b4a2c'); gr.addColorStop(0.6, '#5a3d24'); gr.addColorStop(1, '#3f2a19');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 200; i++) { g.fillStyle = ['#7d5a38', '#4a3220', '#8a7a66', '#2f2016'][i % 4]; g.globalAlpha = 0.5; g.beginPath(); g.ellipse(rnd() * 128, 24 + rnd() * 104, 1 + rnd() * 2.5, 0.8 + rnd() * 1.6, 0, 0, 7); g.fill(); }
});
const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.95 });
const sandMat = new THREE.MeshStandardMaterial({ color: '#cdb27a', roughness: 1 });
// agua con olitas (normal hecha con ruido), igual que el río de Comarca
export const WATER_NORMAL = (() => {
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
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); return t;
})();
const frameMat = new THREE.MeshStandardMaterial({ map: tableWood.clone(), color: '#8a6038', roughness: 0.7 });
frameMat.map.repeat.set(0.3, 0.05);

// ============ ayudas de geometría ============
const matCache = {};
export const M = (c, o = {}) => (matCache[c + JSON.stringify(o)] ||= new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o }));
const shadowy = o => { o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; };
function gableGeo() {
  const s = new THREE.Shape(); s.moveTo(-0.5, 0); s.lineTo(0.5, 0); s.lineTo(0, 0.5); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }); g.translate(0, 0, -0.5); return g;
}
const GABLE = gableGeo();
const boxGeo = new THREE.BoxGeometry(1, 1, 1); boxGeo.translate(0, 0.5, 0);
const mesh = (geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); return m; };
const hexGeo = r => { const g = new THREE.CylinderGeometry(r, r, 1, 6, 1); g.translate(0, 0.5, 0); return g; };
const tileGeo = hexGeo(0.995);
const R_IN = 0.86; // radio del terreno adentro del borde claro
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// 0 en el borde y en el centro (donde va el número), 1 en el resto
function hexMask(x, z) {
  let d = 0; for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; d = Math.max(d, x * Math.cos(a) + z * Math.sin(a)); }
  return smooth(0, 0.16, R_IN * 0.866 - d) * smooth(0.33, 0.5, Math.hypot(x, z));
}
function waves(rnd, n = 5, f = 12) { const w = Array.from({ length: n }, () => ({ kx: (rnd() - 0.5) * f, kz: (rnd() - 0.5) * f, p: rnd() * 6.28, a: 0.5 + rnd() })); const tot = w.reduce((s, o) => s + o.a, 0); return (x, z) => w.reduce((s, o) => s + o.a * Math.sin(o.kx * x + o.kz * z + o.p), 0) / tot; }
/** Altura del terreno según el tipo (en coordenadas de la ficha). */
function heightFn(t, rnd) {
  const n = waves(rnd), n2 = waves(rnd, 4, 30);
  if (t === 'cerro') {
    const bumps = Array.from({ length: 3 }, (_, i) => { const a = (i / 3) * 6.28 + rnd(), r = 0.52 + rnd() * 0.1; return { x: Math.cos(a) * r, z: Math.sin(a) * r, h: 0.08 + rnd() * 0.05 }; });
    return (x, z) => hexMask(x, z) * (0.015 * (n(x, z) + 1) + bumps.reduce((s, b) => s + b.h * Math.exp(-((x - b.x) ** 2 + (z - b.z) ** 2) / 0.02), 0));
  }
  const amp = { pradera: 0.03, bosque: 0.025, campo: 0.008, montana: 0.06, desierto: 0.05 }[t];
  if (t === 'desierto') return (x, z) => hexMask(x, z) * amp * (Math.sin(x * 9 + z * 5 + n(x, z) * 2.5) * 0.5 + 0.5);
  return (x, z) => hexMask(x, z) * amp * (n(x, z) + 1 + n2(x, z) * 0.3);
}
function hexSurface(hf, K = 16) {
  const pos = [], uv = [], ids = new Map(), index = [], step = R_IN / K;
  for (let i = -K; i <= K; i++) for (let j = -K; j <= K; j++) {
    if (Math.abs(i + j) > K) continue;
    const lx = (i + j * 0.5) * step, lz = j * 0.8660254 * step, x = -lz, z = lx; // girado: puntas hacia ±z
    ids.set(i * 1000 + j, pos.length / 3); pos.push(x, hf(x, z), z); uv.push(x / (2 * R_IN) + 0.5, z / (2 * R_IN) + 0.5);
  }
  const id = (i, j) => ids.get(i * 1000 + j);
  for (let i = -K; i < K; i++) for (let j = -K; j < K; j++) {
    const a = id(i, j), b = id(i + 1, j), c = id(i, j + 1), d = id(i + 1, j + 1);
    if (a != null && b != null && c != null) index.push(a, c, b);
    if (b != null && d != null && c != null) index.push(b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index); g.computeVertexNormals(); return g;
}
function jitter(geo, rnd, k, keepBase = true) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { if (keepBase && p.getY(i) < 1e-3) continue; p.setXYZ(i, p.getX(i) + (rnd() - 0.5) * k, p.getY(i) + (rnd() - 0.5) * k * 0.6, p.getZ(i) + (rnd() - 0.5) * k); }
  geo.computeVertexNormals(); return geo;
}

// ============ props del paisaje ============
function pine(rnd, s = 1) {
  const g = new THREE.Group(), green = ['#2f6b35', '#285e2f', '#3a7a3c', '#24552a'][Math.floor(rnd() * 4)];
  g.add(mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.08, 6), M('#5a3a22'), 0, 0.04, 0));
  for (let k = 0; k < 3; k++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.1 - k * 0.022, 0.13, 7), M(green, { flatShading: true })); c.position.y = 0.11 + k * 0.07; g.add(c); }
  g.scale.setScalar(s); return g;
}
function leafy(rnd, s = 1) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.015, 0.022, 0.1, 6), M('#5a3a22'), 0, 0.05, 0));
  g.add(mesh(jitter(new THREE.IcosahedronGeometry(0.085, 1), rnd, 0.03, false), M(['#4f8a38', '#5c9a40', '#447c30'][Math.floor(rnd() * 3)], { flatShading: true }), 0, 0.15, 0));
  g.scale.setScalar(s); return g;
}
const sheepParts = { body: new THREE.IcosahedronGeometry(0.05, 1), head: new THREE.BoxGeometry(0.035, 0.035, 0.045), leg: new THREE.CylinderGeometry(0.007, 0.007, 0.04, 4) };
function sheep(rnd) {
  const g = new THREE.Group(), body = mesh(sheepParts.body, M('#f1ede2'), 0, 0.06, 0, 1.35, 0.95, 1);
  const head = mesh(sheepParts.head, M('#2b2420'), 0.075, 0.075, 0); head.name = 'head';
  g.add(body, head);
  for (const [x, z] of [[0.035, 0.025], [0.035, -0.025], [-0.035, 0.025], [-0.035, -0.025]]) g.add(mesh(sheepParts.leg, M('#2b2420'), x, 0.02, z));
  g.rotation.y = rnd() * 6.28; g.userData.keep = true; g.userData.sheep = { ph: rnd() * 6, head };
  return g;
}
function fence(len) {
  const g = new THREE.Group(), w = M('#8a6a42');
  for (let i = 0; i <= 4; i++) g.add(mesh(boxGeo, w, -len / 2 + (i * len) / 4, 0, 0, 0.012, 0.06, 0.012));
  g.add(mesh(boxGeo, w, 0, 0.035, 0, len, 0.008, 0.008), mesh(boxGeo, w, 0, 0.018, 0, len, 0.008, 0.008));
  return g;
}
const windmills = [];
function windmill() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.045, 0.065, 0.2, 10), M('#e8dfcc'), 0, 0.1, 0));
  g.add(mesh(new THREE.ConeGeometry(0.06, 0.08, 10), M('#7a3b25'), 0, 0.24, 0));
  g.add(mesh(boxGeo, M('#4a3220'), 0, 0, 0.062, 0.03, 0.05, 0.01));
  const blades = new THREE.Group(); blades.position.set(0, 0.19, 0.075); blades.userData.keep = true;
  for (let k = 0; k < 4; k++) { const b = new THREE.Group(); b.rotation.z = (k * Math.PI) / 2; b.add(mesh(boxGeo, M('#5a3a22'), 0, 0, 0, 0.008, 0.17, 0.006), mesh(boxGeo, M('#efe6d0'), 0.018, 0.04, 0, 0.03, 0.13, 0.003)); blades.add(b); }
  g.add(blades); windmills.push(blades);
  return g;
}
function haystack() { const g = new THREE.Group(); g.add(mesh(new THREE.SphereGeometry(0.05, 10, 6, 0, 6.3, 0, 1.7), M('#d9b44a'), 0, 0, 0, 1, 1.1, 1)); return g; }
const wheatClump = (() => {
  const parts = [], rnd = mulberry(5), col = (g, c) => { const cc = new THREE.Color(c), a = []; for (let i = 0; i < g.attributes.position.count; i++) a.push(cc.r, cc.g, cc.b); g.setAttribute('color', new THREE.Float32BufferAttribute(a, 3)); return g; };
  for (let k = 0; k < 7; k++) {
    const x = (rnd() - 0.5) * 0.05, z = (rnd() - 0.5) * 0.05, h = 0.07 + rnd() * 0.035, tx = (rnd() - 0.5) * 0.25, tz = (rnd() - 0.5) * 0.25;
    const stem = col(new THREE.CylinderGeometry(0.0035, 0.005, h, 4), '#b99a3e'); stem.translate(0, h / 2, 0);
    const ear = col(new THREE.SphereGeometry(0.011, 6, 5), ['#f2c94c', '#e8b93a', '#f6d46a'][k % 3]); ear.scale(1, 2.6, 1); ear.translate(0, h + 0.022, 0);
    for (const g of [stem, ear]) { g.rotateX(tz); g.rotateZ(tx); g.translate(x, 0, z); parts.push(g); }
  }
  return mergeGeometries(parts.map(g => g.toNonIndexed()));
})();
const wheatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
function wheat(rnd, hf, count = 150) {
  const im = new THREE.InstancedMesh(wheatClump, wheatMat, count), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  let i = 0, tries = 0;
  while (i < count && tries++ < 5000) {
    const x = (rnd() - 0.5) * 1.6, z = (rnd() - 0.5) * 1.6;
    if (hexMask(x, z) < 0.35 || Math.abs((x * 0.88 + z * 0.48) * 7) % 1 < 0.22) continue; // surcos
    q.setFromAxisAngle(up, rnd() * 6.28);
    m4.compose(new THREE.Vector3(x, hf(x, z), z), q, new THREE.Vector3(1.1 + rnd() * 0.4, 0.9 + rnd() * 0.5, 1.1 + rnd() * 0.4)); im.setMatrixAt(i++, m4);
  }
  im.count = i; im.castShadow = true; im.receiveShadow = true; return im;
}
function clayHill(rnd) {
  const g = new THREE.Group();
  g.add(mesh(jitter(new THREE.SphereGeometry(0.2, 12, 8, 0, 6.3, 0, 1.4), rnd, 0.04), clayMat, 0, -0.02, 0, 1, 0.55 + rnd() * 0.3, 1));
  return g;
}
function brickStack() {
  const g = new THREE.Group(), m = M('#b4522f');
  for (let y = 0; y < 3; y++) for (let k = 0; k < 3 - (y === 2 ? 1 : 0); k++) g.add(mesh(boxGeo, m, (k - 1) * 0.034 + (y % 2) * 0.017, y * 0.018, 0, 0.03, 0.016, 0.06));
  return g;
}
function kiln() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.07, 12), M('#8a4630'), 0, 0.035, 0));
  g.add(mesh(new THREE.SphereGeometry(0.07, 12, 6, 0, 6.3, 0, 1.57), M('#7a3c28'), 0, 0.07, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.08, 8), M('#5a3020'), 0.03, 0.15, 0));
  g.add(mesh(boxGeo, M('#1a0d08'), 0, 0.005, 0.07, 0.04, 0.045, 0.02));
  return g;
}
function peak(rnd, s) {
  const g = new THREE.Group();
  const geo = jitter(new THREE.ConeGeometry(0.34, 0.6, 9, 4), rnd, 0.09); geo.translate(0, 0.3, 0);
  g.add(mesh(geo, rockMat));
  const cap = jitter(new THREE.ConeGeometry(0.12, 0.17, 9, 1), rnd, 0.03); cap.translate(0, 0.52, 0);
  g.add(mesh(cap, M('#f4f6f8', { flatShading: true, roughness: 0.55 })));
  g.scale.set(s, s * (0.9 + rnd() * 0.4), s); g.rotation.y = rnd() * 6;
  return g;
}
function rock(rnd, s = 1, c) { return mesh(jitter(new THREE.DodecahedronGeometry(0.05, 0), rnd, 0.02, false), c ? M(c, { flatShading: true }) : rockMat, 0, 0.02, 0, s, s * 0.7, s); }
function mineEntrance() {
  const g = new THREE.Group();
  g.add(mesh(boxGeo, M('#5a3a22'), -0.04, 0, 0, 0.015, 0.08, 0.015), mesh(boxGeo, M('#5a3a22'), 0.04, 0, 0, 0.015, 0.08, 0.015), mesh(boxGeo, M('#5a3a22'), 0, 0.08, 0, 0.1, 0.015, 0.02));
  g.add(mesh(boxGeo, M('#120a06'), 0, 0, -0.01, 0.07, 0.075, 0.01));
  const cart = mesh(boxGeo, M('#6b4a2c'), 0, 0, 0.07, 0.05, 0.03, 0.035); g.add(cart);
  g.add(mesh(boxGeo, M('#9a9c9e'), 0, 0.03, 0.07, 0.04, 0.012, 0.03));
  return g;
}
function dune(rnd) { return mesh(new THREE.SphereGeometry(0.2, 14, 6, 0, 6.3, 0, 1.2), M('#d8bd7e'), 0, -0.05, 0, 1 + rnd() * 0.4, 0.4, 0.7 + rnd() * 0.3); }
function deadTree(rnd) {
  const g = new THREE.Group(), m = M('#6a4a2e');
  g.add(mesh(new THREE.CylinderGeometry(0.008, 0.016, 0.16, 5), m, 0, 0.08, 0));
  for (let k = 0; k < 3; k++) { const b = mesh(new THREE.CylinderGeometry(0.004, 0.008, 0.07, 4), m, 0, 0.1 + k * 0.02, 0); b.rotation.z = (k % 2 ? 1 : -1) * 0.8; b.rotation.y = k * 2; b.position.x = (k % 2 ? -1 : 1) * 0.02; g.add(b); }
  return g;
}
const CORNERS = Array.from({ length: 6 }, (_, k) => [Math.cos((Math.PI / 3) * k - Math.PI / 2), Math.sin((Math.PI / 3) * k - Math.PI / 2)]);
// lugar libre dentro del hexágono (lejos de la ficha del número y del borde)
function spot(rnd, used, rMin = 0.42, rMax = 0.68, gap = 0.12) {
  rMax = Math.min(rMax, 0.68);
  for (let t = 0; t < 40; t++) {
    const a = rnd() * Math.PI * 2, r = rMin + rnd() * (rMax - rMin), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (CORNERS.some(c => Math.hypot(c[0] - x, c[1] - z) < 0.42)) continue; // las esquinas son para los pueblos
    if (used.every(u => Math.hypot(u.x - x, u.z - z) > gap + u.r)) { const p = { x, z, r: gap }; used.push(p); return p; }
  }
  return null;
}
function decorate(t, rnd, hf) {
  const g = new THREE.Group(), used = [];
  const put = (o, p) => { if (!p) return; o.position.set(p.x, hf(p.x, p.z) - 0.004, p.z); g.add(o); };
  if (t === 'bosque') { for (let i = 0; i < 16; i++) put(rnd() < 0.75 ? pine(rnd, 0.9 + rnd() * 0.5) : leafy(rnd, 0.9 + rnd() * 0.4), spot(rnd, used, 0.4, 0.78, 0.09)); }
  else if (t === 'pradera') {
    const f = fence(0.32); put(f, spot(rnd, used, 0.55, 0.7, 0.2)); if (f.parent) f.rotation.y = Math.atan2(f.position.x, f.position.z) + Math.PI / 2;
    for (let i = 0; i < 5; i++) put(sheep(rnd), spot(rnd, used, 0.42, 0.74, 0.08));
    for (let i = 0; i < 3; i++) put(leafy(rnd, 0.7), spot(rnd, used, 0.5, 0.78, 0.1));
  } else if (t === 'campo') {
    g.add(wheat(rnd, hf));
    const w = windmill(); put(w, spot(rnd, used, 0.5, 0.62, 0.15)); if (w.parent) w.rotation.y = Math.atan2(w.position.x, w.position.z);
    for (let i = 0; i < 2; i++) put(haystack(), spot(rnd, used, 0.45, 0.75, 0.08));
  } else if (t === 'cerro') {
    for (let i = 0; i < 1; i++) put(clayHill(rnd), spot(rnd, used, 0.5, 0.62, 0.22));
    put(kiln(), spot(rnd, used, 0.45, 0.72, 0.1));
    for (let i = 0; i < 2; i++) { const b = brickStack(); put(b, spot(rnd, used, 0.42, 0.75, 0.07)); b.rotation.y = rnd() * 3; }
  } else if (t === 'montana') {
    for (let i = 0; i < 3; i++) put(peak(rnd, 0.75 + rnd() * 0.35), spot(rnd, used, 0.48, 0.6, 0.24));
    const m = mineEntrance(); put(m, spot(rnd, used, 0.44, 0.7, 0.1)); if (m.parent) m.rotation.y = Math.atan2(m.position.x, m.position.z);
    for (let i = 0; i < 5; i++) put(rock(rnd, 0.8 + rnd()), spot(rnd, used, 0.4, 0.8, 0.05));
  } else if (t === 'desierto') {
    
    for (let i = 0; i < 4; i++) put(rock(rnd, 0.7 + rnd() * 0.8, '#b49a68'), spot(rnd, used, 0.3, 0.8, 0.05));
    put(deadTree(rnd), spot(rnd, used, 0.4, 0.75, 0.1));
  }
  return g;
}

// ============ fichas con número ============
export const PIPS = n => (n ? 6 - Math.abs(7 - n) : 0);
const tokenSide = M('#d8c69c'), tokenTopCache = {};
function tokenMat(n) {
  return (tokenTopCache[n] ||= new THREE.MeshStandardMaterial({ roughness: 0.7, map: canvasTex(256, (g, S) => {
    const gr = g.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2); gr.addColorStop(0, '#f6ead0'); gr.addColorStop(1, '#dcc79c');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    g.strokeStyle = '#8a6a42'; g.lineWidth = 8; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 12, 0, 7); g.stroke();
    const hot = n === 6 || n === 8;
    g.fillStyle = hot ? '#b3261e' : '#2a1d12'; g.font = `700 ${hot ? 118 : 104}px Cinzel, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(n), S / 2, S / 2 - 14);
    const k = PIPS(n); for (let i = 0; i < k; i++) { g.beginPath(); g.arc(S / 2 + (i - (k - 1) / 2) * 20, S / 2 + 62, 7, 0, 7); g.fill(); }
  }) }));
}
const tokenGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.05, 40);
export const tokens = [];

/** Una ficha suelta (para las imágenes de la ayuda). */
export function tileSample(t, n, seed = 5) {
  const rnd = mulberry(seed), tg = new THREE.Group();
  const base = new THREE.Mesh(tileGeo, rimMat); base.scale.y = H; tg.add(base);
  const hf = heightFn(t, rnd);
  const ground = new THREE.Mesh(hexSurface(hf), groundMat[t]); ground.position.y = H + 0.006; tg.add(ground);
  const deco = decorate(t, rnd, hf); deco.position.y = H + 0.006; tg.add(deco);
  if (n) { const tk = new THREE.Mesh(tokenGeo, [tokenSide, tokenMat(n), tokenSide]); tk.position.y = H + 0.031; tk.rotation.y = Math.PI / 2; tg.add(tk); }
  return tg;
}
export const harborSign = k => signTex(k);
// ============ puertos ============
const RES_EMOJI = { madera: '🪵', ladrillo: '🧱', lana: '🐑', trigo: '🌾', piedra: '🪨' };
export { RES_EMOJI };
function signTex(k) {
  return canvasTex(256, (g, S) => {
    g.fillStyle = '#f2e6c8'; g.strokeStyle = '#6b4a2c'; g.lineWidth = 12;
    g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 10, 0, 7); g.fill(); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (k === '3') { g.fillStyle = '#2a1d12'; g.font = '700 50px Cinzel, serif'; g.fillText('?', S / 2, S / 2 - 44); g.font = '800 82px "Alegreya Sans", sans-serif'; g.fillText('3:1', S / 2, S / 2 + 34); }
    else { g.font = '84px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif'; g.fillText(RES_EMOJI[k], S / 2, S / 2 - 30); g.fillStyle = '#2a1d12'; g.font = '800 70px "Alegreya Sans", sans-serif'; g.fillText('2:1', S / 2, S / 2 + 52); }
  });
}
const boats = [];
function harbor(st, h) {
  const T = R.topo(st.layout), e = T.edges[h.e], A = T.verts[e.a], B = T.verts[e.b];
  const land = T.hexes[e.hexes[0]], mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
  const out = new THREE.Vector2(mx - land.x, mz - land.z).normalize();
  const g = new THREE.Group(), plank = M('#8a6038');
  // muelle: dos pasarelas desde las esquinas hasta la plataforma
  const end = { x: mx + out.x * 0.42, z: mz + out.y * 0.42 };
  for (const V of [A, B]) {
    const dx = end.x - V.x, dz = end.z - V.z, L = Math.hypot(dx, dz);
    const p = mesh(boxGeo, plank, (V.x + end.x) / 2, SEA_Y + 0.02, (V.z + end.z) / 2, 0.06, 0.02, L);
    p.rotation.y = Math.atan2(dx, dz); g.add(p);
  }
  const deck = mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 8), plank, end.x, SEA_Y + 0.02, end.z); g.add(deck);
  for (let k = 0; k < 4; k++) { const a = (k / 4) * 6.28 + 0.4; g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 5), M('#5a3a22'), end.x + Math.cos(a) * 0.11, SEA_Y - 0.03, end.z + Math.sin(a) * 0.11)); }
  // cartel
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTex(h.k), depthWrite: false }));
  sp.scale.setScalar(0.42); sp.position.set(end.x, 0.48, end.z); g.add(sp);
  g.add(mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.26, 5), M('#5a3a22'), end.x, SEA_Y + 0.15, end.z));
  // barquito
  const boat = new THREE.Group(); boat.userData.keep = true;
  const hull = mesh(new THREE.CylinderGeometry(0.06, 0.04, 0.05, 8, 1, false, 0, Math.PI), M('#6b4226'), 0, 0.02, 0, 1, 1, 2.2); hull.rotation.z = Math.PI; hull.rotation.y = Math.PI / 2;
  boat.add(hull, mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 4), M('#5a3a22'), 0, 0.11, 0));
  const sail = mesh(new THREE.PlaneGeometry(0.1, 0.12), M('#efe4c6', { side: THREE.DoubleSide }), 0.0, 0.12, 0.01); sail.rotation.y = Math.PI / 2; boat.add(sail);
  const side = new THREE.Vector2(-out.y, out.x);
  boat.position.set(end.x + side.x * 0.26 + out.x * 0.1, SEA_Y - 0.01, end.z + side.y * 0.26 + out.y * 0.1);
  boat.rotation.y = Math.atan2(out.x, out.y);
  boat.userData.base = boat.position.clone(); boat.userData.ph = h.e;
  g.add(boat); boats.push(boat);
  return g;
}

// ============ armar la isla ============
let builtFor = null, water = null;
const WATER_NORMALS = (() => { const t = texLoader.load('assets/isla/agua_normal.jpg'); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; })();
const WATER_NORMALS2 = WATER_NORMALS.clone(); WATER_NORMALS2.wrapS = WATER_NORMALS2.wrapT = THREE.RepeatWrapping;
// agua: color profundo, olas que se mueven (dos capas en sentidos distintos) y una capa brillante que refleja la sala
const waterMat = new THREE.MeshPhysicalMaterial({
  color: '#0f4f66', roughness: 0.38, metalness: 0, normalMap: WATER_NORMALS, normalScale: new THREE.Vector2(0.6, 0.6),
  clearcoat: 0.7, clearcoatRoughness: 0.12, clearcoatNormalMap: WATER_NORMALS2, clearcoatNormalScale: new THREE.Vector2(0.4, 0.4),
  envMapIntensity: 0.9,
});
export let islandScale = 1;
// cada hexágono y cada puerto es un grupo propio (fusionado por dentro) para poder animar el armado de la isla
function pieceGroup(g, kind) {
  shadowy(g); const keep = []; g.traverse(o => { if (o !== g && o.userData.keep) keep.push(o); });
  mergeStatic(g, keep); g.userData.intro = kind; g.userData.home = g.position.clone();
}
/**
 * Armado de la isla a la vista: caen los hexágonos uno por uno (en orden al azar), después los números
 * y al final los puertos con su barquito. Devuelve cuánto dura (segundos).
 */
let islandIntro = null;
export function introIsland(seed) {
  const rnd = mulberry(seed), by = { tile: [], token: [], port: [] };
  for (const o of island.children) if (o.userData.intro) by[o.userData.intro].push(o);
  const order = a => a.map(o => [rnd(), o]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
  const items = [];
  let t = 0.3;
  for (const o of order(by.tile)) { items.push({ o, at: t, h: 3 }); t += 0.11; }
  t += 0.5; const tNum = t;
  for (const o of order(by.token)) { items.push({ o, at: t, h: 2, flip: true }); t += 0.08; }
  t += 0.5; const tPort = t;
  for (const o of order(by.port)) { items.push({ o, at: t, h: 2 }); t += 0.18; }
  for (const it of items) { it.home = it.o.position.clone(); it.o.visible = false; }
  islandIntro = { items, t: 0, end: t + 0.6, tNum, tPort };
  robber.visible = false;
  return islandIntro;
}
export const islandIntroBusy = () => !!islandIntro;
function animIntro(dt) {
  if (!islandIntro) return;
  const I = islandIntro; I.t += dt;
  for (const it of I.items) {
    const u = Math.max(0, Math.min(1, (I.t - it.at) / 0.45));
    if (u <= 0) continue;
    it.o.visible = true;
    const b = u < 1 ? 1 - u * u : 0; // cae y se asienta
    it.o.position.set(it.home.x, it.home.y + b * it.h + Math.sin(u * Math.PI) * 0.05, it.home.z);
    if (it.flip) it.o.rotation.z = (1 - u) * Math.PI;
  }
  if (I.t > I.end) { for (const it of I.items) { it.o.visible = it.o.userData.intro !== 'token' || it.o.userData.hex !== robberHex; it.o.position.copy(it.home); it.o.rotation.z = 0; } robber.visible = true; islandIntro = null; }
}
let robberHex = -1;
export function buildIsland(st) {
  const key = st.layout + ':' + st.hexes.map(h => h.t[0] + h.n).join('') + ':' + st.harbors.map(h => h.e + h.k).join(',');
  if (builtFor === key) return false;
  builtFor = key;
  island.clear(); windmills.length = 0; boats.length = 0; tokens.length = 0;
  islandScale = fitIsland(st.layout); groundLayout = st.layout;
  const T = R.topo(st.layout), rnd = mulberry(R.visualSeed(st) ^ 0x5151);
  const statics = new THREE.Group(); island.add(statics);
  // mar: el agua de los ejemplos de three.js (refleja la sala y se mueve), en hexágonos con borde claro
  if (water) { water.geometry.dispose(); board.remove(water); }
  const hexes2d = [...T.sea, ...T.hexes].map(p => { const g = new THREE.CircleGeometry(1.0, 6); g.rotateZ(Math.PI / 6); g.translate(p.x, -p.z, 0); return g; });
  const wg = mergeGeometries(hexes2d);
  { const pos = wg.attributes.position, uv = wg.attributes.uv; for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) * 0.35, pos.getY(i) * 0.35); }
  waterMat.envMap = scene.environment; // refleja la sala (la luz de ambiente de la escena)
  water = new THREE.Mesh(wg, waterMat);
  water.rotation.x = -Math.PI / 2; water.position.y = SEA_Y; water.receiveShadow = true; board.add(water);
  const ring = (() => { const sh = new THREE.Shape(), hole = new THREE.Path(); for (let k = 0; k <= 6; k++) { const a = (k * Math.PI) / 3 + Math.PI / 6; (k ? sh.lineTo.bind(sh) : sh.moveTo.bind(sh))(Math.cos(a) * 0.995, Math.sin(a) * 0.995); (k ? hole.lineTo.bind(hole) : hole.moveTo.bind(hole))(Math.cos(a) * 0.93, Math.sin(a) * 0.93); } sh.holes.push(hole); const g = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: false }); g.rotateX(-Math.PI / 2); return g; })();
  statics.add(new THREE.Mesh(mergeGeometries(T.sea.map(p => ring.clone().translate(p.x, SEA_Y + 0.002, p.z))), rimMat));
  // marco de madera alrededor del mar
  const outer = new Map();
  for (const p of T.sea) for (let k = 0; k < 6; k++) {
    const a = R.corner(p, k), b = R.corner(p, (k + 1) % 6), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, key = Math.round(mx * 100) + ',' + Math.round(mz * 100);
    outer.set(key, outer.has(key) ? null : { a, b, mx, mz, p });
  }
  for (const h of T.hexes) for (let k = 0; k < 6; k++) { const a = R.corner(h, k), b = R.corner(h, (k + 1) % 6); outer.set(Math.round((a.x + b.x) * 50) + ',' + Math.round((a.z + b.z) * 50), null); }
  for (const e of outer.values()) {
    if (!e) continue;
    const dx = e.b.x - e.a.x, dz = e.b.z - e.a.z, L = Math.hypot(dx, dz);
    const o = new THREE.Vector2(e.mx - e.p.x, e.mz - e.p.z).normalize();
    const m = mesh(boxGeo, frameMat, e.mx + o.x * 0.07, 0, e.mz + o.y * 0.07, 0.16, 0.2, L + 0.1);
    m.rotation.y = Math.atan2(dx, dz); statics.add(m);
  }
  // hexágonos de tierra con su paisaje
  st.hexes.forEach((hx, i) => {
    const p = T.hexes[i];
    // ficha: base con borde claro + terreno con relieve encima + paisaje
    const tg = new THREE.Group(); tg.position.set(p.x, 0, p.z); tg.rotation.y = (Math.floor(rnd() * 6) * Math.PI) / 3;
    const base = new THREE.Mesh(tileGeo, rimMat); base.scale.y = H; tg.add(base);
    const hf = heightFn(hx.t, rnd);
    const ground = new THREE.Mesh(hexSurface(hf), groundMat[hx.t]); ground.position.y = H + 0.006; tg.add(ground);
    const deco = decorate(hx.t, rnd, hf); deco.position.y = H + 0.006; tg.add(deco);
    island.add(tg); pieceGroup(tg, 'tile');
    if (hx.n) {
      const tk = new THREE.Mesh(tokenGeo, [tokenSide, tokenMat(hx.n), tokenSide]); tk.position.set(p.x, H + 0.031, p.z); tk.castShadow = true; tk.userData.keep = true; tk.userData.hex = i; tk.userData.size = [0.62, 0.05, 0.62]; tk.userData.center = true;
      island.add(tk); tokens[i] = tk; tk.userData.intro = 'token';
    }
  });
  st.harbors.forEach(h => { const hg = harbor(st, h); island.add(hg); pieceGroup(hg, 'port'); });
  shadowy(statics);
  // fusionar lo que no se mueve: muchas menos llamadas de dibujo
  const keep = []; statics.traverse(o => { if (o.userData.keep) keep.push(o); });
  mergeStatic(statics, keep);
  islandIntro = null;
  return true;
}
export const hexWorld = (st, h) => { const p = R.topo(st.layout).hexes[h]; return new THREE.Vector3(p.x, H + 0.006, p.z); };
// las piezas se apoyan un poco hundidas en el borde de la ficha: así no se ven flotando
export const vertWorld = (st, v) => { const p = R.topo(st.layout).verts[v]; return new THREE.Vector3(p.x, H - 0.022, p.z); };
export function edgeWorld(st, e) { const T = R.topo(st.layout), E = T.edges[e], A = T.verts[E.a], B = T.verts[E.b]; return { pos: new THREE.Vector3((A.x + B.x) / 2, H - 0.018, (A.z + B.z) / 2), ang: Math.atan2(B.x - A.x, B.z - A.z) }; }

// ============ piezas de los jugadores ============
const darker = (c, k = 0.62) => '#' + new THREE.Color(c).multiplyScalar(k).getHexString();
const RB = {}; // cajas con bordes redondeados (como piezas de madera)
const rbox = (w, h, d, r = 0.012) => { const k = [w, h, d, r].join(); if (!RB[k]) { RB[k] = new RoundedBoxGeometry(w, h, d, 3, r); RB[k].translate(0, h / 2, 0); } return RB[k]; };
const winMat = M('#ffd889', { emissive: '#ffae42', emissiveIntensity: 1.1 }), doorMat = M('#3a2414');
function house(g, wall, roof, x, z, w, h, d, ghost, rot = 0) {
  const hg = new THREE.Group(); hg.position.set(x, 0, z); hg.rotation.y = rot;
  hg.add(mesh(rbox(w, h, d), wall));
  const r = mesh(GABLE, roof, 0, h - 0.004, 0, w * 1.22, w * 0.75, d * 1.12); hg.add(r);
  if (!ghost) {
    hg.add(mesh(boxGeo, doorMat, 0, 0, d / 2 + 0.001, w * 0.26, h * 0.55, 0.004));
    hg.add(mesh(boxGeo, winMat, -w * 0.3, h * 0.45, d / 2 + 0.001, w * 0.16, h * 0.22, 0.004), mesh(boxGeo, winMat, w * 0.3, h * 0.45, d / 2 + 0.001, w * 0.16, h * 0.22, 0.004));
  }
  g.add(hg); return hg;
}
// Pueblo: una casita sola, chica. Ciudad: casas apretadas, torre almenada y muralla: se nota que es más grande.
export function settlementObj(color, ghost = false) {
  const g = new THREE.Group();
  const wall = ghost ? ghostMat(color) : new THREE.MeshStandardMaterial({ color, roughness: 0.5 }), roof = ghost ? wall : new THREE.MeshStandardMaterial({ color: darker(color), roughness: 0.55 });
  house(g, wall, roof, 0, 0, 0.17, 0.13, 0.15, ghost);
  if (!ghost) g.add(mesh(rbox(0.03, 0.08, 0.03, 0.006), roof, 0.045, 0.15, -0.03));
  g.scale.setScalar(1.45);
  g.userData.size = [0.25 * 1.45, 0.25 * 1.45, 0.22 * 1.45];
  return ghost ? g : shadowy(g);
}
export function cityObj(color) {
  const g = new THREE.Group(), wall = new THREE.MeshStandardMaterial({ color, roughness: 0.5 }), roof = new THREE.MeshStandardMaterial({ color: darker(color), roughness: 0.55 });
  house(g, wall, roof, -0.07, 0.04, 0.17, 0.15, 0.16, false);
  house(g, wall, roof, 0.03, -0.09, 0.15, 0.12, 0.13, false, Math.PI / 2);
  g.add(mesh(rbox(0.13, 0.36, 0.13), wall, 0.08, 0, 0.05));
  for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2 + Math.PI / 4; g.add(mesh(rbox(0.04, 0.045, 0.04, 0.006), wall, 0.08 + Math.cos(a) * 0.05, 0.36, 0.05 + Math.sin(a) * 0.05)); }
  g.add(mesh(boxGeo, winMat, 0.08, 0.22, 0.116, 0.035, 0.06, 0.004));
  g.add(mesh(rbox(0.4, 0.05, 0.035, 0.008), roof, 0, 0, 0.16)); // muralla baja
  g.scale.setScalar(1.45);
  g.userData.size = [0.42 * 1.45, 0.42 * 1.45, 0.4 * 1.45];
  return shadowy(g);
}
const roadGeo = new RoundedBoxGeometry(0.13, 0.06, 0.66, 3, 0.02); roadGeo.translate(0, 0.03, 0);
// pieza "fantasma" que brilla: el color del jugador aclarado, sin sombras, siempre visible
function ghostMat(color) { return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.35).multiplyScalar(1.4), transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false }); }
export function roadObj(color, ghost = false) {
  const m = new THREE.Mesh(roadGeo, ghost ? ghostMat(color) : new THREE.MeshStandardMaterial({ color, roughness: 0.5 }));
  if (!ghost) { m.castShadow = true; m.receiveShadow = true; }
  m.userData.size = [0.13, 0.06, 0.66];
  return m;
}
// bandido: figura oscura torneada
const robberGeo = new THREE.LatheGeometry([[0, 0], [0.13, 0], [0.135, 0.02], [0.1, 0.05], [0.105, 0.17], [0.08, 0.27], [0.05, 0.3], [0.085, 0.335], [0.085, 0.39], [0.05, 0.43], [0, 0.44]].map(([x, y]) => new THREE.Vector2(x, y)), 32);
export const robber = new THREE.Mesh(robberGeo, new THREE.MeshStandardMaterial({ color: '#9b96a8', roughness: 0.35, metalness: 0.25, emissive: '#2a2238', emissiveIntensity: 0.5 }));
{ const halo = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.2, 40), new THREE.MeshBasicMaterial({ color: '#ff6a4a', transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false })); halo.rotation.x = -Math.PI / 2; halo.position.y = 0.006; robber.add(halo); }
robber.userData.size = [0.34, 0.55, 0.34];
robber.castShadow = true; robber.visible = false; pieces.add(robber);
robber.scale.setScalar(1.25);
let robberHop = null;
export function placeRobber(st, animate) {
  const to = hexWorld(st, st.robber);
  robberHex = st.robber;
  if (!islandIntro) tokens.forEach((t, i) => t && (t.visible = i !== st.robber));
  if (!robber.visible || !animate) { robber.position.copy(to); robber.visible = !islandIntro; robberHop = null; return; }
  if (robber.position.distanceTo(to) < 0.01) return;
  robberHop = { from: robber.position.clone(), to, t: 0 };
}

const buildingObjs = {}, roadObjs = {};
/** Todo lo que los dados pueden empujar: pueblos, ciudades, caminos, el bandido y los números. */
export function physicsActors() {
  return [...Object.values(buildingObjs).map(b => b.obj), ...Object.values(roadObjs).map(r => r.obj), ...(robber.visible ? [robber] : []), ...tokens.filter(t => t && t.visible)];
}
export function clearPieces() {
  for (const k in buildingObjs) { pieces.remove(buildingObjs[k].obj); delete buildingObjs[k]; }
  for (const k in roadObjs) { pieces.remove(roadObjs[k].obj); delete roadObjs[k]; }
}
/** Pone en la mesa lo que dice el estado. Lo nuevo lo trae la mano de quien lo construye. */
export function syncPieces(st, animate, onLand) {
  for (const k in buildingObjs) if (!st.buildings[k]) { pieces.remove(buildingObjs[k].obj); delete buildingObjs[k]; }
  for (const k in roadObjs) if (st.roads[k] == null) { pieces.remove(roadObjs[k].obj); delete roadObjs[k]; }
  for (const [v, b] of Object.entries(st.buildings)) {
    const cur = buildingObjs[v];
    if (cur && cur.city === b.city && cur.pl === b.pl) continue;
    if (cur) pieces.remove(cur.obj);
    const color = st.players[b.pl].color, obj = b.city ? cityObj(color) : settlementObj(color);
    obj.position.copy(vertWorld(st, +v)); obj.rotation.y = ((+v * 1.7) % 6.28);
    pieces.add(obj); buildingObjs[v] = { obj, city: b.city, pl: b.pl };
    if (animate) hands.carry(b.pl, obj, toWorld(obj.position.clone()), 'pawn', () => onLand?.(b.city ? 'city' : 'settlement'));
  }
  for (const [e, pl] of Object.entries(st.roads)) {
    if (roadObjs[e]?.pl === pl) continue;
    const { pos, ang } = edgeWorld(st, +e), obj = roadObj(st.players[pl].color);
    obj.position.copy(pos); obj.rotation.y = ang;
    pieces.add(obj); roadObjs[e] = { obj, pl };
    if (animate) hands.carry(pl, obj, toWorld(obj.position.clone()), 'pawn', () => onLand?.('road'));
  }
}

// ============ lugares posibles (anillos que laten) ============
const ringGeo = new THREE.RingGeometry(0.12, 0.16, 32); ringGeo.rotateX(-Math.PI / 2);
const bigRingGeo = new THREE.RingGeometry(0.33, 0.4, 6); bigRingGeo.rotateX(-Math.PI / 2); bigRingGeo.rotateY(Math.PI / 6);
const hitMat = new THREE.MeshBasicMaterial({ visible: false });
let _star = null;
const starTex = () => (_star ||= canvasTex(128, g => { g.font = '100px "Segoe UI Emoji","Apple Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('⭐', 64, 70); }));
export function setOptions(st, kind, list, color, best = []) {
  optGroup.clear();
  for (const id of list) {
    const g = new THREE.Group(), ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false });
    let hit;
    if (kind === 'settlement' || kind === 'city') {
      const p = vertWorld(st, id); g.position.copy(p);
      const ring = new THREE.Mesh(ringGeo, ringMat); ring.position.y = 0.012; g.add(ring); g.userData.ring = ring;
      if (kind === 'settlement') { const gh = settlementObj(color, true); g.add(gh); g.userData.ghost = gh; }
      // sugerencia del modo principiante: aro dorado más grande y una estrella encima
      if (best.includes(id)) { ring.material.color.set('#ffd24a'); ring.scale.setScalar(1.7); const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex(), depthTest: false, transparent: true })); star.scale.setScalar(0.28); star.position.y = 0.62; star.renderOrder = 9; g.add(star); }
      else ring.scale.setScalar(1.6);
      hit = mesh(new THREE.SphereGeometry(0.2, 8, 6), hitMat, 0, 0.1, 0);
    } else if (kind === 'road') {
      const { pos, ang } = edgeWorld(st, id); g.position.copy(pos); g.rotation.y = ang;
      const gh = roadObj(color, true); g.add(gh); g.userData.ghost = gh;
      hit = mesh(new THREE.BoxGeometry(0.2, 0.14, 0.5), hitMat, 0, 0.05, 0);
    } else if (kind === 'robber') {
      const p = hexWorld(st, id); g.position.copy(p);
      const ring = new THREE.Mesh(bigRingGeo, ringMat); ring.position.y = 0.05; g.add(ring); g.userData.ring = ring;
      hit = mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.1, 6), hitMat, 0, 0.05, 0);
    }
    hit.userData = { kind, id }; g.add(hit); g.userData.hit = hit;
    optGroup.add(g);
  }
}
export function pickOption(ray) {
  const hits = ray.intersectObjects(optGroup.children.map(g => g.userData.hit), false);
  return hits.length ? hits[0].object.userData : null;
}

// ============ dados ============
function dieFace(v) {
  return canvasTex(128, (g, S) => {
    g.fillStyle = '#f4ecd8'; g.fillRect(0, 0, S, S);
    g.strokeStyle = '#d6c6a4'; g.lineWidth = 6; g.strokeRect(3, 3, S - 6, S - 6);
    const P = { 1: [[2, 2]], 2: [[1, 1], [3, 3]], 3: [[1, 1], [2, 2], [3, 3]], 4: [[1, 1], [3, 1], [1, 3], [3, 3]], 5: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]], 6: [[1, 1], [3, 1], [1, 2], [3, 2], [1, 3], [3, 3]] }[v];
    g.fillStyle = v === 1 ? '#b3261e' : '#2a1d12';
    for (const [x, y] of P) { g.beginPath(); g.arc((x * S) / 4, (y * S) / 4, v === 1 ? 15 : 11, 0, 7); g.fill(); }
  });
}
// caras de la caja: +x, -x, +y, -y, +z, -z (opuestas suman 7)
const FACE_VAL = [3, 4, 1, 6, 2, 5];
const dieMats = FACE_VAL.map(v => new THREE.MeshStandardMaterial({ map: dieFace(v), roughness: 0.4 }));
const dieGeo = new THREE.BoxGeometry(1, 1, 1);
export const dice = [0, 1].map(() => { const d = new THREE.Mesh(dieGeo, dieMats); d.castShadow = true; d.visible = false; scene.add(d); d.scale.setScalar(0.9); return d; });
const UP_Q = {
  1: new THREE.Quaternion(), 6: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI),
  3: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2), 4: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2),
  2: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), 5: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2),
};
let diceAnim = null;
// altura de lo que hay debajo de un punto de la mesa: tierra, agua o la mesa misma
let groundLayout = null;
export const islandTopo = () => (groundLayout ? R.topo(groundLayout) : null);
export function groundAt(x, z) {
  if (!groundLayout) return 0;
  const s = board.scale.x, bx = (x - board.position.x) / s, bz = (z - board.position.z) / s, T = R.topo(groundLayout);
  if (T.hexes.some(h => Math.hypot(h.x - bx, h.z - bz) < 0.9)) return H * s;
  if (T.sea.some(h => Math.hypot(h.x - bx, h.z - bz) < 1.0)) return SEA_Y * s;
  return 0;
}
/** Tira los dados desde el lugar del jugador: ruedan por la mesa y caen mostrando el resultado. */
// Caen en la mesa, al costado derecho de la isla según quien mira (así siempre se ven).
export function throwDice(values, seat, n, onDone, viewSeat = 0) {
  const from = seats.viewOffset(seat, n, 1, 0).normalize();
  const d = seats.viewOffset(viewSeat, n, 1, 0).normalize(), right = new THREE.Vector3(d.z, 0, -d.x);
  // punto de la mesa que se ve arriba a la derecha de la pantalla (cada uno ve los dados desde su lugar)
  const rc = new THREE.Raycaster(); camera.updateMatrixWorld(); rc.setFromCamera(new THREE.Vector2(0.58, 0.42), camera);
  const land = new THREE.Vector3();
  if (!rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), land) || land.length() > 40) {
    const hw = Math.abs(right.x) * islandHalf.x + Math.abs(right.z) * islandHalf.z;
    land.copy(right).multiplyScalar(Math.min(hw + 2, TABLE_R.x - 2)).addScaledVector(d, -3);
  }
  // que no se caigan de la mesa (óvalo)
  const ov = Math.hypot(land.x / (TABLE_R.x - 1.5), land.z / (TABLE_R.z - 1.5)); if (ov > 1) { land.x /= ov; land.z /= ov; }
  const start = from.clone().multiplyScalar(TABLE_R.x).setY(6);
  diceAnim = { t: 0, dur: 1.5, onDone, list: values.map((v, i) => {
    const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28);
    const end = land.clone().addScaledVector(d, (i - 0.5) * 1.8 + (Math.random() - 0.5) * 0.3).addScaledVector(right, (Math.random() - 0.5) * 0.5);
    // si caen sobre la isla, quedan apoyados arriba del tablero
    end.y = 0.45 + groundAt(end.x, end.z);
    return { d: dice[i], start: start.clone().addScaledVector(right, (i - 0.5) * 1.2), end, q: yaw.multiply(UP_Q[v]), axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), spin: 14 + Math.random() * 8 };
  }) };
  for (const it of diceAnim.list) { it.d.visible = true; it.d.position.copy(it.start); }
}
export function showDiceAt(values, seat, n, viewSeat) { // sin animación (al entrar a una partida)
  if (!values) { dice.forEach(d => (d.visible = false)); return; }
  throwDice(values, seat, n, null, viewSeat); diceAnim.t = diceAnim.dur;
}
function animDice(dt) {
  if (!diceAnim) return;
  diceAnim.t += dt;
  const u = Math.min(1, diceAnim.t / diceAnim.dur);
  for (const it of diceAnim.list) {
    const k = 1 - Math.pow(1 - u, 2.2);
    it.d.position.lerpVectors(it.start, it.end, k);
    // rebotes que se van apagando
    it.d.position.y = it.end.y + Math.abs(Math.sin(u * Math.PI * 3.2)) * 4 * Math.pow(1 - u, 2) + (1 - k) * 2;
    const rest = Math.pow(1 - u, 2) * it.spin;
    it.d.quaternion.copy(it.q).premultiply(new THREE.Quaternion().setFromAxisAngle(it.axis, rest));
  }
  if (u >= 1) { const cb = diceAnim.onDone; diceAnim = null; cb?.(); }
}

// ============ animación del mundo ============
const _q = new THREE.Vector3();
export function animWorld(dt, time, hoverId) {
  for (const w of windmills) w.rotation.z -= dt * 1.2;
  for (const b of boats) { b.position.y = b.userData.base.y + Math.sin(time * 1.6 + b.userData.ph) * 0.008; b.rotation.z = Math.sin(time * 1.2 + b.userData.ph) * 0.06; }
  island.traverse(o => { const s = o.userData.sheep; if (s) s.head.position.y = 0.075 - Math.max(0, Math.sin(time * 0.7 + s.ph)) * 0.04; });
  WATER_NORMALS.offset.set(time * 0.018, time * 0.011); WATER_NORMALS2.offset.set(-time * 0.013, time * 0.016);
  // los números miran hacia la cámara para que se lean desde cualquier silla
  const yaw = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
  for (const t of tokens) if (t && !t.userData.phys) t.rotation.y = yaw + Math.PI / 2; // la tapa del cilindro tiene la textura girada 90°
  for (const g of optGroup.children) {
    const on = g.userData.hit.userData.id === hoverId;
    if (g.userData.ring) g.userData.ring.material.opacity = on ? 1 : 0.55 + Math.sin(time * 4) * 0.25;
    if (g.userData.ghost) g.userData.ghost.traverse(m => { if (m.material) m.material.opacity = on ? 1 : 0.5 + Math.sin(time * 4) * 0.22; });
    g.position.y = H + (on ? 0.02 : 0);
  }
  if (robberHop) {
    robberHop.t += dt / 0.7;
    const k = Math.min(1, robberHop.t), e = k * k * (3 - 2 * k);
    robber.position.lerpVectors(robberHop.from, robberHop.to, e); robber.position.y += Math.sin(k * Math.PI) * 0.6;
    if (k >= 1) robberHop = null;
  }
  animDice(dt);
  animIntro(dt);
  _q.copy(controls.target);
  sun.target.position.copy(_q); sun.position.copy(_q).add(new THREE.Vector3(6, 22, 4));
}
// resaltar las fichas del número que salió
export function flashTokens(st, n) {
  const list = tokens.filter((t, i) => t && st.hexes[i].n === n);
  const t0 = performance.now();
  const step = now => {
    const u = (now - t0) / 1600;
    for (const t of list) { t.scale.setScalar(1 + Math.sin(Math.min(1, u) * Math.PI) * 0.35); t.position.y = H + 0.018 + Math.sin(Math.min(1, u) * Math.PI) * 0.12; }
    if (u < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ============ post-proceso y tamaño ============
export const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 1.0);
composer.addPass(bloom); composer.addPass(new OutputPass());
const DPR_MAX = Math.min(devicePixelRatio, 2);
let dpr = Math.min(DPR_MAX, 1.5);
const Q = createQuality({ min: 1, max: DPR_MAX, start: dpr, onChange: v => { dpr = v; resize(); } });
export function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(dpr); composer.setPixelRatio(dpr);
  renderer.setSize(w, h, false); composer.setSize(w, h);
  bloom.resolution.set(w * dpr / 2, h * dpr / 2);
  camera.aspect = w / h;
  // en el celular los paneles tapan arriba y abajo: la isla se encuadra en el hueco que queda libre
  if (insets.top || insets.bottom || insets.left || insets.right) camera.setViewOffset(w, h, (insets.right - insets.left) / 2, (insets.bottom - insets.top) / 2, w, h); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}
const insets = { top: 0, bottom: 0, left: 0, right: 0 };
/** Cuánto tapan los paneles (en píxeles) en cada borde; la cámara centra la isla en lo que queda libre. */
export function setInsets(top, bottom, left = 0, right = 0) { if ([top - insets.top, bottom - insets.bottom, left - insets.left, right - insets.right].every(d => Math.abs(d) < 2)) return; Object.assign(insets, { top, bottom, left, right }); resize(); }
/** Calidad adaptable (core/quality.js): frameStart() al empezar el cuadro y adaptQuality(dt) después de dibujar. */
export const frameStart = () => Q.begin();
export const adaptQuality = dt => Q.end(dt);
addEventListener('resize', resize); resize();
