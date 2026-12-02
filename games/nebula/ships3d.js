// games/nebula/ships3d.js — las naves en 3D, hechas con geometría (sin modelos descargados): casco de metal, franjas del color del
// jugador y toberas que brillan apenas. También los neutrales: los Antiguos (cristales orgánicos), el Guardián y la defensa del Núcleo.
// Medidas en unidades del tablero (un hexágono mide ~1,9 de ancho). La nariz de cada nave apunta a +z.
import * as THREE from 'three';
import { loaded, instance, animate } from '../../core/env/models.js';

// Modelos descargados (Quaternius, Ultimate Space Kit, CC0). Si todavía no cargaron (o fallaron), se usa la versión de geometría.
const M = n => `./assets/nebula/models/${n}.glb`;
export const MODEL_URLS = { interceptor: M('spaceship'), cruiser: M('spaceship-jqfed124pq'), dreadnought: M('spaceship-u105myhlhu'), ancient: M('enemy_flying'), guardian: M('enemy_large'), ancientHome: M('enemy_flying') };
const SIZE = { interceptor: 0.36, cruiser: 0.5, dreadnought: 0.6, ancient: 0.36, guardian: 0.55, ancientHome: 0.6 };
const IDLE = { ancient: 'Flying_Idle', guardian: 'Idle', ancientHome: 'Flying_Idle' };
const NPC_TINT = { ancient: '#b8323f', ancientHome: '#c9a227' };
function fromModel(kind, color) {
  const m = loaded(MODEL_URLS[kind]); if (!m) return null;
  const g = instance(m, { size: SIZE[kind], color, mix: color ? 0.62 : 0, center: true }), w = new THREE.Group(); w.add(g);
  if (m.animations.length) { const an = animate(g, m); an.play(IDLE[kind] || 'Idle'); w.userData.anim = an; }
  return w;
}

const cache = new Map();
const mat = (k, f) => (cache.has(k) ? cache.get(k) : (cache.set(k, f()), cache.get(k)));
const hullMat = () => mat('hull', () => new THREE.MeshStandardMaterial({ color: '#b9c1cc', metalness: 0.85, roughness: 0.32 }));
const darkMat = () => mat('dark', () => new THREE.MeshStandardMaterial({ color: '#363d48', metalness: 0.7, roughness: 0.45 }));
const glassMat = () => mat('glass', () => new THREE.MeshStandardMaterial({ color: '#16303f', metalness: 0.9, roughness: 0.08, emissive: '#0c2a38', emissiveIntensity: 0.5 }));
const accentMat = c => mat('acc' + c, () => new THREE.MeshStandardMaterial({ color: c, metalness: 0.5, roughness: 0.38, emissive: c, emissiveIntensity: 0.12 }));
const engineMat = () => mat('eng', () => new THREE.MeshBasicMaterial({ color: new THREE.Color('#9fd6ff').multiplyScalar(1.15) }));

function part(g, geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; g.add(o); return o; }
/** Un ala: triángulo extruido (del lado `side` = ±1). */
function wing(len, span, thick, side) {
  const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(side * span, -len * 0.55); s.lineTo(side * span * 0.85, -len * 0.75); s.lineTo(0, -len * 0.6); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false }); g.rotateX(Math.PI / 2); g.translate(0, thick / 2, len * 0.2); return g;
}
function engine(g, x, y, z, r) { part(g, new THREE.CylinderGeometry(r, r * 1.2, r * 1.6, 10), darkMat(), x, y, z, Math.PI / 2); part(g, new THREE.CircleGeometry(r * 0.85, 12), engineMat(), x, y, z - r * 0.82, 0, Math.PI); }

