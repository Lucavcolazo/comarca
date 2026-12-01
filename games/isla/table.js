// games/isla/table.js — lo que hay en la mesa alrededor de la isla: las 5 pilas de recursos (la reserva, que se
// achica y crece de verdad), el mazo de cartas de desarrollo boca abajo, las cartas de Ejército más grande y
// Ruta comercial más larga, y la carta de costos frente a cada jugador. Las cartas vuelan entre la mesa y los
// jugadores cuando se cobra, se paga, se comercia o se roba.
import * as W from './world.js?v=3';
import * as R from './rules.js?v=3';
import { TABLE_R } from '../../core/hall.js?v=10';
const { THREE, scene, seats } = W;

const CW = 1.75, CH = 2.5, CT = 0.016; // carta: ancho, largo, grosor
const EM = W.RES_EMOJI;
const RES_COL = { madera: ['#3f7a3a', '#1f4a22'], ladrillo: ['#c0603a', '#7a2f1c'], lana: ['#9ccf6a', '#5a8c34'], trigo: ['#e8c04f', '#a87a18'], piedra: ['#8a919a', '#4a5058'] };
const emojiFont = px => `${px}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;

function cardTex(paint) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 368;
  const g = c.getContext('2d');
  g.fillStyle = '#f4ead2'; roundRect(g, 0, 0, 256, 368, 22); g.fill();
  paint(g, 256, 368);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function title(g, W0, y, text, size = 26, color = '#2a1d12') { g.fillStyle = color; g.font = `700 ${size}px Cinzel, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, W0 / 2, y); }
const FACE = {};
export function resFace(r) {
  return (FACE[r] ||= cardTex((g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, RES_COL[r][0]); gr.addColorStop(1, RES_COL[r][1]);
    g.fillStyle = gr; roundRect(g, 12, 12, w - 24, h - 24, 16); g.fill();
    g.font = emojiFont(120); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(EM[r], w / 2, h / 2 - 20);
    title(g, w, h - 62, R.RES_NAME[r], 30, '#fff');
  }));
}
export const devBack = cardTex((g, w, h) => {
  const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#5b3d8f'); gr.addColorStop(1, '#2e1d52');
  g.fillStyle = gr; roundRect(g, 12, 12, w - 24, h - 24, 16); g.fill();
  g.strokeStyle = '#e9c46a'; g.lineWidth = 6; roundRect(g, 30, 30, w - 60, h - 60, 12); g.stroke();
  g.font = emojiFont(90); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('📜', w / 2, h / 2 - 10);
  title(g, w, h - 70, 'Desarrollo', 24, '#f3e9d2');
});
export const resBack = cardTex((g, w, h) => {
  g.fillStyle = '#6b4a2c'; roundRect(g, 12, 12, w - 24, h - 24, 16); g.fill();
  g.strokeStyle = '#e9c46a'; g.lineWidth = 5; roundRect(g, 28, 28, w - 56, h - 56, 12); g.stroke();
  title(g, w, h / 2, 'La Isla', 34, '#e9c46a');
});
const specialFace = (emoji, name, sub) => cardTex((g, w, h) => {
  g.fillStyle = '#e9d8ab'; roundRect(g, 12, 12, w - 24, h - 24, 16); g.fill();
  g.strokeStyle = '#a8812c'; g.lineWidth = 6; roundRect(g, 22, 22, w - 44, h - 44, 12); g.stroke();
  g.font = emojiFont(96); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(emoji, w / 2, 120);
  g.fillStyle = '#2a1d12'; g.font = '700 22px Cinzel, serif';
  name.split('\n').forEach((l, i) => g.fillText(l, w / 2, 215 + i * 28));
  g.font = '700 46px Cinzel, serif'; g.fillStyle = '#b3261e'; g.fillText('+2', w / 2, 300);
  g.font = '600 15px "Alegreya Sans", sans-serif'; g.fillStyle = '#5a4630'; g.fillText(sub, w / 2, 334);
});
export const armyFace = specialFace('⚔️', 'Ejército\nmás grande', '3 caballeros o más');
export const roadFace = specialFace('🛤️', 'Ruta comercial\nmás larga', '5 caminos seguidos o más');
export const costFace = cardTex((g, w, h) => {
  g.fillStyle = '#efe2c0'; roundRect(g, 10, 10, w - 20, h - 20, 16); g.fill();
  title(g, w, 42, 'Costos', 26);
  const rows = [['🛤️', 'Camino', 'road'], ['🏠', 'Pueblo', 'settlement'], ['🏰', 'Ciudad', 'city'], ['📜', 'Carta', 'dev']];
  rows.forEach(([e, n, k], i) => {
    const y = 95 + i * 70;
    g.font = emojiFont(34); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(e, 22, y);
    g.fillStyle = '#2a1d12'; g.font = '700 18px "Alegreya Sans", sans-serif'; g.fillText(n, 66, y - 14);
    g.font = emojiFont(22); g.fillText(Object.entries(R.COST[k]).map(([r, c]) => EM[r].repeat(c)).join(''), 66, y + 14);
  });
});

