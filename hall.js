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

// Une dos puntos con un cilindro de altura 1 (sirve para brazos que se mueven cada cuadro)
const _Y = new THREE.Vector3(0, 1, 0);
function segment(mesh, a, b) {
  const v = b.clone().sub(a), len = v.length();
  mesh.position.copy(a).addScaledVector(v, 0.5);
  mesh.scale.set(1, Math.max(0.001, len), 1);
  mesh.quaternion.setFromUnitVectors(_Y, v.normalize());
}
// IK de dos huesos: dado el hombro S y la muñeca deseada T, ubica el codo hacia `pole`
function solveArm(S, T, L1, L2, pole, elbow) {
  const d = T.clone().sub(S); let len = d.length();
  const maxL = L1 + L2 - 0.02;
  if (len > maxL) { d.setLength(maxL); T = S.clone().add(d); len = maxL; }
  const dir = d.clone().normalize();
  const a = (L1 * L1 - L2 * L2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const pp = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  elbow.copy(S).addScaledVector(dir, a).addScaledVector(pp, h);
  return T;
}

const UNDER = ['#e9dfc8', '#d6c49c', '#cfd6dc', '#e7d2c8', '#c9b88f'];

function buildCharacter(color, role, seed) {
  const r = rng(seed * 97 + 3), skin = SKIN[seed % SKIN.length], hair = HAIR[Math.floor(r() * HAIR.length)];
  const g = new THREE.Group(), torso = new THREE.Group(); g.add(torso);
  const tunic = M(color, { roughness: 0.9 }), trim = M('#d9b45a', { metalness: 0.6, roughness: 0.35 }), dark = M(darker(color, -0.18));
  const under = M(role === 'monje' ? '#7a6750' : UNDER[seed % UNDER.length], { roughness: 0.95 });
  const skinMat = M(skin, { roughness: 0.6, emissive: skin, emissiveIntensity: 0.22 });
  const hairMat = M(hair, { roughness: 1 });
  // banco y piernas
  const bench = new THREE.Mesh(new THREE.BoxGeometry(12, 1.2, 6), M('#4a2e18')); bench.position.set(0, -7.6, 3.5); g.add(bench);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(1, 8.8, 1), M('#3b2414')); l.position.set(sx * 5, -12.6, 3.5 + sz * 2.2); g.add(l); }
  for (const sx of [-1, 1]) {
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.5, 6, 10), dark); thigh.rotation.x = Math.PI / 2; thigh.position.set(sx * 1.8, -5.6, 0.8); g.add(thigh);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 8, 10), M('#3b2a1c')); shin.position.set(sx * 1.8, -11, -1.8); g.add(shin);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 3.6), M('#2a1b10')); boot.position.set(sx * 1.8, -16.2, -2.6); g.add(boot);
  }
  // torso
  const body = new THREE.Mesh(lathe([[0, -7], [4.4, -7], [4.2, -3], [3.6, 1], [4.0, 5], [4.1, 8], [2.8, 9.8], [1.3, 10.4], [0, 10.4]]), tunic);
  body.scale.z = 0.78; body.position.z = 2.6; torso.add(body);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(3.7, 0.35, 8, 32), M('#3a2414')); belt.rotation.x = Math.PI / 2; belt.scale.y = 0.78; belt.position.set(0, -0.2, 2.6); torso.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(1, 0.9, 0.3), trim); buckle.position.set(0, -0.2, 2.6 - 3.7 * 0.78); torso.add(buckle);
  // detalle del pecho: franja central y botones
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.1, 9, 0.2), dark); stripe.position.set(0, 4.6, 2.6 - 3.35 * 0.78); stripe.rotation.x = -0.05; torso.add(stripe);
  for (let k = 0; k < 3; k++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), trim); b.position.set(0, 2.4 + k * 2.2, 2.6 - 3.5 * 0.78 - 0.1); torso.add(b); }
  // capa solo en la espalda (deja ver los brazos)
  const cape = new THREE.Mesh(new THREE.LatheGeometry([[0, -4], [5.0, -4], [4.9, 2], [4.6, 7], [3.6, 9.6], [1.6, 10.5], [0, 10.6]].map(p => new THREE.Vector2(...p)), 20, -Math.PI * 0.5, Math.PI), M(darker(color, -0.25), { side: THREE.DoubleSide, roughness: 1 }));
  cape.scale.z = 0.85; cape.position.z = 2.9; torso.add(cape);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.4, 8, 20), trim); collar.rotation.x = Math.PI / 2; collar.position.set(0, 10.4, 2.4); torso.add(collar);
  // cabeza: pivote en el cuello para asentir, girar e inclinar
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 2.4, 10), skinMat); neck.position.set(0, 11.2, 2.4); torso.add(neck);
  const headPivot = new THREE.Group(); headPivot.position.set(0, 11.6, 2.4); torso.add(headPivot);
  const head = new THREE.Group(); head.position.y = 2.6; headPivot.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(2.8, 28, 20), skinMat); skull.scale.set(0.95, 1.06, 0.98); head.add(skull);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 10), skinMat); nose.scale.set(0.8, 1, 1); nose.position.set(0, -0.15, -2.75); head.add(nose);
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), skinMat); ear.scale.set(0.45, 1, 0.75); ear.position.set(sx * 2.65, 0.1, 0); head.add(ear);
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), M('#e08a7a', { roughness: 0.8, transparent: true, opacity: 0.55 })); cheek.scale.set(1, 0.7, 0.3); cheek.position.set(sx * 1.55, -0.55, -2.35); head.add(cheek);
  }
  // ojos con pupila (se mueven), cejas y boca: quedan sueltos para animarlos
  const face = { eyes: [], pupils: [], brows: [] };
  for (const sx of [-1, 1]) {
    const eye = new THREE.Group(); eye.position.set(sx * 0.95, 0.5, -2.42); eye.userData.keep = true; head.add(eye);
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10), M('#f7f2e8', { roughness: 0.35, emissive: '#f7f2e8', emissiveIntensity: 0.15 })); white.scale.set(1, 1.12, 0.55); eye.add(white);
    const pupil = new THREE.Group(); eye.add(pupil);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.29, 12, 8), M('#2b1a10', { roughness: 0.2 })); iris.scale.z = 0.5; iris.position.z = -0.24; pupil.add(iris);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffffff' })); glint.position.set(0.09, 0.11, -0.38); pupil.add(glint);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.26, 0.35), hairMat); brow.position.set(sx * 0.95, 1.35, -2.42); brow.userData.keep = true; head.add(brow);
    face.eyes.push(eye); face.pupils.push(pupil); face.brows.push(brow);
  }
  const mouth = new THREE.Group(); mouth.position.set(0, -1.25, -2.5); mouth.userData.keep = true; head.add(mouth);
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.12, 6, 16, Math.PI), M('#7a2f24', { roughness: 0.6 })); smile.rotation.z = Math.PI; mouth.add(smile);
  const open = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 8), M('#3a1410', { roughness: 0.8 })); open.scale.set(1, 0.75, 0.35); open.visible = false; mouth.add(open);
  face.smile = smile; face.open = open; face.mouth = mouth;
  // pelo y barba (sin tapar la boca)
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(2.9, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat); hairCap.rotation.x = 0.55; hairCap.position.z = 0.2; head.add(hairCap);
  if (role !== 'dama' && r() < 0.75) {
    const beard = new THREE.Mesh(new THREE.SphereGeometry(1.6, 14, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), hairMat); beard.scale.set(1.15, 1.1, 0.85); beard.position.set(0, -1.75, -1.25); head.add(beard);
    for (const sx of [-1, 1]) { const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.7, 4, 8), hairMat); m.rotation.z = sx * 1.2; m.position.set(sx * 0.45, -0.82, -2.6); head.add(m); }
  }
  // sombrero según el rol (la cara siempre queda a la vista)
  const gold = M('#e0b23a', { metalness: 0.9, roughness: 0.25 });
  if (role === 'rey') {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.25, 1.3, 20, 1, true), M('#e0b23a', { metalness: 0.9, roughness: 0.25, side: THREE.DoubleSide })); crown.position.y = 2.75; head.add(crown);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, sp = new THREE.Mesh(new THREE.ConeGeometry(0.36, 1.2, 6), gold); sp.position.set(Math.cos(a) * 2.3, 3.9, Math.sin(a) * 2.3); head.add(sp); }
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.42), M('#c0392b', { metalness: 0.3, roughness: 0.15, emissive: '#5a0a0a' })); gem.position.set(0, 2.75, -2.35); head.add(gem);
  } else if (role === 'caballero') {
    const steel = M('#a7adb3', { metalness: 0.9, roughness: 0.3 });
    const helm = new THREE.Mesh(new THREE.SphereGeometry(3.05, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.36), steel); helm.position.y = 0.15; head.add(helm);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.62, 0.22, 8, 28), steel); rim.rotation.x = Math.PI / 2; rim.position.y = 1.4; head.add(rim);
    for (const sx of [-1, 1]) { const guard = new THREE.Mesh(new THREE.BoxGeometry(0.35, 2.6, 2.2), steel); guard.position.set(sx * 2.75, 0.2, 0.3); head.add(guard); }
    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.6, 3.6, 8), tunic); plume.position.set(0, 3.9, 0.7); plume.rotation.x = 0.5; head.add(plume);
  } else if (role === 'monje') {
    const hood = new THREE.Mesh(new THREE.SphereGeometry(3.35, 24, 16, -Math.PI * 0.2, Math.PI * 1.4, 0, Math.PI * 0.85), M('#6b5136', { roughness: 1, side: THREE.DoubleSide }));
    hood.position.set(0, 0.2, 0.25); head.add(hood);
    const rope = new THREE.Mesh(new THREE.TorusGeometry(3.8, 0.25, 6, 24), M('#c7b48a')); rope.rotation.x = Math.PI / 2; rope.scale.y = 0.8; rope.position.set(0, 0.6, 2.6); torso.add(rope);
  } else if (role === 'dama') {
    const hen = new THREE.Mesh(new THREE.ConeGeometry(1.7, 8, 20), tunic); hen.position.set(0, 5.4, 1.1); hen.rotation.x = 0.45; head.add(hen);
    const band = new THREE.Mesh(new THREE.TorusGeometry(2.45, 0.22, 6, 24), gold); band.rotation.x = Math.PI / 2 - 0.3; band.position.set(0, 1.9, 0.3); head.add(band);
    const veil = new THREE.Mesh(new THREE.ConeGeometry(2.6, 7, 20, 1, true), new THREE.MeshStandardMaterial({ color: '#f5efe2', transparent: true, opacity: 0.5, side: THREE.DoubleSide })); veil.position.set(0, 3.2, 2.6); veil.rotation.x = 0.75; head.add(veil);
    for (const sx of [-1, 1]) { const braid = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 3.2, 4, 8), hairMat); braid.position.set(sx * 2.4, -2, 0.6); head.add(braid); }
  } else {
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.1, 1.7, 20), M(darker(color, -0.05))); hat.position.y = 2.75; hat.rotation.z = 0.15; head.add(hat);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 0.3, 24), M(darker(color, -0.25))); brim.position.y = 2.05; brim.rotation.z = 0.15; head.add(brim);
    const feather = new THREE.Mesh(new THREE.ConeGeometry(0.35, 4, 6), M('#f2efe6')); feather.position.set(2.2, 3.9, 0.8); feather.rotation.z = -0.8; head.add(feather);
  }
  // brazos articulados: hombrera, brazo (túnica), antebrazo (camisa), puño y mano
  const arms = {}, rig = {};
  for (const side of [-1, 1]) {
    const grp = new THREE.Group(); g.add(grp);
    const pad = new THREE.Mesh(new THREE.SphereGeometry(1.75, 14, 10), role === 'caballero' ? M('#a7adb3', { metalness: 0.9, roughness: 0.3 }) : dark); pad.scale.y = 0.85; grp.add(pad);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.3, 1, 12), tunic); grp.add(upper);
    const elbowBall = new THREE.Mesh(new THREE.SphereGeometry(1.05, 10, 8), under); grp.add(elbowBall);
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.05, 1, 12), under); grp.add(fore);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.28, 6, 16), trim); grp.add(cuff);
    const hand = buildHand(skin); hand.scale.setScalar(0.8); grp.add(hand);
    shadowy(grp);
    arms[side] = grp;
    const rest = new THREE.Vector3(side * 3.2, 0.95, -7.7);
    rig[side] = { side, grp, pad, upper, elbowBall, fore, cuff, hand, rest, T: rest.clone(), F: new THREE.Vector3(-side * 0.15, -0.2, -1).normalize(), elbow: new THREE.Vector3() };
  }
  shadowy(g);
  mergeStatic(head, []);
  mergeStatic(torso, [headPivot]);
  mergeStatic(g, [torso, arms[-1], arms[1]]);
  return { group: g, torso, headPivot, head, face, arms, rig, skin, color, role, shoulderLocal: new THREE.Vector3(4.3, 8.6, 2.4) };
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

