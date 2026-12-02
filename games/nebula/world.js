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
import { makeShip, makeNpc } from './ships3d.js';

export { THREE };
export const canvas = document.querySelector('#c');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95; renderer.outputColorSpace = THREE.SRGBColorSpace;
export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 3000);
camera.position.set(0, 34, 34);
export const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.12; controls.maxPolarAngle = 1.32; controls.minDistance = 8; controls.maxDistance = 140;
controls.screenSpacePanning = false;
controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
export const env = buildDeck(scene);
// tripulación según la especie (modelos animados de Quaternius, CC0)
const CREW = { humanos: 'astronaut', aureo: 'astronaut-0d54w8yfra', hydria: 'astronaut-ogesh89nmx', flora: 'enemy_small', draco: 'enemy_flying', forja: 'mech', onix: 'enemy_large', nomadas: 'astronaut-ogesh89nmx', mercaderes: 'astronaut-0d54w8yfra', exiliados: 'mech', misticos: 'enemy_small' };
export const crew = new Crew(scene, { modelFor: (p, i) => `./assets/nebula/models/${CREW[p.species] || ['astronaut', 'astronaut-0d54w8yfra', 'astronaut-ogesh89nmx'][i % 3]}.glb`, height: 28 });

// ───────── el holograma ─────────
const S3 = Math.sqrt(3);
export const board = new THREE.Group(); board.position.y = 0.6; scene.add(board);
const SCALE = 3.15; board.scale.setScalar(SCALE);
export const hexPos = (q, r) => new THREE.Vector3(S3 * (q + r / 2), 0, 1.5 * r);
const toWorld = v => v.clone().multiplyScalar(SCALE).add(board.position);
const COL = { metal: '#b98a5e', ciencia: '#5fd3ff', creditos: '#ffd166', gris: '#d6d9e6' };
const NEUTRAL = new THREE.Color('#5d7a92'); // gris azulado: no se confunde con ningún color de jugador
const glow = (c, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false });

// geometrías y materiales compartidos
const hexShape = r => { const s = new THREE.Shape(); for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 30); const x = Math.cos(a) * r, z = Math.sin(a) * r; i ? s.lineTo(x, z) : s.moveTo(x, z); } s.closePath(); return s; };
const HEX = new THREE.ExtrudeGeometry(hexShape(0.95), { depth: 0.06, bevelEnabled: false }); HEX.rotateX(Math.PI / 2); HEX.translate(0, 0.03, 0);
const HEX_EDGE = (() => { const pts = []; for (let i = 0; i <= 6; i++) { const a = Math.PI / 180 * (60 * i - 30); pts.push(new THREE.Vector3(Math.cos(a) * 0.95, 0.07, Math.sin(a) * 0.95)); } return new THREE.BufferGeometry().setFromPoints(pts); })();
const PICK = new THREE.CircleGeometry(0.95, 6); PICK.rotateX(-Math.PI / 2); PICK.rotateY(Math.PI / 6);
const glassMat = ring => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: ['#123049', '#102a42', '#0e253b', '#0b1f33'][ring] || '#0b1f33', transparent: true, opacity: 0.8, metalness: 0.3, roughness: 0.25, emissive: '#0b2c44', emissiveIntensity: 0.85, depthWrite: false });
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
  return new THREE.MeshStandardMaterial({ map: t, roughness: r === 'gris' ? 0.2 : 0.8, metalness: r === 'gris' ? 0.5 : 0.05, emissive: base, emissiveIntensity: r === 'gris' ? 0.1 : 0.04 });
}
const ADV_RING = new THREE.TorusGeometry(0.22, 0.015, 6, 32);
const WORM = new THREE.TorusGeometry(0.075, 0.013, 10, 28);
const WORM_MAT = new THREE.MeshStandardMaterial({ color: '#8fa3b5', metalness: 0.9, roughness: 0.25, emissive: '#2a7f9a', emissiveIntensity: 0.35 });
const CUBE = new THREE.BoxGeometry(0.065, 0.065, 0.065);
const ANCIENT = new THREE.OctahedronGeometry(0.2, 0);
const GUARD = new THREE.IcosahedronGeometry(0.28, 0);
const DISC = new THREE.OctahedronGeometry(0.1, 0);
const FLAG = new THREE.CylinderGeometry(0.07, 0.07, 0.025, 20);
// borde grueso de los sectores con dueño (las líneas de WebGL miden 1 píxel) y la base de color debajo de cada grupo de naves
const OWN_RING = (() => { const outer = hexShape(0.95), inner = hexShape(0.86); outer.holes.push(inner); const g = new THREE.ShapeGeometry(outer); g.rotateX(Math.PI / 2); g.translate(0, 0.075, 0); return g; })();
const SHIP_BASE = new THREE.RingGeometry(0.15, 0.24, 32); SHIP_BASE.rotateX(-Math.PI / 2);
const ownMats = {}, ownMat = c => (ownMats[c] ||= new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(0.9), side: THREE.DoubleSide, transparent: true, opacity: 0.85 }));
const STATION = (() => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 16), new THREE.MeshStandardMaterial({ color: '#b9c2d0', metalness: 0.8, roughness: 0.3 }))); const t = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 8, 48), new THREE.MeshStandardMaterial({ color: '#c9d1dc', metalness: 0.9, roughness: 0.3, emissive: '#7a1f2f', emissiveIntensity: 0.5 })); t.rotation.x = Math.PI / 2; g.add(t); return g; })();

