// games/nebula/world.js — la parte 3D de Nébula: la cubierta espacial (core/env/space.js) y el mapa como holograma sobre la mesa.
// Cada sector es un hexágono de vidrio con borde de luz (del color de quien lo controla), sus planetas en miniatura, los agujeros de
// gusano en los lados, los cubos de población, los defensores (Antiguos, Guardianes, el Núcleo) y los descubrimientos boca abajo.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildDeck, Crew, TABLE_RADIUS } from '../../core/env/space.js';
import * as D from './data.js';

export { THREE };
export const canvas = document.querySelector('#c');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 3000);
camera.position.set(0, 34, 34);
export const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.12; controls.maxPolarAngle = 1.32; controls.minDistance = 8; controls.maxDistance = 140;
controls.screenSpacePanning = false;
controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
export const env = buildDeck(scene);
export const crew = new Crew(scene);

// ───────── el holograma ─────────
const S3 = Math.sqrt(3);
export const board = new THREE.Group(); board.position.y = 0.6; scene.add(board);
const SCALE = 3.15; board.scale.setScalar(SCALE);
export const hexPos = (q, r) => new THREE.Vector3(S3 * (q + r / 2), 0, 1.5 * r);
const toWorld = v => v.clone().multiplyScalar(SCALE).add(board.position);
const COL = { metal: '#b98a5e', ciencia: '#5fd3ff', creditos: '#ffd166', gris: '#d6d9e6' };
const NEUTRAL = new THREE.Color('#3fb7ff');
const glow = (c, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false });

// geometrías y materiales compartidos
const hexShape = r => { const s = new THREE.Shape(); for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 30); const x = Math.cos(a) * r, z = Math.sin(a) * r; i ? s.lineTo(x, z) : s.moveTo(x, z); } s.closePath(); return s; };
const HEX = new THREE.ExtrudeGeometry(hexShape(0.95), { depth: 0.06, bevelEnabled: false }); HEX.rotateX(Math.PI / 2); HEX.translate(0, 0.03, 0);
const HEX_EDGE = (() => { const pts = []; for (let i = 0; i <= 6; i++) { const a = Math.PI / 180 * (60 * i - 30); pts.push(new THREE.Vector3(Math.cos(a) * 0.95, 0.07, Math.sin(a) * 0.95)); } return new THREE.BufferGeometry().setFromPoints(pts); })();
const PICK = new THREE.CircleGeometry(0.95, 6); PICK.rotateX(-Math.PI / 2); PICK.rotateY(Math.PI / 6);
const glassMat = ring => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: ['#0c2236', '#0b1d31', '#0a182b', '#081326'][ring] || '#081326', transparent: true, opacity: 0.72, metalness: 0.3, roughness: 0.2, emissive: '#06263a', emissiveIntensity: 0.5, depthWrite: false });
const PLANET = new THREE.SphereGeometry(0.15, 28, 18);
const planetMats = {}; const planetMat = r => (planetMats[r] ||= planetMaterial(r));
function planetMaterial(r) {
  // textura de superficie hecha en un canvas: rocoso (metal), hielo y océano (ciencia), gaseoso dorado (créditos), cristal (gris)
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
  let seed = r.length * 99; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const base = new THREE.Color(COL[r]);
  g.fillStyle = '#' + base.getHexString(); g.fillRect(0, 0, 256, 128);
  if (r === 'creditos') for (let y = 0; y < 128; y += 4) { g.fillStyle = `rgba(${150 + rnd() * 80 | 0},${100 + rnd() * 60 | 0},40,${0.25 + rnd() * 0.3})`; g.fillRect(0, y + Math.sin(y) * 2, 256, 3 + rnd() * 4); }
  else for (let i = 0; i < 160; i++) { g.fillStyle = r === 'ciencia' ? `rgba(255,255,255,${rnd() * 0.35})` : `rgba(40,25,15,${rnd() * 0.35})`; g.beginPath(); g.arc(rnd() * 256, rnd() * 128, 2 + rnd() * 14, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, roughness: r === 'gris' ? 0.15 : 0.75, metalness: r === 'gris' ? 0.6 : 0.05, emissive: base, emissiveIntensity: r === 'gris' ? 0.35 : 0.12 });
}
const ADV_RING = new THREE.TorusGeometry(0.22, 0.015, 6, 32);
const WORM = new THREE.TorusGeometry(0.11, 0.025, 8, 24);
const CUBE = new THREE.BoxGeometry(0.09, 0.09, 0.09);
const ANCIENT = new THREE.OctahedronGeometry(0.2, 0);
const GUARD = new THREE.IcosahedronGeometry(0.28, 0);
const DISC = new THREE.OctahedronGeometry(0.1, 0);
const FLAG = new THREE.CylinderGeometry(0.16, 0.16, 0.05, 20);
const STATION = (() => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 16), new THREE.MeshStandardMaterial({ color: '#b9c2d0', metalness: 0.8, roughness: 0.3 }))); const t = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 8, 48), glow('#ff4d6d', 1.3)); t.rotation.x = Math.PI / 2; g.add(t); return g; })();