const _tmp = new THREE.Vector3(), _tmp2 = new THREE.Vector3();
const L1 = 6.2, L2 = 6.6;
const IDLE = ['look', 'look', 'look', 'scratch', 'chin', 'drum', 'drum', 'wave', 'stretch'];

export class Seats {
  constructor(scene) { this.scene = scene; this.list = []; this.key = ''; }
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
      const label = nameSprite(p.name, p.color); label.position.set(0, 23, 2.4); ch.group.add(label); ch.label = label;
      ch.phase = Math.random() * 6;
      ch.act = null; ch.nextAct = 2 + Math.random() * 5; ch.nextBlink = 1 + Math.random() * 3; ch.blink = 0;
      ch.yaw = 0; ch.pitch = 0; ch.tilt = 0; ch.look = new THREE.Vector2();
      onShadowLayer(ch.group);
      this.scene.add(ch.group);
      return ch;
    });
  }
  viewOffset(i, n, dist = 9.5, height = 8) { const a = this.angle(i, n); return new THREE.Vector3(Math.sin(a) * dist, height, Math.cos(a) * dist); }
  shoulderL(ch, side) { return new THREE.Vector3(side * ch.shoulderLocal.x, ch.shoulderLocal.y, ch.shoulderLocal.z).applyEuler(ch.torso.rotation); }
  shoulder(i) { const s = this.list[i]; s.group.updateMatrixWorld(true); return s.group.localToWorld(this.shoulderL(s, 1)); }
  restHand(i) { const s = this.list[i]; s.group.updateMatrixWorld(true); return s.group.localToWorld(s.rig[1].rest.clone()); }
  // reacción a un evento del juego (por ejemplo, sumar puntos)
  /** Reacción rápida: un emoji que sube y se desvanece sobre la cabeza del personaje. */
  emote(i, emoji) {
    const s = this.list[i]; if (!s) return;
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); g.font = '96px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(emoji, 64, 70);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false }));
    sp.renderOrder = 10; sp.scale.set(5, 5, 1); sp.position.set((Math.random() - 0.5) * 2, 27, 2.4);
    s.group.add(sp);
    const t0 = performance.now();
    const step = now => {
      const u = (now - t0) / 2400;
      if (u >= 1) { s.group.remove(sp); sp.material.map.dispose(); sp.material.dispose(); return; }
      sp.position.y = 27 + u * 6;
      const k = u < 0.15 ? u / 0.15 : 1; sp.scale.setScalar(5 * (0.5 + 0.5 * k));
      sp.material.opacity = u > 0.7 ? 1 - (u - 0.7) / 0.3 : 1;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    this.react(i, 'cheer');
  }
  react(i, kind) {
    const s = this.list[i]; if (!s) return;
    s.act = { kind, t: 0, dur: kind === 'cheer' ? 2.2 : 1.6, side: 1 };
    this.list.forEach((o, j) => { if (j !== i && (!o.act || o.act.kind === 'look' || o.act.kind === 'drum')) o.act = { kind: 'look', t: 0, dur: 2, at: j, target: i }; });
  }
  // dónde está otra persona (o el tablero), en coordenadas locales de este personaje
  localYawPitch(ch, worldPos) {
    const p = ch.group.worldToLocal(worldPos.clone());
    const hp = new THREE.Vector3(0, 14, 2.4);
    const d = p.sub(hp);
    return [Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z))];
  }
  update(dt, time, camera, cur, viewer, boardPos) {
    const k = Math.min(1, dt * 6);
    this.list.forEach((s, i) => {
      const active = i === cur;
      // elegir un gesto de vez en cuando
      s.nextAct -= dt;
      if (!s.act && s.nextAct <= 0) {
        const kind = active ? (Math.random() < 0.5 ? 'chin' : 'look') : IDLE[Math.floor(Math.random() * IDLE.length)];
        const target = kind === 'look' ? (Math.random() < 0.4 ? -1 : Math.floor(Math.random() * this.list.length)) : 0;
        s.act = { kind, t: 0, dur: { look: 2.4, scratch: 2.4, chin: 3.2, drum: 2.2, wave: 1.8, stretch: 2.4 }[kind], side: Math.random() < 0.5 ? -1 : 1, target: target === i ? -1 : target };
        s.nextAct = 4 + Math.random() * 7;
      }
      const act = s.act;
      let u = 0;
      if (act) { act.t += dt; u = Math.min(1, act.t / act.dur); if (u >= 1) s.act = null; }
      const env = act ? Math.min(1, Math.min(u, 1 - u) * 6) : 0; // entra y sale suave
      // torso: respira y se inclina si es su turno
      s.torso.rotation.x += ((active ? -0.12 : 0) - s.torso.rotation.x) * Math.min(1, dt * 3);
      s.torso.scale.y = 1 + Math.sin(time * 1.6 + s.phase) * 0.008;
      // cabeza
      let yaw = Math.sin(time * 0.35 + s.phase) * 0.12, pitch = active ? 0.3 : Math.sin(time * 0.3 + s.phase) * 0.05, tilt = 0;
      let mood = 'calm';
      if (act) {
        if (act.kind === 'look') {
          const tgt = act.target >= 0 && this.list[act.target] ? this.list[act.target].group.localToWorld(new THREE.Vector3(0, 14, 2.4)) : boardPos;
          const [y, p] = this.localYawPitch(s, tgt);
          yaw += (Math.max(-1.1, Math.min(1.1, y)) - yaw) * env; pitch += (-p * 0.8 - pitch) * env;
          mood = act.target >= 0 ? 'curious' : 'calm';
        } else if (act.kind === 'scratch') { tilt = -act.side * 0.25 * env; pitch -= 0.1 * env; mood = 'puzzled'; }
        else if (act.kind === 'chin') { pitch += 0.2 * env; tilt = act.side * 0.1 * env; mood = 'think'; }
        else if (act.kind === 'wave') { mood = 'happy'; yaw += Math.sin(time * 2) * 0.1; }
        else if (act.kind === 'stretch') { pitch -= 0.35 * env; mood = 'yawn'; }
        else if (act.kind === 'cheer') { pitch -= 0.25 * env + Math.sin(time * 12) * 0.05 * env; mood = 'laugh'; }
        else if (act.kind === 'sad') { pitch += 0.3 * env; mood = 'sad'; }
      }
      s.yaw += (yaw - s.yaw) * k; s.pitch += (pitch - s.pitch) * k; s.tilt += (tilt - s.tilt) * k;
      s.headPivot.rotation.set(s.pitch, s.yaw, s.tilt, 'YXZ');
      // ojos: miran hacia donde gira la cabeza y parpadean
      s.nextBlink -= dt;
      if (s.nextBlink <= 0) { s.blink = 0.14; s.nextBlink = 2 + Math.random() * 4; }
      s.blink = Math.max(0, s.blink - dt);
      const lid = s.blink > 0 ? 0.1 : mood === 'think' ? 0.7 : mood === 'laugh' ? 0.45 : 1;
      s.look.x += (Math.max(-0.16, Math.min(0.16, (yaw - s.yaw) * 0.6 + (act?.kind === 'look' ? -Math.sign(s.yaw) * 0.05 : 0))) - s.look.x) * k;
      for (const e of s.face.eyes) e.scale.y += (lid - e.scale.y) * Math.min(1, dt * 25);
      for (const p of s.face.pupils) { p.position.x = s.look.x; p.position.y = mood === 'think' ? 0.12 : mood === 'sad' ? -0.08 : 0; }
      // cejas y boca según el ánimo
      const browY = { curious: 0.3, puzzled: 0.2, think: -0.1, laugh: 0.25, yawn: 0.25, sad: 0, happy: 0.15, calm: 0 }[mood];
      const browR = { puzzled: 0.25, think: -0.18, sad: 0.3, curious: 0, laugh: 0, yawn: 0, happy: 0, calm: 0 }[mood];
      s.face.brows.forEach((b, j) => { const sx = j ? 1 : -1; b.position.y += (1.35 + browY - b.position.y) * k; b.rotation.z += (sx * browR - b.rotation.z) * k; });
      const openMouth = mood === 'laugh' || mood === 'yawn';
      s.face.open.visible = openMouth; s.face.smile.visible = !openMouth;
      s.face.open.scale.y = mood === 'yawn' ? 1.1 + Math.sin(time * 3) * 0.1 : 0.75 + Math.abs(Math.sin(time * 14)) * 0.25;
      s.face.smile.rotation.z = mood === 'sad' ? 0 : Math.PI;
      s.face.smile.position.y = mood === 'sad' ? -0.3 : 0;
      s.face.smile.scale.x = mood === 'think' ? 0.6 : 1;
      // brazos: cada mano tiene un objetivo según el gesto; el codo lo resuelve la IK
      s.group.updateMatrixWorld(true);
      const headL = s.group.worldToLocal(s.head.getWorldPosition(_tmp2).clone());
      for (const side of [-1, 1]) {
        const R = s.rig[side];
        if (!R.grp.visible) continue; // la mano derecha está llevando una ficha
        const S = this.shoulderL(s, side);
        let T = R.rest.clone(), F = new THREE.Vector3(-side * 0.15, -0.2, -1);
        const mine = act && (act.side === side || act.kind === 'stretch' || act.kind === 'cheer');
        if (act && mine) {
          if (act.kind === 'scratch') { T = headL.clone().add(new THREE.Vector3(side * 2.5 + Math.sin(time * 16) * 0.25, 2.3 + Math.cos(time * 16) * 0.25, 0.4)); F.set(-side * 0.7, 0.6, -0.1); }
          else if (act.kind === 'chin') { T = headL.clone().add(new THREE.Vector3(side * 0.5, -3.4, -2.6)); F.set(-side * 0.25, 0.8, -0.35); }
          else if (act.kind === 'wave') { T = S.clone().add(new THREE.Vector3(side * (3 + Math.sin(time * 9) * 1.2), 7.5, -2.5)); F.set(side * 0.1, 1, -0.25); }
          else if (act.kind === 'stretch' || act.kind === 'cheer') { const b = act.kind === 'cheer' ? Math.abs(Math.sin(time * 9)) * 1.2 : 0; T = S.clone().add(new THREE.Vector3(side * 2.2, 10.5 + b, act.kind === 'cheer' ? -1.5 : 0.5)); F.set(side * 0.1, 1, 0); }
          else if (act.kind === 'drum') { T.y += Math.max(0, Math.sin(time * 15 + side)) * 0.45; T.z -= 0.3; }
          T.lerp(R.rest, 1 - env);
        }
        R.T.lerp(T, k); R.F.lerp(F.normalize(), k);
        const W = solveArm(S, R.T, L1, L2, new THREE.Vector3(side * 1, -0.5, 0.7), R.elbow);
        R.pad.position.copy(S);
        segment(R.upper, S, R.elbow); R.elbowBall.position.copy(R.elbow);
        segment(R.fore, R.elbow, W);
        R.cuff.position.copy(W); R.cuff.lookAt(s.group.localToWorld(R.elbow.clone()));
        R.hand.position.copy(W).addScaledVector(W.clone().sub(R.elbow).normalize(), 0.6);
        // lookAt trabaja en coordenadas del mundo
        if (Math.abs(R.F.y) > 0.8) R.hand.up.copy(s.group.localToWorld(new THREE.Vector3(0, 0, -1))).sub(s.group.position).normalize();
        else R.hand.up.set(0, 1, 0);
        R.hand.lookAt(s.group.localToWorld(_tmp.copy(R.hand.position).add(R.F)));
      }
      s.label.material.opacity = active ? 1 : 0.55;
      if (i === viewer) {
        const d = Math.hypot(camera.position.x - s.group.position.x, camera.position.z - s.group.position.z);
        s.group.visible = d > 26 || camera.position.y > 40;
        s.label.visible = false;
      } else s.label.visible = true;
    });
  }
}

// ---------- manos que colocan fichas y seguidores ----------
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
    obj.updateMatrixWorld(true);
    (this.queues[pl] ||= []).push({ obj, target: target.clone(), kind, onLand, t: 0, landed: false, finalPos: obj.position.clone(), finalQuat: obj.quaternion.clone(), finalWorldY: obj.getWorldPosition(new THREE.Vector3()).y });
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
          // la mano se mueve en el mundo; la pieza puede estar dentro del tablero (que tiene otra escala)
          const wp = p.clone().add(new THREE.Vector3(0, (a.kind === 'tile' ? -0.95 : -1.35) + a.finalWorldY, 0));
          a.obj.position.copy(a.obj.parent.worldToLocal(wp));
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