let cells = new Map(); // clave → { group, key, edge, cubes }
const mapGroup = new THREE.Group(); board.add(mapGroup);
const marks = new THREE.Group(); board.add(marks);
export const pickables = [];
let spin = [], floaters = [], mixers = [];

function planetSlots(n) { const out = []; for (let i = 0; i < n; i++) { const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.4; const rr = n === 1 ? 0 : 0.42; out.push(new THREE.Vector3(Math.cos(a) * rr, 0.25, Math.sin(a) * rr)); } return out; }
export function sectorMesh(cell, colors, key = "muestra") {
  const S = D.SECTOR[cell.t], g = new THREE.Group();
  const glass = new THREE.Mesh(HEX, glassMat(S.ring)); g.add(glass);
  if (cell.owner != null) { g.add(new THREE.Mesh(OWN_RING, ownMat(colors[cell.owner]))); glass.material = glass.material.clone(); glass.material.emissive = new THREE.Color(colors[cell.owner]); glass.material.emissiveIntensity = 0.12; }
  const edgeCol = cell.owner != null ? new THREE.Color(colors[cell.owner]) : NEUTRAL;
  const edge = new THREE.Line(HEX_EDGE, new THREE.LineBasicMaterial({ color: edgeCol.clone().multiplyScalar(cell.owner != null ? 1.0 : 0.55), transparent: true, opacity: cell.owner != null ? 1 : 0.8 })); g.add(edge);
  // agujeros de gusano en los lados abiertos (según cómo está girado)
  for (let d = 0; d < 6; d++) if (S.wh[(d - cell.rot + 6) % 6]) {
    const v = hexPos(...D.DIRS[d]).multiplyScalar(0.5 * 0.88), w = new THREE.Mesh(WORM, WORM_MAT);
    w.position.set(v.x, 0.14, v.z); w.rotation.y = Math.atan2(v.x, v.z); g.add(w); spin.push(w);
  }
  // distorsión temporal: un anillo violeta que gira lento; remanente de supernova: una enana blanca con un halo de escombros
  if (warpSet.has(cell.t)) { const w = new THREE.Mesh(WARP_RING, WARP_MAT); w.rotation.x = Math.PI / 2; w.position.y = 0.06; w.userData.warp = true; g.add(w); }
  if (S.nova) { const star = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 14), new THREE.MeshBasicMaterial({ color: '#fff4e0' })); star.position.set(-0.35, 0.45, 0.2); g.add(star); const halo = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 6, 40), new THREE.MeshStandardMaterial({ color: '#7a4a3a', roughness: 0.9, emissive: '#5a1f10', emissiveIntensity: 0.4 })); halo.position.copy(star.position); halo.rotation.x = Math.PI / 2 - 0.5; g.add(halo); }
  // planetas y lugares de población
  const slots = planetSlots(S.sq.length), cubes = [];
  S.sq.forEach((s, j) => {
    const p = new THREE.Mesh(PLANET, planetMat(s.r)); p.position.copy(slots[j]); p.castShadow = true; p.userData = { key, sq: j, kind: 'planet' }; g.add(p); pickables.push(p); spin.push(p);
    if (s.adv) { const ring = new THREE.Mesh(ADV_RING, new THREE.MeshStandardMaterial({ color: '#b9a3e8', metalness: 0.7, roughness: 0.3, emissive: '#6b4fb3', emissiveIntensity: 0.3 })); ring.position.copy(slots[j]); ring.rotation.x = Math.PI / 2 - 0.4; g.add(ring); }
    const who = cell.pop[j];
    if (who) { const c = new THREE.Mesh(CUBE, new THREE.MeshStandardMaterial({ color: colors[who.pl], emissive: colors[who.pl], emissiveIntensity: 0.3, metalness: 0.3, roughness: 0.4 })); c.position.copy(slots[j]).add(new THREE.Vector3(0, 0.22, 0)); g.add(c); cubes.push(c); }
  });
  // defensores, artefacto, descubrimiento, puntos
  // neutrales (Antiguos, Guardián, defensa del Núcleo) y naves de los jugadores, flotando sobre el sector
  (cell.npc || []).forEach((n, j) => { const m = makeNpc(n.type); m.scale.setScalar(n.type === 'core' ? 1 : n.type === 'anomaly' ? 1.6 : 1.4); const a = (j / Math.max(1, cell.npc.length)) * Math.PI * 2 + 0.6; const rr = n.type === 'core' ? 0 : 0.32; m.position.set(Math.cos(a) * rr - (n.type === 'ancient' ? 0.1 : 0), 0.62, Math.sin(a) * rr); m.userData.unit = { side: 'N', type: n.type, j }; m.userData.float = Math.random() * 6; g.add(m); });
  placeShips(g, cell, colors);
  if (cell.orb) { const o = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.015, 8, 64), new THREE.MeshStandardMaterial({ color: '#9aa7b6', metalness: 0.9, roughness: 0.3, emissive: colors[cell.orb.pl], emissiveIntensity: 0.15 })); o.rotation.x = Math.PI / 2 - 0.2; o.position.y = 0.3; g.add(o); }
  if (cell.mono != null) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), new THREE.MeshStandardMaterial({ color: '#15181d', metalness: 0.4, roughness: 0.2, emissive: colors[cell.mono], emissiveIntensity: 0.08 })); m.position.set(-0.55, 0.28, -0.35); g.add(m); }
  if (cell.disc != null) { const d = new THREE.Mesh(DISC, new THREE.MeshStandardMaterial({ color: '#e8c25a', metalness: 0.9, roughness: 0.25, emissive: '#7a5a10', emissiveIntensity: 0.4 })); d.position.set(0.5, 0.35, -0.3); g.add(d); spin.push(d); }
  if (S.art) { const a = new THREE.Mesh(new THREE.TetrahedronGeometry(0.09), new THREE.MeshStandardMaterial({ color: '#e7a6d0', metalness: 0.6, roughness: 0.2, emissive: '#8a2f66', emissiveIntensity: 0.4 })); a.position.set(-0.55, 0.3, -0.3); g.add(a); spin.push(a); }
  if (cell.owner != null) { const f = new THREE.Mesh(FLAG, new THREE.MeshStandardMaterial({ color: colors[cell.owner], emissive: colors[cell.owner], emissiveIntensity: 0.25, metalness: 0.6, roughness: 0.3 })); f.position.set(0.6, 0.08, 0.42); g.add(f); }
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
/** Las naves de los jugadores en una celda: por dueño y tipo, en un anillo; con muchas iguales se muestran hasta 4 y un "×n". */
function placeShips(g, cell, colors) {
  const groups = []; for (const s of cell.ships || []) { let gr = groups.find(x => x.pl === s.pl && x.type === s.type); if (!gr) groups.push(gr = { pl: s.pl, type: s.type, list: [] }); gr.list.push(s); }
  groups.forEach((gr, gi) => {
    const a = (gi / Math.max(1, groups.length)) * Math.PI * 2 - 0.4, cx = Math.cos(a) * 0.42, cz = Math.sin(a) * 0.42;
    gr.list.slice(0, 4).forEach((sh, k) => {
      const m = makeShip(gr.type, colors[gr.pl]); m.scale.setScalar(gr.type === 'dreadnought' ? 1.15 : 1.35);
      m.position.set(cx + (k % 2) * 0.16 - 0.08 * Math.min(1, gr.list.length - 1), 0.55 + Math.floor(k / 2) * 0.12, cz + Math.floor(k / 2) * 0.1);
      m.rotation.y = Math.atan2(-cx, -cz) + Math.PI; // la nariz mira hacia afuera del sector
      m.userData.unit = { side: gr.pl, type: gr.type, id: sh.id }; m.userData.float = gi * 1.3 + k;
      g.add(m);
    });
    const base = new THREE.Mesh(SHIP_BASE, ownMat(colors[gr.pl])); base.position.set(cx, 0.36, cz); base.scale.setScalar(1 + Math.min(3, gr.list.length - 1) * 0.35); g.add(base);
    if (gr.list.length > 4) { const sp = countSprite(gr.list.length); sp.position.set(cx, 0.85, cz); g.add(sp); }
  });
}
function countSprite(n) { const c = document.createElement('canvas'); c.width = 96; c.height = 48; const x = c.getContext('2d'); x.font = '700 32px "Exo 2", sans-serif'; x.textAlign = 'center'; x.fillStyle = '#e6f6ff'; x.fillText('×' + n, 48, 34); const t = new THREE.CanvasTexture(c); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false })); s.scale.set(0.3, 0.15, 1); return s; }
const WARP_RING = new THREE.TorusGeometry(0.82, 0.02, 6, 72), WARP_MAT = new THREE.MeshBasicMaterial({ color: new THREE.Color('#b388ff').multiplyScalar(0.9), transparent: true, opacity: 0.7 });
let warpSet = new Set();
export function renderMap(st, colors) {
  const seen = new Set();
  const ws = new Set(st.warp || []); if ([...ws].join() !== [...warpSet].join()) { warpSet = ws; resetMap(); }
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
  spin = []; floaters = []; mixers = []; mapGroup.traverse(o => { if (o.geometry === WORM || o.geometry === PLANET || o.geometry === DISC || o.userData?.warp) spin.push(o); if (o.userData?.unit) floaters.push(o); if (o.userData?.anim) mixers.push(o.userData.anim.mixer); });
}
export function resetMap() { for (const v of cells.values()) mapGroup.remove(v.group); cells = new Map(); }