let cells = new Map(); // clave → { group, key, edge, cubes }
const mapGroup = new THREE.Group(); board.add(mapGroup);
const marks = new THREE.Group(); board.add(marks);
export const pickables = [];
let spin = [];

function planetSlots(n) { const out = []; for (let i = 0; i < n; i++) { const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.4; const rr = n === 1 ? 0 : 0.42; out.push(new THREE.Vector3(Math.cos(a) * rr, 0.25, Math.sin(a) * rr)); } return out; }
function sectorMesh(cell, colors, key) {
  const S = D.SECTOR[cell.t], g = new THREE.Group();
  const glass = new THREE.Mesh(HEX, glassMat(S.ring)); g.add(glass);
  const edgeCol = cell.owner != null ? new THREE.Color(colors[cell.owner]) : NEUTRAL;
  const edge = new THREE.Line(HEX_EDGE, new THREE.LineBasicMaterial({ color: edgeCol.clone().multiplyScalar(cell.owner != null ? 2.2 : 0.9), toneMapped: false })); g.add(edge);
  // agujeros de gusano en los lados abiertos (según cómo está girado)
  for (let d = 0; d < 6; d++) if (S.wh[(d - cell.rot + 6) % 6]) {
    const v = hexPos(...D.DIRS[d]).multiplyScalar(0.5 * 0.88), w = new THREE.Mesh(WORM, glow('#7af0ff', 0.95));
    w.position.set(v.x, 0.14, v.z); w.rotation.y = Math.atan2(v.x, v.z); g.add(w); spin.push(w);
  }
  // planetas y lugares de población
  const slots = planetSlots(S.sq.length), cubes = [];
  S.sq.forEach((s, j) => {
    const p = new THREE.Mesh(PLANET, planetMat(s.r)); p.position.copy(slots[j]); p.castShadow = true; p.userData = { key, sq: j, kind: 'planet' }; g.add(p); pickables.push(p); spin.push(p);
    if (s.adv) { const ring = new THREE.Mesh(ADV_RING, glow('#c9a7ff', 1.4)); ring.position.copy(slots[j]); ring.rotation.x = Math.PI / 2 - 0.4; g.add(ring); }
    const who = cell.pop[j];
    if (who) { const c = new THREE.Mesh(CUBE, new THREE.MeshStandardMaterial({ color: colors[who.pl], emissive: colors[who.pl], emissiveIntensity: 0.8 })); c.position.copy(slots[j]).add(new THREE.Vector3(0, 0.22, 0)); g.add(c); cubes.push(c); }
  });
  // defensores, artefacto, descubrimiento, puntos
  if (cell.def === 'ancient') { const a = new THREE.Mesh(ANCIENT, glow('#ff5a5a', 1.3)); a.position.set(-0.45, 0.4, 0.25); g.add(a); spin.push(a); }
  if (cell.def === 'guardian') { const a = new THREE.Mesh(GUARD, new THREE.MeshStandardMaterial({ color: '#ff7b54', emissive: '#ff3d1f', emissiveIntensity: 0.9, metalness: 0.5, roughness: 0.3 })); a.position.set(0, 0.6, 0); g.add(a); spin.push(a); }
  if (cell.def === 'core') { const st = STATION.clone(); st.position.y = 0.55; g.add(st); spin.push(st); }
  if (cell.disc != null) { const d = new THREE.Mesh(DISC, glow('#ffd34d', 1.5)); d.position.set(0.5, 0.35, -0.3); g.add(d); spin.push(d); }
  if (S.art) { const a = new THREE.Mesh(new THREE.TetrahedronGeometry(0.09), glow('#ff8bd1', 1.6)); a.position.set(-0.55, 0.3, -0.3); g.add(a); spin.push(a); }
  if (cell.owner != null) { const f = new THREE.Mesh(FLAG, new THREE.MeshStandardMaterial({ color: colors[cell.owner], emissive: colors[cell.owner], emissiveIntensity: 0.7, metalness: 0.4 })); f.position.set(0.55, 0.1, 0.45); g.add(f); }
  g.add(vpSprite(S.vp));
  const pick = new THREE.Mesh(PICK, new THREE.MeshBasicMaterial({ visible: false })); pick.position.y = 0.1; pick.userData = { key, kind: 'cell' }; g.add(pick); pickables.push(pick);
  return g;
}
const vpCache = {};
function vpSprite(n) {
  if (!vpCache[n]) { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d'); g.font = '700 40px "Exo 2", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = '#7af0ff'; g.shadowBlur = 10; g.fillStyle = '#e8fbff'; g.fillText('★' + n, 64, 34); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; vpCache[n] = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }); }
  const s = new THREE.Sprite(vpCache[n]); s.scale.set(0.42, 0.21, 1); s.position.set(-0.05, 0.12, 0.72); return s;
}

