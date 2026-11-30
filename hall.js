// hall.js — la sala medieval: mesa, habitación, candelabro, personajes sentados y manos que colocan las fichas.
// Escala: 1 unidad = 1 ficha (≈4,5 cm). La tapa de la mesa está en y = 0 y el piso en y = -17 (≈75 cm).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Fusiona las mallas estáticas de un grupo en una malla por material (menos llamadas de dibujo).
// No toca lo que está dentro de `stops` (partes que se animan) ni lo marcado con userData.keep.
export function mergeStatic(root, stops = []) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), buckets = new Map(), remove = [];
  const visit = o => {
    for (const c of o.children) {
      if (stops.includes(c) || c.userData.keep) continue;
      if (c.isMesh && !c.isInstancedMesh && !Array.isArray(c.material)) {
        let g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
        if (!g.attributes.uv || !g.attributes.normal) { visit(c); continue; }
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld));
        const b = buckets.get(c.material) || { list: [], cast: false, recv: false };
        b.list.push(g); b.cast ||= c.castShadow; b.recv ||= c.receiveShadow;
        buckets.set(c.material, b); remove.push(c);
      }
      visit(c);
    }
  };
  visit(root);
  for (const c of remove) c.parent.remove(c);
  for (const [mat, b] of buckets) {
    const m = new THREE.Mesh(mergeGeometries(b.list), mat);
    m.castShadow = b.cast; m.receiveShadow = b.recv;
    root.add(m);
  }
}

const FLOOR = -17;
// La luz cenital de la sala solo proyecta sombras de lo que está en esta capa (personajes, manos, muebles grandes).
// Las sombras finas del tablero las hace la luz que sigue a la cámara.
export const SHADOW_LAYER = 2;
const onShadowLayer = o => o.traverse(m => m.layers.enable(SHADOW_LAYER));
const CHAND_I = 150, FIRE_I = 260;
export const TABLE_R = { x: 24, z: 18 };
const SEAT_R = { x: TABLE_R.x + 7, z: TABLE_R.z + 7 };

function rng(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const matCache = {};
const M = (c, o = {}) => (matCache[c + JSON.stringify(o)] ||= new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o }));
function canvasTex(w, h, paint, rep = [1, 1]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); t.anisotropy = 8;
  return t;
}
function shadowy(o) { o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; }

// ---------- texturas ----------
const stoneTex = () => canvasTex(512, 512, (g, W, H) => {
  const r = rng(5); g.fillStyle = '#3a332c'; g.fillRect(0, 0, W, H);
  for (let y = 0, row = 0; y < H; y += 48, row++) for (let x = -((row % 2) * 40); x < W; x += 80) {
    const v = 70 + Math.floor(r() * 35); g.fillStyle = `rgb(${v + 8},${v},${v - 8})`;
    g.fillRect(x + 3, y + 3, 74, 42);
    for (let k = 0; k < 30; k++) { g.fillStyle = `rgba(0,0,0,${r() * 0.15})`; g.fillRect(x + 3 + r() * 70, y + 3 + r() * 38, 3 + r() * 8, 2 + r() * 4); }
  }
}, [8, 4]);
const plankTex = () => canvasTex(512, 512, (g, W, H) => {
  const r = rng(9);
  for (let i = 0; i < 8; i++) {
    const v = 55 + Math.floor(r() * 25); g.fillStyle = `rgb(${v + 30},${v + 12},${v - 8})`; g.fillRect(0, i * 64, W, 62);
    for (let k = 0; k < 40; k++) { g.strokeStyle = `rgba(20,10,0,${0.05 + r() * 0.12})`; g.lineWidth = 1 + r() * 2; const y = i * 64 + r() * 62; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(W / 3, y + r() * 6 - 3, (2 * W) / 3, y + r() * 6 - 3, W, y); g.stroke(); }
    g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(0, i * 64 + 62, W, 2);
    g.fillRect(Math.floor(r() * W), i * 64, 2, 62);
  }
}, [10, 10]);