// marcas: lugares para explorar, sectores para tomar, el sector que se está por poner
const MARK = new THREE.RingGeometry(0.78, 0.92, 6, 1); MARK.rotateX(-Math.PI / 2); MARK.rotateY(Math.PI / 6);
let ghost = null;
export function setMarks(list, color = '#7af0ff') {
  marks.clear();
  for (const m of list) {
    const mesh = new THREE.Mesh(MARK, new THREE.MeshBasicMaterial({ color: new THREE.Color(m.color || color), transparent: true, opacity: 0.6, depthWrite: false }));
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
export function frame(seatAngle = 0, rings = 3) {
  // el centro de la vista va un poco hacia quien mira: así el mapa queda más arriba y los paneles de abajo no lo tapan
  const d = rings > 3 ? 52 : 40, k = d * 0.13, sx = Math.sin(seatAngle), cz = Math.cos(seatAngle);
  controls.target.set(sx * k, 0, cz * k); camera.position.set(sx * (d * 0.62 + k), d * 0.9, cz * (d * 0.62 + k)); controls.update();
}

// ───────── render ─────────
export const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.4, 0.93); composer.addPass(bloom);
composer.addPass(new OutputPass());
let dpr = Math.min(devicePixelRatio, 2); const DPR_MAX = dpr, perf = { t: 0, n: 0 };
export function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(dpr); composer.setPixelRatio(dpr); renderer.setSize(w, h, false); composer.setSize(w, h);
  bloom.resolution.set(w * dpr / 2, h * dpr / 2); camera.aspect = w / h; camera.fov = w / h < 0.8 ? 64 : 42; camera.updateProjectionMatrix(); // celular parado: más ángulo para que entre el mapa
}
addEventListener('resize', resize); resize();
export function animate(dt, t, cur) {
  env.update(dt, t); crew.update(dt, t, cur);
  for (const o of spin) { if (o.geometry === WORM) o.rotation.x = t * 1.5; else if (o.userData?.warp) o.rotation.z = t * 0.35; else o.rotation.y = t * 0.6; }
  for (const o of floaters) { const f = o.userData.float || 0; if (o.userData.base == null) o.userData.base = o.position.y; o.position.y = o.userData.base + Math.sin(t * 1.3 + f) * 0.025; if (o.userData.spin) o.rotation.y = t * 0.4 + f; }
  stepFx(dt); for (const m of mixers) m.update(dt);
  mapGroup.children.forEach(g => { if (g.userData.born != null) { g.userData.born = Math.min(1, g.userData.born + dt * 1.6); const k = g.userData.born, e = 1 - Math.pow(1 - k, 3); g.scale.setScalar(Math.max(0.01, e)); g.position.y = (1 - e) * 1.5; if (k >= 1) delete g.userData.born; } });
  if (ghost) ghost.position.y = 0.9 + Math.sin(t * 2.4) * 0.08;
  marks.children.forEach((m, i) => { if (m.material?.visible !== false && m.material?.opacity != null) m.material.opacity = 0.35 + Math.sin(t * 3 + i) * 0.2; });
  // calidad adaptable (igual que La Isla)
  perf.t += dt; perf.n++;
  if (perf.t >= 2) { const ms = (perf.t / perf.n) * 1000; perf.t = 0; perf.n = 0; const next = ms > 24 ? Math.max(1, dpr - 0.25) : ms < 13 ? Math.min(DPR_MAX, dpr + 0.25) : dpr; if (next !== dpr) { dpr = next; resize(); } }
  controls.update(); composer.render(dt);
}
// ───────── batallas: rayos, impactos y explosiones ─────────
const fx = [];
const DOT = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,220,170,.7)'); gr.addColorStop(1, 'rgba(255,160,80,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const DIE_COL = { y: '#ffe08a', o: '#ff9f4a', r: '#ff5a5a' };
function unitMesh(q, r, side, type, id) {
  const c = cells.get(D.key(q, r)); if (!c) return null;
  const all = []; c.group.traverse(o => { if (o.userData?.unit && o.visible) all.push(o); });
  return all.find(o => o.userData.unit.side === side && o.userData.unit.type === type && (id == null || o.userData.unit.id === id)) || all.find(o => o.userData.unit.side === side && o.userData.unit.type === type) || null;
}
const wpos = o => o.getWorldPosition(new THREE.Vector3());
function beam(a, b, color) {
  const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.6), transparent: true, opacity: 1 }));
  scene.add(line); fx.push({ o: line, t: 0, life: 0.22, kind: 'beam' });
  const bolt = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.4), transparent: true }));
  bolt.position.copy(a); scene.add(bolt); fx.push({ o: bolt, t: 0, life: 0.22, kind: 'bolt', a, b });
}
function burst(p, big) {
  const n = big ? 60 : 14, pos = new Float32Array(n * 3), vel = [];
  for (let i = 0; i < n; i++) { pos.set([p.x, p.y, p.z], i * 3); const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar((big ? 2.2 : 1) * (0.5 + Math.random())); vel.push(v); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ map: DOT, color: big ? '#ffb36b' : '#ffe2b0', size: big ? 0.45 : 0.22, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(pts); fx.push({ o: pts, t: 0, life: big ? 1.1 : 0.4, kind: 'burst', vel });
  if (big) { const flash = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffd2a0', transparent: true, opacity: 0.9 })); flash.position.copy(p); scene.add(flash); fx.push({ o: flash, t: 0, life: 0.5, kind: 'flash' }); }
}
/** La supernova: varios destellos grandes sobre el sector que explotó. */
export function nova(q, r) {
  const p = toWorld(hexPos(q, r)).add(new THREE.Vector3(0, 1.5, 0));
  for (let k = 0; k < 5; k++) setTimeout(() => { burst(p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, Math.random(), (Math.random() - 0.5) * 2)), true); }, k * 160);
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.6, 20, 14), new THREE.MeshBasicMaterial({ color: '#fff1c8', transparent: true, opacity: 0.95 })); flash.position.copy(p); scene.add(flash); fx.push({ o: flash, t: 0, life: 1.4, kind: 'flash' });
}
function stepFx(dt) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i]; f.t += dt; const k = f.t / f.life;
    if (f.kind === 'beam') f.o.material.opacity = 1 - k;
    if (f.kind === 'bolt') { f.o.position.lerpVectors(f.a, f.b, Math.min(1, k * 1.4)); f.o.material.opacity = 1 - k; }
    if (f.kind === 'burst') { const p = f.o.geometry.attributes.position; f.vel.forEach((v, j) => { p.setXYZ(j, p.getX(j) + v.x * dt, p.getY(j) + v.y * dt, p.getZ(j) + v.z * dt); }); p.needsUpdate = true; f.o.material.opacity = 1 - k; }
    if (f.kind === 'flash') { f.o.scale.setScalar(1 + k * 4); f.o.material.opacity = 0.9 * (1 - k); }
    if (k >= 1) { scene.remove(f.o); f.o.geometry?.dispose(); fx.splice(i, 1); }
  }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