const builders = {
  interceptor(c) {
    const g = new THREE.Group();
    part(g, new THREE.ConeGeometry(0.045, 0.26, 8), hullMat(), 0, 0, 0.02, Math.PI / 2);
    part(g, new THREE.SphereGeometry(0.03, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), glassMat(), 0, 0.025, 0.03, -0.3);
    for (const sd of [-1, 1]) part(g, wing(0.24, 0.13, 0.008, sd), accentMat(c));
    engine(g, 0, 0, -0.12, 0.025);
    return g;
  },
  cruiser(c) {
    const g = new THREE.Group();
    part(g, new THREE.CapsuleGeometry(0.055, 0.26, 6, 12), hullMat(), 0, 0, 0, Math.PI / 2);
    part(g, new THREE.ConeGeometry(0.055, 0.1, 12), hullMat(), 0, 0, 0.24, Math.PI / 2);
    part(g, new THREE.BoxGeometry(0.05, 0.035, 0.08), glassMat(), 0, 0.06, 0.06);
    for (const sd of [-1, 1]) {
      part(g, new THREE.CylinderGeometry(0.028, 0.028, 0.2, 10), accentMat(c), sd * 0.1, -0.01, -0.03, Math.PI / 2);
      part(g, new THREE.BoxGeometry(0.06, 0.012, 0.09), darkMat(), sd * 0.065, -0.01, -0.03);
      engine(g, sd * 0.1, -0.01, -0.15, 0.022);
    }
    engine(g, 0, 0, -0.2, 0.03);
    return g;
  },
  dreadnought(c) {
    const g = new THREE.Group();
    part(g, new THREE.BoxGeometry(0.18, 0.1, 0.46), hullMat(), 0, 0, 0);
    const nose = new THREE.ConeGeometry(0.13, 0.18, 4); nose.rotateY(Math.PI / 4); part(g, nose, hullMat(), 0, 0, 0.32, Math.PI / 2);
    part(g, new THREE.BoxGeometry(0.07, 0.08, 0.14), darkMat(), 0, 0.09, -0.06);
    part(g, new THREE.BoxGeometry(0.05, 0.025, 0.04), glassMat(), 0, 0.13, -0.02);
    for (const sd of [-1, 1]) { part(g, new THREE.BoxGeometry(0.012, 0.06, 0.38), accentMat(c), sd * 0.096, 0, 0.02); part(g, new THREE.BoxGeometry(0.06, 0.03, 0.18), darkMat(), sd * 0.12, -0.03, -0.1); }
    for (const x of [-0.06, 0, 0.06]) engine(g, x, 0, -0.25, 0.03);
    // torretas
    for (const z of [0.12, -0.02]) { part(g, new THREE.CylinderGeometry(0.025, 0.03, 0.02, 10), darkMat(), 0, 0.06, z); part(g, new THREE.CylinderGeometry(0.006, 0.006, 0.07, 6), darkMat(), 0, 0.07, z + 0.035, Math.PI / 2); }
    return g;
  },
  starbase(c) {
    const g = new THREE.Group();
    part(g, new THREE.TorusGeometry(0.17, 0.025, 10, 40), hullMat(), 0, 0, 0, Math.PI / 2);
    part(g, new THREE.SphereGeometry(0.065, 16, 12), darkMat());
    part(g, new THREE.CylinderGeometry(0.02, 0.02, 0.2, 8), hullMat(), 0, 0, 0);
    for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; part(g, new THREE.BoxGeometry(0.17, 0.012, 0.012), darkMat(), Math.cos(a) * 0.085, 0, Math.sin(a) * 0.085, 0, -a); }
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; part(g, new THREE.BoxGeometry(0.03, 0.03, 0.03), accentMat(c), Math.cos(a) * 0.17, 0.025, Math.sin(a) * 0.17); }
    g.userData.spin = true;
    return g;
  },
};
const npcBuilders = {
  ancient() {
    const g = new THREE.Group(), m = mat('anc', () => new THREE.MeshStandardMaterial({ color: '#6b2f3a', metalness: 0.3, roughness: 0.35, emissive: '#5a0f1f', emissiveIntensity: 0.5 }));
    part(g, new THREE.DodecahedronGeometry(0.07, 0), m);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; part(g, new THREE.ConeGeometry(0.018, 0.11, 5), m, Math.cos(a) * 0.07, 0, Math.sin(a) * 0.07, 0, 0, Math.PI / 2).lookAt(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(2)); }
    part(g, new THREE.SphereGeometry(0.03, 12, 8), mat('ancEye', () => new THREE.MeshBasicMaterial({ color: '#ff6b7a' })), 0, 0, 0.06);
    g.userData.spin = true; return g;
  },
  guardian() {
    const g = new THREE.Group(), m = mat('guard', () => new THREE.MeshStandardMaterial({ color: '#4a3b2c', metalness: 0.8, roughness: 0.3, emissive: '#5a2a0a', emissiveIntensity: 0.35 }));
    part(g, new THREE.IcosahedronGeometry(0.15, 0), m);
    part(g, new THREE.TorusGeometry(0.24, 0.018, 8, 40), darkMat(), 0, 0, 0, Math.PI / 2 - 0.3);
    part(g, new THREE.SphereGeometry(0.045, 12, 8), mat('guardEye', () => new THREE.MeshBasicMaterial({ color: '#ffb36b' })), 0, 0, 0.14);
    g.userData.spin = true; return g;
  },
  ancientHome() {
    const g = npcBuilders.ancient(); g.scale.setScalar(1.7);
    part(g, new THREE.TorusGeometry(0.14, 0.012, 8, 40), mat('ancHomeRing', () => new THREE.MeshStandardMaterial({ color: '#c9a227', metalness: 0.9, roughness: 0.3, emissive: '#5a4210', emissiveIntensity: 0.4 })), 0, 0, 0, Math.PI / 2);
    return g;
  },
  // la anomalía: un núcleo violeta con anillos que se cruzan
  anomaly() {
    const g = new THREE.Group();
    part(g, new THREE.IcosahedronGeometry(0.12, 1), mat('anomCore', () => new THREE.MeshStandardMaterial({ color: '#2a1440', metalness: 0.4, roughness: 0.2, emissive: '#7a3fd0', emissiveIntensity: 0.7 })));
    const ring = mat('anomRing', () => new THREE.MeshBasicMaterial({ color: new THREE.Color('#c9a0ff'), transparent: true, opacity: 0.75 }));
    for (let i = 0; i < 3; i++) part(g, new THREE.TorusGeometry(0.2 + i * 0.04, 0.008, 6, 48), ring, 0, 0, 0, i * 1.05, i * 0.7, 0);
    g.userData.spin = true; return g;
  },
  core() {
    const g = new THREE.Group();
    part(g, new THREE.SphereGeometry(0.2, 24, 16), hullMat());
    part(g, new THREE.TorusGeometry(0.36, 0.035, 10, 56), darkMat(), 0, 0, 0, Math.PI / 2);
    part(g, new THREE.TorusGeometry(0.3, 0.012, 8, 56), mat('coreRing', () => new THREE.MeshStandardMaterial({ color: '#c9d1dc', metalness: 0.9, roughness: 0.3, emissive: '#7a1f2f', emissiveIntensity: 0.6 })), 0, 0.03, 0, Math.PI / 2);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; part(g, new THREE.BoxGeometry(0.05, 0.05, 0.12), darkMat(), Math.cos(a) * 0.36, 0, Math.sin(a) * 0.36, 0, -a); }
    g.userData.spin = true; return g;
  },
};
const protos = new Map();
/** Una nave nueva (clonada de un prototipo por tipo y color: las geometrías se comparten). */
export function makeShip(type, color) {
  const mdl = fromModel(type, color); if (mdl) return mdl;
  const k = type + color;
  if (!protos.has(k)) protos.set(k, builders[type](color));
  const g = protos.get(k).clone(); g.userData = { ...protos.get(k).userData }; return g;
}
export function makeNpc(type) {
  const mdl = MODEL_URLS[type] && fromModel(type, NPC_TINT[type] || null); if (mdl) { mdl.userData.spin = false; return mdl; }
  if (!protos.has('npc' + type)) protos.set('npc' + type, npcBuilders[type]());
  const g = protos.get('npc' + type).clone(); g.userData = { ...protos.get('npc' + type).userData }; return g;
}