const backMat = new THREE.MeshStandardMaterial({ map: resBack, roughness: 0.7 });
const edgeMat = new THREE.MeshStandardMaterial({ color: '#efe4c8', roughness: 0.8 });
const cardGeo = new THREE.BoxGeometry(CW, CT, CH);
const matFor = (face, back = backMat) => [edgeMat, edgeMat, new THREE.MeshStandardMaterial({ map: face, roughness: 0.6 }), back, edgeMat, edgeMat];
export function cardMesh(face, back) { const m = new THREE.Mesh(cardGeo, matFor(face, back)); m.castShadow = true; m.receiveShadow = true; return m; }

// ---------- lugares de la mesa ----------
const group = new THREE.Group(); scene.add(group);
let layout = null; // dónde está cada cosa (cambia con el tamaño de la isla y la cantidad de jugadores)
const piles = {}, extras = {};
function places(n) {
  const h = W.getIslandHalf();
  const sx = Math.min(TABLE_R.x - 2.2, h.x + 1.9);
  const P = {};
  // reserva a la derecha (vista desde el asiento 0), mazo y premios a la izquierda
  R.RES.forEach((r, i) => { P[r] = new THREE.Vector3(sx, 0, (i - 2) * 2.05); });
  P.dev = new THREE.Vector3(-sx, 0, -2.4); P.army = new THREE.Vector3(-sx, 0, 0.3); P.longest = new THREE.Vector3(-sx, 0, 3.0);
  return P;
}
/** Frente a cada jugador, en el borde de la mesa: ahí van su carta de costos y sus premios. */
export function seatSpot(i, n, side = 0) {
  const d = seats.viewOffset(i, n, 1, 0).normalize(), r = new THREE.Vector3(-d.z, 0, d.x);
  const a = Math.atan2(d.x, d.z), rad = 1 / Math.hypot(Math.sin(a) / (TABLE_R.x - 1.6), Math.cos(a) / (TABLE_R.z - 1.6));
  return d.multiplyScalar(rad).addScaledVector(r, side * 1.4);
}
const seatYaw = (i, n) => { const d = seats.viewOffset(i, n, 1, 0); return Math.atan2(d.x, d.z); };

/** Arma la mesa (sin animación, o con `intro` para que todo llegue de a poco). */
export function setupTable(st, intro = false) {
  group.clear(); for (const k in piles) delete piles[k]; for (const k in extras) delete extras[k];
  const n = st.players.length;
  layout = places(n);
  R.RES.forEach(r => {
    const m = cardMesh(resFace(r)); m.userData.r = r; piles[r] = m; group.add(m);
    m.position.copy(layout[r]); m.rotation.y = Math.PI / 2;
  });
  extras.dev = cardMesh(devBack, new THREE.MeshStandardMaterial({ map: devBack })); extras.dev.rotation.set(Math.PI, Math.PI / 2, 0);
  extras.army = cardMesh(armyFace); extras.longest = cardMesh(roadFace);
  for (const k of ['dev', 'army', 'longest']) group.add(extras[k]);
  extras.costs = st.players.map((p, i) => { const c = cardMesh(costFace); c.position.copy(seatSpot(i, n)); c.position.y = CT / 2; c.rotation.y = seatYaw(i, n) + Math.PI; group.add(c); return c; });
  update(st, true);
  if (intro) introAnim = { t: 0, n };
}
// alto de cada pila según lo que queda (sin animar)
export function update(st, instant = false) {
  if (!layout) return;
  const L = st.layout === 'grande' ? 24 : 19;
  R.RES.forEach(r => { const m = piles[r]; const k = st.bank[r]; m.visible = k > 0; m.scale.y = Math.max(1, k); m.position.y = (CT * Math.max(1, k)) / 2; m.userData.goal = k; m.userData.full = L; });
  const d = st.devDeck.length; extras.dev.visible = d > 0; extras.dev.scale.y = Math.max(1, d); extras.dev.position.copy(layout.dev).setY((CT * Math.max(1, d)) / 2);
  const n = st.players.length;
  for (const [k, holder] of [['army', st.army?.pl], ['longest', st.longest?.pl]]) {
    const goal = holder == null ? layout[k].clone() : seatSpot(holder, n, k === 'army' ? -1 : 1);
    goal.y = CT / 2 + 0.002;
    const m = extras[k], yaw = holder == null ? Math.PI / 2 : seatYaw(holder, n) + Math.PI;
    if (instant || !m.userData.goal) { m.position.copy(goal); m.rotation.y = yaw; }
    else if (m.userData.goal.distanceTo(goal) > 0.01) slide(m, goal, yaw);
    m.userData.goal = goal;
  }
}
const slides = [];
function slide(m, to, yaw) { slides.push({ m, from: m.position.clone(), to: to.clone(), y0: m.rotation.y, y1: yaw, t: 0 }); }