// ---------- sala ----------
export function buildHall(scene, tableTex) {
  const hall = new THREE.Group(); scene.add(hall);
  const flames = [];

  // mesa ovalada de roble
  const top = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.4, 96), new THREE.MeshStandardMaterial({ map: tableTex, roughness: 0.55 }));
  top.scale.set(TABLE_R.x, 1, TABLE_R.z); top.position.y = -0.7; top.receiveShadow = true; top.castShadow = true; hall.add(top);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 10, 96), M('#3c2414', { roughness: 0.5 }));
  rim.rotation.x = Math.PI / 2; rim.scale.set(TABLE_R.x, TABLE_R.z, 22); rim.position.y = -0.7; hall.add(rim);
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.4, 15.6, 12), M('#3c2414'));
    leg.position.set(sx * 11, FLOOR + 7.8, 0); hall.add(leg);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(4, 1.2, 22), M('#33200f')); foot.position.set(sx * 11, FLOOR + 0.6, 0); hall.add(foot);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(22, 1.6, 1.6), M('#33200f')); beam.position.set(0, FLOOR + 5, 0); hall.add(beam);

  // piso, paredes y techo
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(170, 140), new THREE.MeshStandardMaterial({ map: plankTex(), roughness: 0.8 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR; floor.receiveShadow = true; hall.add(floor);
  const rug = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshStandardMaterial({ map: canvasTex(512, 512, (g, W, H) => {
    g.fillStyle = '#5c1f1a'; g.fillRect(0, 0, W, H);
    for (const [r, c] of [[250, '#7a2b22'], [235, '#c79a4a'], [228, '#5c1f1a'], [190, '#2f3d5c'], [150, '#5c1f1a'], [60, '#c79a4a']]) { g.fillStyle = c; g.beginPath(); g.arc(W / 2, H / 2, r, 0, 7); g.fill(); }
    g.strokeStyle = '#c79a4a'; g.lineWidth = 6; for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; g.beginPath(); g.moveTo(W / 2 + Math.cos(a) * 70, H / 2 + Math.sin(a) * 70); g.lineTo(W / 2 + Math.cos(a) * 140, H / 2 + Math.sin(a) * 140); g.stroke(); }
  }), roughness: 1 }));
  rug.rotation.x = -Math.PI / 2; rug.scale.set(40, 32, 1); rug.position.y = FLOOR + 0.05; rug.receiveShadow = true; hall.add(rug);
  const wallMat = new THREE.MeshStandardMaterial({ map: stoneTex(), roughness: 0.95 });
  const WX = 85, WZ = 70, WH = 62;
  for (const [x, z, ry, len] of [[0, -WZ, 0, WX * 2], [0, WZ, Math.PI, WX * 2], [-WX, 0, Math.PI / 2, WZ * 2], [WX, 0, -Math.PI / 2, WZ * 2]]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(len, WH), wallMat); w.position.set(x, FLOOR + WH / 2, z); w.rotation.y = ry; w.receiveShadow = true; hall.add(w);
  }
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(WX * 2, WZ * 2), M('#1e140c', { roughness: 1 }));
  ceil.rotation.x = Math.PI / 2; ceil.position.y = FLOOR + WH; hall.add(ceil);
  for (let x = -70; x <= 70; x += 20) { const b = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3, WZ * 2), M('#2a1a0d')); b.position.set(x, FLOOR + WH - 1.5, 0); hall.add(b); }

  // chimenea en la pared del fondo
  const fp = new THREE.Group(); fp.position.set(0, FLOOR, -WZ + 2.5); hall.add(fp);
  const stone = M('#6d6458', { roughness: 1 });
  for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(5, 22, 5), stone); p.position.set(sx * 11, 11, 0); fp.add(p); }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(28, 5, 6), stone); lintel.position.set(0, 24, 0); fp.add(lintel);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(22, 30, 4), stone); hood.position.set(0, 41, -1); fp.add(hood);
  const back = new THREE.Mesh(new THREE.BoxGeometry(17, 22, 1), M('#120c08')); back.position.set(0, 11, -2); fp.add(back);
  for (let k = 0; k < 3; k++) { const log = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 12, 8), M('#3a2312')); log.rotation.z = Math.PI / 2; log.rotation.y = (k - 1) * 0.3; log.position.set(0, 1 + k * 0.9, 0); fp.add(log); }
  const fireMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.3, 0.35), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let k = 0; k < 6; k++) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(1.2 + (k % 3) * 0.4, 5 + (k % 2) * 2, 7), fireMat);
    f.position.set((k - 2.5) * 1.6, 4.5, 0.5); f.userData.keep = true; fp.add(f); flames.push({ m: f, base: f.scale.clone(), ph: k * 1.7, k: 0.35 });
  }
  const fireLight = new THREE.PointLight(0xff7a2a, FIRE_I, 0, 1.6); fireLight.position.set(0, FLOOR + 6, -WZ + 8); hall.add(fireLight);

  // ventana con luz de luna en la pared izquierda
  const win = new THREE.Group(); win.position.set(-WX + 0.3, FLOOR + 30, -10); win.rotation.y = Math.PI / 2; hall.add(win);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(14, 22), new THREE.MeshBasicMaterial({ color: '#3d5f8f' })); win.add(glass);
  const arch = new THREE.Mesh(new THREE.CircleGeometry(7, 32, 0, Math.PI), new THREE.MeshBasicMaterial({ color: '#3d5f8f' })); arch.position.y = 11; win.add(arch);
  for (const [w, h, x, y] of [[0.8, 29, 0, 3], [14, 0.8, 0, 0], [14, 0.8, 0, -6]]) { const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.6), M('#1a120b')); bar.position.set(x, y, 0.3); win.add(bar); }
  const moon = new THREE.DirectionalLight(0x7f9fd8, 0.35); moon.position.set(-WX, 40, -10); moon.target.position.set(0, 0, 0); hall.add(moon, moon.target);

  // estandartes
  const banners = ['#7a1f1f', '#1f3f7a', '#1f6b3f', '#8a6a1f'];
  [[-40, -WZ + 0.4, 0], [40, -WZ + 0.4, 0], [WX - 0.4, -20, -Math.PI / 2], [WX - 0.4, 25, -Math.PI / 2]].forEach(([x, z, ry], i) => {
    const b = new THREE.Group(); b.position.set(x, FLOOR + 38, z); b.rotation.y = ry; hall.add(b);
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(9, 20), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 1, map: canvasTex(128, 256, (g, W, H) => {
      g.fillStyle = banners[i]; g.fillRect(0, 0, W, H);
      g.fillStyle = '#d9b45a'; g.fillRect(0, 0, W, 10); g.beginPath(); g.moveTo(0, H); g.lineTo(W / 2, H - 40); g.lineTo(W, H); g.fill();
      g.beginPath(); g.moveTo(W / 2, 70); g.lineTo(W / 2 + 30, 100); g.lineTo(W / 2, 170); g.lineTo(W / 2 - 30, 100); g.closePath(); g.fill();
      g.fillStyle = banners[i]; g.beginPath(); g.arc(W / 2, 108, 12, 0, 7); g.fill();
    }) }));
    cloth.position.set(0, -10, 0.2); b.add(cloth);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 11, 8), M('#2a1a0d')); rod.rotation.z = Math.PI / 2; b.add(rod);
  });

  // candelabro con velas
  const chand = new THREE.Group(); chand.position.set(0, 26, 0); hall.add(chand);
  const iron = M('#1d1a17', { metalness: 0.6, roughness: 0.5 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(6, 0.28, 8, 48), iron); ring.rotation.x = Math.PI / 2; chand.add(ring);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(3, 0.22, 8, 32), iron); ring2.rotation.x = Math.PI / 2; ring2.position.y = 1.5; chand.add(ring2);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2, chain = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1, 4), iron);
    const p0 = new THREE.Vector3(Math.cos(a) * 6, 0, Math.sin(a) * 6), p1 = new THREE.Vector3(0, FLOOR + WH - 26, 0);
    chain.position.copy(p0).add(p1).multiplyScalar(0.5); chain.scale.y = p0.distanceTo(p1);
    chain.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize()); chand.add(chain);
  }
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 2.3, 0.9), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const glowTex = canvasTex(64, 64, (g, W) => { const gr = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2); gr.addColorStop(0, 'rgba(255,220,150,1)'); gr.addColorStop(0.3, 'rgba(255,170,80,.45)'); gr.addColorStop(1, 'rgba(255,140,40,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, W); });
  const addCandle = (parent, x, y, z, h = 2.2, scale = 1) => {
    const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.35 * scale, 0.38 * scale, h, 10), M('#efe6cf', { roughness: 0.6, emissive: '#3a2a10', emissiveIntensity: 0.3 }));
    wax.position.set(x, y + h / 2, z); parent.add(wax);
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.22 * scale, 8, 6), flameMat); f.scale.y = 2.2; f.userData.keep = true; f.position.set(x, y + h + 0.45 * scale, z); parent.add(f);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
    glow.scale.setScalar(3.2 * scale); glow.position.copy(f.position); parent.add(glow);
    flames.push({ m: f, base: f.scale.clone(), ph: Math.random() * 9, k: 0.25, glow });
  };
  for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; addCandle(chand, Math.cos(a) * 6, 0.25, Math.sin(a) * 6); }
  for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 + 0.3; addCandle(chand, Math.cos(a) * 3, 1.7, Math.sin(a) * 3, 1.8); }
  const chandLight = new THREE.PointLight(0xffb15c, CHAND_I, 0, 1.55); chandLight.position.set(0, 25, 0); hall.add(chandLight);

  // charco de luz cálida sobre la mesa
  const spot = new THREE.SpotLight(0xffd39a, 170, 0, 0.62, 0.75, 1.35);
  spot.position.set(0, 42, 0); spot.target.position.set(0, 0, 0);
  spot.castShadow = true; spot.shadow.camera.layers.set(SHADOW_LAYER); spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0006; spot.shadow.camera.near = 10; spot.shadow.camera.far = 70;
  hall.add(spot, spot.target);

  // velas sobre la mesa, cerca del borde
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4, x = Math.sin(a) * (TABLE_R.x - 3), z = Math.cos(a) * (TABLE_R.z - 3);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.25, 16), M('#8a6a2f', { metalness: 0.7, roughness: 0.35 })); plate.position.set(x, 0.12, z); plate.castShadow = true; hall.add(plate);
    addCandle(hall, x, 0.25, z, 3 + (k % 2), 1.2);
  }
  // jarra y copas
  const jug = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [1.1, 0], [1.4, 0.8], [1.3, 2.4], [0.8, 3.4], [0.9, 4], [0, 4]].map(p => new THREE.Vector2(...p)), 20), M('#7d5a3a', { roughness: 0.5 }));
  jug.position.set(TABLE_R.x - 6, 0, -4); shadowy(jug); hall.add(jug);
  for (const [x, z] of [[TABLE_R.x - 8, -1], [-TABLE_R.x + 6, 5]]) {
    const cup = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.7, 0], [0.15, 0.3], [0.15, 1.3], [0.8, 1.7], [0.9, 2.8], [0.8, 2.8], [0.1, 1.9], [0, 1.9]].map(p => new THREE.Vector2(...p)), 18), M('#b08d3c', { metalness: 0.8, roughness: 0.3 }));
    cup.position.set(x, 0, z); shadowy(cup); hall.add(cup);
  }

  // polvo flotando en la luz
  const N = 150, pos = new Float32Array(N * 3), seeds = new Float32Array(N);
  for (let i = 0; i < N; i++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * 20; pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = Math.random() * 38; pos[i * 3 + 2] = Math.sin(a) * r; seeds[i] = Math.random() * 100; }
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: '#ffe2b0', size: 0.22, map: glowTex, alphaTest: 0.01, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  hall.add(dust);

  mergeStatic(chand);
  mergeStatic(hall, [chand]);
  onShadowLayer(chand);
  for (const c of hall.children) if (c.isMesh && c !== floor) c.layers.enable(SHADOW_LAYER);

  return {
    update(dt, time) {
      for (const f of flames) {
        const s = 1 + Math.sin(time * 13 + f.ph) * f.k * 0.5 + Math.sin(time * 7.3 + f.ph * 2) * f.k * 0.5;
        f.m.scale.set(f.base.x * (1 - (s - 1) * 0.4), f.base.y * s, f.base.z * (1 - (s - 1) * 0.4));
        if (f.glow) f.glow.material.opacity = 0.6 + (s - 1) * 1.2;
      }
      chandLight.intensity = CHAND_I * (1 + Math.sin(time * 9) * 0.03 + Math.sin(time * 23) * 0.02);
      fireLight.intensity = FIRE_I * (1 + Math.sin(time * 11) * 0.12 + Math.sin(time * 5.1) * 0.1);
      chand.rotation.y = Math.sin(time * 0.3) * 0.04;
      const p = dustGeo.attributes.position.array;
      for (let i = 0; i < N; i++) {
        p[i * 3 + 1] += dt * 0.25; p[i * 3] += Math.sin(time * 0.3 + seeds[i]) * dt * 0.08; p[i * 3 + 2] += Math.cos(time * 0.27 + seeds[i]) * dt * 0.08;
        if (p[i * 3 + 1] > 38) p[i * 3 + 1] = 0;
      }
      dustGeo.attributes.position.needsUpdate = true;
    },
  };
}