/** Dibuja el mapa del estado. Rehace solo los sectores que cambiaron. `appear`: claves recién puestas (se arman con una animación). */
export function renderMap(st, colors) {
  const seen = new Set();
  pickables.length = 0; spin = spin.filter(o => o.parent);
  for (const [k, c] of Object.entries(st.map)) {
    seen.add(k);
    const sig = JSON.stringify(c);
    const old = cells.get(k);
    if (old && old.sig === sig) { old.group.traverse(o => { if (o.userData?.kind) pickables.push(o); }); continue; }
    if (old) mapGroup.remove(old.group);
    const g = sectorMesh(c, colors, k), [q, r] = D.unkey(k); g.position.copy(hexPos(q, r));
    if (!old) { g.userData.born = 0; g.scale.setScalar(0.01); }
    mapGroup.add(g); cells.set(k, { group: g, sig });
  }
  for (const [k, v] of cells) if (!seen.has(k)) { mapGroup.remove(v.group); cells.delete(k); }
  spin = []; mapGroup.traverse(o => { if (o.geometry === WORM || o.geometry === PLANET || o.geometry === ANCIENT || o.geometry === GUARD || o.geometry === DISC || o.userData?.station) spin.push(o); });
}
export function resetMap() { for (const v of cells.values()) mapGroup.remove(v.group); cells = new Map(); }

// marcas: lugares para explorar, sectores para tomar, el sector que se está por poner
const MARK = new THREE.RingGeometry(0.78, 0.92, 6, 1); MARK.rotateX(-Math.PI / 2); MARK.rotateY(Math.PI / 6);
let ghost = null;
export function setMarks(list, color = '#7af0ff') {
  marks.clear();
  for (const m of list) {
    const mesh = new THREE.Mesh(MARK, new THREE.MeshBasicMaterial({ color: new THREE.Color(m.color || color).multiplyScalar(1.8), transparent: true, opacity: 0.8, toneMapped: false, depthWrite: false }));
    mesh.position.copy(hexPos(m.q, m.r)).setY(0.12); mesh.userData = { key: D.key(m.q, m.r), kind: m.kind || 'mark' }; marks.add(mesh); pickables.push(mesh);
    if (m.kind === 'explore') { const pick = new THREE.Mesh(PICK, new THREE.MeshBasicMaterial({ visible: false })); pick.position.copy(mesh.position); pick.userData = mesh.userData; marks.add(pick); pickables.push(pick); }
  }
}
/** El sector recién descubierto, flotando sobre su lugar con el giro que se está probando. */
export function setGhost(t, q, r, rot, colors) {
  if (ghost) { board.remove(ghost); ghost = null; }
  if (t == null) return;
  ghost = sectorMesh({ t, rot, owner: null, pop: D.SECTOR[t].sq.map(() => null), disc: null, def: D.SECTOR[t].def }, colors, 'ghost');
  ghost.position.copy(hexPos(q, r)).setY(0.9); ghost.userData.ghost = true; board.add(ghost);
}

// ───────── elegir con el mouse ─────────
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
export function pick(x, y) {
  const r = canvas.getBoundingClientRect(); ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(pickables, false);
  return hits.length ? hits[0].object.userData : null;
}
/** Centra la cámara en el mapa (y en el lado de quien mira). */
export function frame(seatAngle = 0) {
  const d = 40; camera.position.set(Math.sin(seatAngle) * d * 0.62, d * 0.9, Math.cos(seatAngle) * d * 0.62); controls.target.set(0, 0, 0); controls.update();
}

// ───────── render ─────────
export const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.5, 0.88); composer.addPass(bloom);
composer.addPass(new OutputPass());
let dpr = Math.min(devicePixelRatio, 2); const DPR_MAX = dpr, perf = { t: 0, n: 0 };
export function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(dpr); composer.setPixelRatio(dpr); renderer.setSize(w, h, false); composer.setSize(w, h);
  bloom.resolution.set(w * dpr / 2, h * dpr / 2); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
export function animate(dt, t, cur) {
  env.update(dt, t); crew.update(dt, t, cur);
  for (const o of spin) { if (o.geometry === WORM) o.rotation.x = t * 1.5; else o.rotation.y = t * 0.6; }
  mapGroup.children.forEach(g => { if (g.userData.born != null) { g.userData.born = Math.min(1, g.userData.born + dt * 1.6); const k = g.userData.born, e = 1 - Math.pow(1 - k, 3); g.scale.setScalar(Math.max(0.01, e)); g.position.y = (1 - e) * 1.5; if (k >= 1) delete g.userData.born; } });
  if (ghost) ghost.position.y = 0.9 + Math.sin(t * 2.4) * 0.08;
  marks.children.forEach((m, i) => { if (m.material?.opacity != null) m.material.opacity = 0.55 + Math.sin(t * 4 + i) * 0.3; });
  // calidad adaptable (igual que La Isla)
  perf.t += dt; perf.n++;
  if (perf.t >= 2) { const ms = (perf.t / perf.n) * 1000; perf.t = 0; perf.n = 0; const next = ms > 24 ? Math.max(1, dpr - 0.25) : ms < 13 ? Math.min(DPR_MAX, dpr + 0.25) : dpr; if (next !== dpr) { dpr = next; resize(); } }
  controls.update(); composer.render(dt);
}
export { toWorld, TABLE_RADIUS };