// ---------- cartas volando ----------
const flights = [];
/**
 * Manda `count` cartas de un lugar a otro, una atrás de otra.
 * from/to: 'bank:<recurso>' | 'deck' | 'seat:<i>'.
 */
export function fly(st, from, to, face, count = 1, delay = 0, hidden = false) {
  if (!layout) return;
  const n = st.players.length;
  const pos = (w, k) => {
    if (w.startsWith('bank:')) return layout[w.slice(5)].clone().setY(0.3);
    if (w === 'deck') return layout.dev.clone().setY(0.4);
    const i = +w.slice(5); return seatSpot(i, n, 0).multiplyScalar(1.08).setY(1.2 + k * 0.02);
  };
  for (let k = 0; k < count; k++) {
    const m = cardMesh(hidden ? resBack : face, hidden ? undefined : backMat);
    if (hidden) m.material[2] = new THREE.MeshStandardMaterial({ map: face === devBack ? devBack : resBack });
    m.visible = false; group.add(m);
    flights.push({ m, a: pos(from, k), b: pos(to, k), t: -(delay + k * 0.12), dur: 0.75 + Math.random() * 0.1, spin: (Math.random() - 0.5) * 2 });
  }
}
let introAnim = null;
export const introBusy = () => !!introAnim;
export function animate(dt, time) {
  for (let i = flights.length - 1; i >= 0; i--) {
    const f = flights[i]; f.t += dt;
    if (f.t < 0) continue;
    const u = Math.min(1, f.t / f.dur), e = u * u * (3 - 2 * u);
    f.m.visible = true;
    f.m.position.lerpVectors(f.a, f.b, e); f.m.position.y += Math.sin(u * Math.PI) * 3;
    f.m.rotation.set(Math.sin(u * Math.PI) * 0.6, f.spin * u * Math.PI, Math.sin(u * Math.PI * 2) * 0.2);
    if (u >= 1) { group.remove(f.m); flights.splice(i, 1); }
  }
  for (let i = slides.length - 1; i >= 0; i--) {
    const s = slides[i]; s.t += dt / 1.1;
    const u = Math.min(1, s.t), e = u * u * (3 - 2 * u);
    s.m.position.lerpVectors(s.from, s.to, e); s.m.position.y += Math.sin(u * Math.PI) * 2.5;
    s.m.rotation.y = s.y0 + (s.y1 - s.y0) * e;
    if (u >= 1) slides.splice(i, 1);
  }
  if (introAnim) {
    // la mesa se arma: primero las cartas de costos a cada jugador, después pilas, mazo y premios caen a su lugar
    introAnim.t += dt;
    const t = introAnim.t - TABLE_DELAY;
    const drop = (m, start, y0) => { const u = Math.max(0, Math.min(1, (t - start) / 0.55)); m.visible = u > 0; m.position.y = y0 + (1 - u * u) * 6; m.rotation.z = (1 - u) * 1.2; };
    extras.costs.forEach((c, i) => drop(c, i * 0.25, CT / 2));
    const t0 = extras.costs.length * 0.25 + 0.4;
    R.RES.forEach((r, i) => drop(piles[r], t0 + i * 0.22, piles[r].scale.y * CT / 2));
    drop(extras.dev, t0 + 1.3, extras.dev.scale.y * CT / 2);
    drop(extras.army, t0 + 1.6, CT / 2); drop(extras.longest, t0 + 1.8, CT / 2);
    if (t > t0 + 2.5) { introAnim = null; for (const m of [...Object.values(piles), extras.dev, extras.army, extras.longest, ...extras.costs]) { m.visible = true; m.rotation.z = 0; } }
  }
}
/** ¿Hay algo de la mesa (pilas, mazo, premios, cartas de costos) cerca de este punto? Para que los dados no caigan encima. */
export function occupied(p, r = 2.2) {
  return group.children.some(m => m.visible && Math.hypot(m.position.x - p.x, m.position.z - p.z) < r);
}
export let TABLE_DELAY = 0;
export function setIntroDelay(s) { TABLE_DELAY = s; }