// ---------- personajes ----------
const SKIN = ['#e9bf98', '#d6a179', '#b98260', '#f0ccaa', '#8d5b3e'];
const HAIR = ['#3b2414', '#6b4423', '#1d1611', '#a8763e', '#cfcac2'];
const ROLES = ['rey', 'caballero', 'monje', 'dama', 'mercader'];
const darker = (c, k = -0.15) => '#' + new THREE.Color(c).offsetHSL(0, 0, k).getHexString();

function lathe(pts, seg = 24) { return new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg); }

function buildHand(skin) {
  const hand = new THREE.Group();
  const sk = M(skin, { roughness: 0.7 });
  const palm = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.75, 2.1), sk); palm.position.z = 0.2; hand.add(palm);
  for (let k = 0; k < 4; k++) {
    const f = new THREE.Group(); f.position.set(-0.72 + k * 0.48, 0, 1.2); f.rotation.x = 0.35; hand.add(f);
    const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.75 + (k === 1 || k === 2 ? 0.2 : 0), 4, 8), sk); a.rotation.x = Math.PI / 2; a.position.z = 0.5; f.add(a);
    const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.45, 4, 8), sk); b.rotation.x = Math.PI / 2 + 0.6; b.position.set(0, -0.3, 1.15); f.add(b);
  }
  const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.9, 4, 8), sk); th.rotation.set(Math.PI / 2, 0, 0.9); th.position.set(1.15, -0.15, 0.6); hand.add(th);
  return shadowy(hand);
}