/**
 * Muestra las batallas de los eventos (sobre el mapa de ANTES de la batalla): la cámara se acerca al sector, cada disparo es un rayo
 * del color del dado; los impactos chispean y las naves destruidas explotan y desaparecen. `speed` acelera (bots solos).
 */
export async function playBattles(events, speed = 1) {
  const back = { p: camera.position.clone(), t: controls.target.clone() };
  for (const e of events.filter(x => x.kind === 'battle')) {
    const center = toWorld(hexPos(e.q, e.r));
    await flyTo(center, 0.7 / speed);
    for (const sh of e.shots) {
      const from = unitMesh(e.q, e.r, sh.side, sh.type, null); if (!from) continue;
      const to = sh.hit ? unitMesh(e.q, e.r, sh.target, sh.ttype, sh.tid) : null;
      const a = wpos(from), b = to ? wpos(to) : a.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 0.6, (Math.random() - 0.5) * 3));
      beam(a, b, DIE_COL[sh.die] || '#ffffff');
      if (to) { burst(b, false); if (sh.kill) { burst(b, true); to.visible = false; } }
      await sleep(150 / speed);
    }
    await sleep(500 / speed);
  }
  await flyTo(back.t, 0.6 / speed, back.p);
}
function flyTo(target, secs, camPos = null) {
  return new Promise(res => {
    const p0 = camera.position.clone(), t0 = controls.target.clone(), off = p0.clone().sub(t0);
    const p1 = camPos || target.clone().add(off.clone().setLength(Math.min(off.length(), 26))), t1 = target.clone();
    const start = performance.now();
    const step = () => { const k = Math.min(1, (performance.now() - start) / (secs * 1000)), e = k * k * (3 - 2 * k); camera.position.lerpVectors(p0, p1, e); controls.target.lerpVectors(t0, t1, e); if (k < 1) requestAnimationFrame(step); else res(); };
    step();
  });
}
export { toWorld, TABLE_RADIUS };