function buildCharacter(color, role, seed) {
  const r = rng(seed * 97 + 3), skin = SKIN[seed % SKIN.length], hair = HAIR[Math.floor(r() * HAIR.length)];
  const g = new THREE.Group(), torso = new THREE.Group(); g.add(torso);
  const tunic = M(color, { roughness: 0.9 }), trim = M('#d9b45a', { metalness: 0.5, roughness: 0.4 }), dark = M(darker(color, -0.18));
  // banco
  const bench = new THREE.Mesh(new THREE.BoxGeometry(12, 1.2, 6), M('#4a2e18')); bench.position.set(0, -7.6, 3.5); g.add(bench);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(1, 8.8, 1), M('#3b2414')); l.position.set(sx * 5, -12.6, 3.5 + sz * 2.2); g.add(l); }
  // piernas (sentado)
  for (const sx of [-1, 1]) {
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.5, 6, 10), dark); thigh.rotation.x = Math.PI / 2; thigh.position.set(sx * 1.8, -5.6, 0.8); g.add(thigh);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 8, 10), M('#3b2a1c')); shin.position.set(sx * 1.8, -11, -1.8); g.add(shin);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 3.6), M('#2a1b10')); boot.position.set(sx * 1.8, -16.2, -2.6); g.add(boot);
  }
  // túnica y torso
  const body = new THREE.Mesh(lathe([[0, -7], [4.6, -7], [4.4, -3], [3.8, 1], [4.3, 5], [4.6, 8], [3.2, 9.6], [1.4, 10.2], [0, 10.2]]), tunic);
  body.scale.z = 0.78; body.position.z = 2.6; torso.add(body);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(3.9, 0.35, 8, 32), M('#3a2414')); belt.rotation.x = Math.PI / 2; belt.scale.y = 0.78; belt.position.set(0, -0.2, 2.6); torso.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(1, 0.9, 0.3), trim); buckle.position.set(0, -0.2, 2.6 - 3.9 * 0.78); torso.add(buckle);
  // capa
  const cape = new THREE.Mesh(lathe([[0, 2], [5.2, 2], [5.1, 6], [4.4, 9], [2.2, 10.4], [0, 10.4]], 24), dark);
  cape.scale.z = 0.82; cape.position.z = 2.9; torso.add(cape);
  const clasp = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), trim); clasp.position.set(0, 9.3, 2.6 - 3.2 * 0.78); torso.add(clasp);
  // cabeza
  const head = new THREE.Group(); head.position.set(0, 13, 2.4); torso.add(head);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 2.2, 10), M(skin)); neck.position.y = -2.4; head.add(neck);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(2.6, 24, 18), M(skin, { roughness: 0.7 })); skull.scale.set(0.95, 1.08, 1); head.add(skull);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.1, 8), M(skin)); nose.rotation.x = -Math.PI / 2; nose.position.set(0, -0.1, -2.75); head.add(nose);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 6), M('#1a120c', { roughness: 0.3 })); eye.position.set(sx * 0.85, 0.5, -2.35); head.add(eye);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, 0.3), M(hair)); brow.position.set(sx * 0.85, 1.05, -2.4); brow.rotation.z = -sx * 0.12; head.add(brow);
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), M(skin)); ear.scale.set(0.5, 1, 0.8); ear.position.set(sx * 2.5, 0.1, 0); head.add(ear);
  }
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(2.72, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), M(hair, { roughness: 1 })); hairCap.rotation.x = 0.35; hairCap.position.z = 0.25; head.add(hairCap);
  if (role !== 'dama' && r() < 0.7) {
    const beard = new THREE.Mesh(new THREE.SphereGeometry(1.9, 14, 10, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), M(hair, { roughness: 1 }));
    beard.scale.set(1, 1.3, 0.9); beard.position.set(0, -0.4, -1); head.add(beard);
  }
  // sombrero según el rol
  if (role === 'rey') {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.2, 1.2, 20, 1, true), M('#e0b23a', { metalness: 0.85, roughness: 0.25, side: THREE.DoubleSide })); crown.position.y = 2.6; head.add(crown);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, sp = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.2, 6), M('#e0b23a', { metalness: 0.85, roughness: 0.25 })); sp.position.set(Math.cos(a) * 2.25, 3.7, Math.sin(a) * 2.25); head.add(sp); }
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.4), M('#c0392b', { metalness: 0.3, roughness: 0.2 })); gem.position.set(0, 2.6, -2.3); head.add(gem);
  } else if (role === 'caballero') {
    const helm = new THREE.Mesh(new THREE.SphereGeometry(2.85, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), M('#9aa0a6', { metalness: 0.9, roughness: 0.3 })); helm.position.y = 0.1; head.add(helm);
    const nasal = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.2, 0.3), M('#9aa0a6', { metalness: 0.9, roughness: 0.3 })); nasal.position.set(0, 0.6, -2.85); head.add(nasal);
    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.6, 3.5, 8), tunic); plume.position.set(0, 3.6, 0.6); plume.rotation.x = 0.5; head.add(plume);
  } else if (role === 'monje') {
    const hood = new THREE.Mesh(new THREE.SphereGeometry(3.2, 20, 14, Math.PI * 0.15, Math.PI * 1.7, 0, Math.PI * 0.75), M('#5a4a36', { roughness: 1, side: THREE.DoubleSide }));
    hood.rotation.y = Math.PI; hood.position.set(0, 0.3, 0.4); head.add(hood);
  } else if (role === 'dama') {
    const hen = new THREE.Mesh(new THREE.ConeGeometry(1.7, 8, 20), tunic); hen.position.set(0, 5.6, 0.8); hen.rotation.x = 0.35; head.add(hen);
    const veil = new THREE.Mesh(new THREE.ConeGeometry(2.6, 7, 20, 1, true), new THREE.MeshStandardMaterial({ color: '#f5efe2', transparent: true, opacity: 0.55, side: THREE.DoubleSide })); veil.position.set(0, 3, 2.2); veil.rotation.x = 0.7; head.add(veil);
    const necklace = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.15, 6, 20), trim); necklace.rotation.x = Math.PI / 2 - 0.3; necklace.position.y = -2.8; head.add(necklace);
  } else {
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.2, 1.6, 20), M(darker(color, -0.05))); hat.position.y = 2.6; hat.rotation.z = 0.15; head.add(hat);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 0.3, 24), M(darker(color, -0.25))); brim.position.y = 1.9; brim.rotation.z = 0.15; head.add(brim);
    const feather = new THREE.Mesh(new THREE.ConeGeometry(0.35, 4, 6), M('#f2efe6')); feather.position.set(2.2, 3.8, 0.8); feather.rotation.z = -0.8; head.add(feather);
  }
  // brazos apoyados en la mesa
  const arms = {};
  for (const side of [-1, 1]) {
    const arm = new THREE.Group(); torso.add(arm);
    const sh = new THREE.Vector3(side * 4.4, 8, 2.6), el = new THREE.Vector3(side * 5.2, 1.2, -0.2), wr = new THREE.Vector3(side * 3.2, 1.0, -5.8);
    for (const [a, b, rad] of [[sh, el, 1.25], [el, wr, 1.1]]) {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.9, rad, 1, 10), tunic);
      s.position.copy(a).add(b).multiplyScalar(0.5); s.scale.y = a.distanceTo(b); s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); arm.add(s);
    }
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.25, 6, 16), trim); cuff.position.copy(wr); cuff.lookAt(el); arm.add(cuff);
    const hand = buildHand(skin); hand.scale.setScalar(0.8); hand.position.set(side * 3.0, 0.4, -7.1); hand.rotation.y = Math.PI + side * 0.25; arm.add(hand);
    arms[side] = arm;
  }
  shadowy(g);
  // menos llamadas de dibujo: cada parte que se mueve queda como un puñado de mallas
  mergeStatic(head);
  mergeStatic(arms[1]);
  mergeStatic(torso, [head, arms[1]]);
  mergeStatic(g, [torso]);
  return { group: g, torso, head, arms, skin, color, shoulderLocal: new THREE.Vector3(4.4, 8, 2.6) };
}

function nameSprite(name, color) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.font = '700 56px Cinzel, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = Math.min(500, g.measureText(name).width + 70);
  g.fillStyle = 'rgba(20,14,9,.78)'; g.beginPath(); g.roundRect((512 - w) / 2, 18, w, 92, 46); g.fill();
  g.lineWidth = 6; g.strokeStyle = color; g.stroke();
  g.fillStyle = '#f3e9d2'; g.fillText(name, 256, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  s.scale.set(8, 2, 1);
  return s;
}

export class Seats {
  constructor(scene) { this.scene = scene; this.list = []; this.key = ''; this.cur = -1; this.viewer = -1; }
  angle(i, n) { return (i / n) * Math.PI * 2; }
  setPlayers(players) {
    const key = players.map(p => p.name + p.color).join('|');
    if (key === this.key) return;
    this.key = key;
    for (const s of this.list) this.scene.remove(s.group);
    this.list = players.map((p, i) => {
      const a = this.angle(i, players.length);
      const ch = buildCharacter(p.color, ROLES[i % ROLES.length], i + 1);
      ch.group.userData.tag = 'personaje';
      ch.group.position.set(Math.sin(a) * SEAT_R.x, 0, Math.cos(a) * SEAT_R.z);
      ch.group.rotation.y = a;
      const label = nameSprite(p.name, p.color); label.position.set(0, 20.5, 2.4); ch.group.add(label); ch.label = label;
      ch.phase = Math.random() * 6;
      onShadowLayer(ch.group);
      this.scene.add(ch.group);
      return ch;
    });
  }
  viewOffset(i, n, dist = 9.5, height = 8) { const a = this.angle(i, n); return new THREE.Vector3(Math.sin(a) * dist, height, Math.cos(a) * dist); }
  shoulder(i) { const s = this.list[i]; s.group.updateMatrixWorld(true); return s.torso.localToWorld(s.shoulderLocal.clone()); }
  restHand(i) { const s = this.list[i]; s.group.updateMatrixWorld(true); return s.group.localToWorld(new THREE.Vector3(3.0, 1.2, -7.3)); }
  update(dt, time, camera, cur, viewer) {
    this.list.forEach((s, i) => {
      const active = i === cur;
      s.torso.rotation.x += ((active ? -0.12 : 0) - s.torso.rotation.x) * Math.min(1, dt * 3);
      s.torso.scale.y = 1 + Math.sin(time * 1.6 + s.phase) * 0.008;
      s.head.rotation.y = Math.sin(time * 0.4 + s.phase) * 0.25;
      s.head.rotation.x = active ? 0.25 : Math.sin(time * 0.3 + s.phase) * 0.05;
      s.label.material.opacity = active ? 1 : 0.55;
      // tu propio personaje se oculta cuando la cámara está cerca para no tapar el tablero
      if (i === viewer) {
        const d = Math.hypot(camera.position.x - s.group.position.x, camera.position.z - s.group.position.z);
        s.group.visible = d > 26 || camera.position.y > 40;
        s.label.visible = false;
      } else s.label.visible = true;
    });
  }
}

// ---------- manos que colocan fichas y aldeanos ----------
const ease = t => t * t * (3 - 2 * t);
export class Hands {
  constructor(scene, seats) { this.scene = scene; this.seats = seats; this.queues = {}; this.arms = {}; this.hidden = -1; this.drops = []; }
  arm(pl) {
    if (this.arms[pl]) return this.arms[pl];
    const s = this.seats.list[pl];
    const g = new THREE.Group();
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.25, 1, 12), M(s.color, { roughness: 0.9 }));
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.28, 6, 18), M('#d9b45a', { metalness: 0.5, roughness: 0.4 }));
    const hand = buildHand(s.skin); hand.scale.setScalar(0.8);
    g.add(sleeve, cuff, hand); shadowy(g); onShadowLayer(g); g.visible = false; this.scene.add(g);
    return (this.arms[pl] = { g, sleeve, cuff, hand });
  }
  carry(pl, obj, target, kind, onLand) {
    if (!this.seats.list[pl]) { onLand && onLand(); return; }
    if (+pl === this.hidden) {
      // tu propia mano no se ve: la pieza baja sola a su lugar
      this.drops.push({ obj, kind, onLand, t: 0, y: obj.position.y });
      obj.position.y += 0.6;
      return;
    }
    (this.queues[pl] ||= []).push({ obj, target: target.clone(), kind, onLand, t: 0, landed: false, finalPos: obj.position.clone(), finalQuat: obj.quaternion.clone() });
    obj.visible = false;
  }
  busy(kind) { return this.drops.some(d => !kind || d.kind === kind) || Object.values(this.queues).some(q => q.some(a => !a.landed && (!kind || a.kind === kind))); }
  clear() { this.drops.length = 0; for (const q of Object.values(this.queues)) q.length = 0; for (const a of Object.values(this.arms)) a.g.visible = false; for (const s of this.seats.list) { s.arms[1].visible = true; } }
  reset() { for (const a of Object.values(this.arms)) this.scene.remove(a.g); this.arms = {}; this.queues = {}; }
  update(dt) {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]; d.t += dt / 0.28;
      const k = Math.min(1, d.t);
      if (d.obj.parent) d.obj.position.y = d.y + 0.6 * (1 - k) * (1 - k);
      if (k >= 1) { this.drops.splice(i, 1); d.onLand && d.onLand(); }
    }
    for (const pl in this.queues) {
      const q = this.queues[pl], a = q[0], arm = this.arms[pl] || (a && this.arm(pl)), seat = this.seats.list[pl];
      if (!a) { if (arm) arm.g.visible = false; if (seat) seat.arms[1].visible = true; continue; }
      if (!seat) { q.shift(); continue; }
      const dur = a.kind === 'tile' ? 1.5 : 1.15;
      a.t += dt / dur;
      const u = Math.min(1, a.t);
      const rest = this.seats.restHand(pl), sh = this.seats.shoulder(pl);
      const above = a.target.clone().add(new THREE.Vector3(0, a.kind === 'tile' ? 3 : 3.4, 0));
      const down = a.target.clone().add(new THREE.Vector3(0, a.kind === 'tile' ? 0.95 : 1.35, 0));
      let p;
      if (u < 0.5) { const k = ease(u / 0.5); p = rest.clone().lerp(above, k); p.y += Math.sin(k * Math.PI) * 6; }
      else if (u < 0.68) p = above.clone().lerp(down, ease((u - 0.5) / 0.18));
      else if (u < 0.78) p = down.clone().lerp(above, ease((u - 0.68) / 0.1) * 0.4);
      else { const k = ease((u - 0.78) / 0.22); p = down.clone().lerp(above, 0.4).lerp(rest, k); p.y += Math.sin(k * Math.PI) * 4; }
      // objeto en la mano hasta soltarlo
      const alive = !!a.obj.parent;
      if (!a.landed) {
        if (u >= 0.68 || !alive) {
          a.landed = true;
          if (alive) { a.obj.position.copy(a.finalPos); a.obj.quaternion.copy(a.finalQuat); a.obj.visible = true; }
          a.onLand && a.onLand();
        } else {
          a.obj.visible = true;
          a.obj.position.copy(p).add(new THREE.Vector3(0, a.kind === 'tile' ? -0.95 : -1.35, 0));
          a.obj.position.y += a.finalPos.y;
          a.obj.quaternion.copy(a.finalQuat);
        }
      }
      // brazo: manga del hombro a la muñeca y mano mirando hacia donde va
      const dir = new THREE.Vector3(a.target.x - sh.x, 0, a.target.z - sh.z).normalize();
      arm.hand.position.copy(p);
      arm.hand.lookAt(p.clone().add(dir));
      arm.hand.rotateX(a.kind === 'tile' ? 0 : 0.15);
      const wrist = p.clone().addScaledVector(dir, -1.1).add(new THREE.Vector3(0, 0.25, 0));
      const v = wrist.clone().sub(sh), len = v.length();
      arm.sleeve.position.copy(sh).addScaledVector(v, 0.5);
      arm.sleeve.scale.set(1, len, 1);
      arm.sleeve.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize());
      arm.cuff.position.copy(wrist); arm.cuff.lookAt(sh);
      arm.g.visible = true;
      seat.arms[1].visible = false;
      if (u >= 1) { q.shift(); if (!q.length) { arm.g.visible = false; seat.arms[1].visible = true; } }
    }
  }
}
