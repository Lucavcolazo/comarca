// games/nebula/help.js — "Cómo se juega" Nébula: reglas con "fotos" de los mismos objetos 3D del juego (naves, neutrales,
// sectores), dibujos explicativos y algunas animaciones (una nave girando, una nave que cruza agujeros de gusano y una batalla).
import * as W from './world.js';
import * as D from './data.js';
import { makeShip, makeNpc } from './ships3d.js';
import { TRACKS } from './music.js';
const { THREE } = W;

// ───────── "fotos" de objetos 3D con un renderer chiquito aparte ─────────
let r2 = null, sc2 = null, cam2 = null;
function setup2() {
  if (r2) return;
  r2 = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r2.outputColorSpace = THREE.SRGBColorSpace; r2.toneMapping = THREE.ACESFilmicToneMapping; r2.toneMappingExposure = 1.05;
  sc2 = new THREE.Scene();
  sc2.add(new THREE.HemisphereLight(0xcfe8ff, 0x1a1030, 1.6));
  const d = new THREE.DirectionalLight(0xffffff, 2.4); d.position.set(2, 4, 3); sc2.add(d);
  const rim = new THREE.DirectionalLight(0x7af0ff, 1.2); rim.position.set(-3, 1, -2); sc2.add(rim);
  cam2 = new THREE.PerspectiveCamera(34, 1, 0.01, 50);
}
function shot(obj, { w = 200, h = 150, dist = 1.2, height = 0.55, look = 0, fov = 34, fit = 0 } = {}) {
  setup2();
  r2.setSize(w, h, false); cam2.aspect = w / h; cam2.fov = fov; cam2.updateProjectionMatrix();
  obj.updateMatrixWorld(true);
  if (fit) { // la cámara se aleja según el tamaño del objeto: todas las naves salen del mismo tamaño en la foto
    const box = new THREE.Box3().setFromObject(obj), c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3()).length() * fit;
    cam2.position.set(c.x + sz * 0.55, c.y + sz * 0.45, c.z + sz); cam2.lookAt(c);
  } else { cam2.position.set(dist * 0.6, height, dist); cam2.lookAt(0, look, 0); }
  sc2.add(obj); r2.render(sc2, cam2); sc2.remove(obj);
  return r2.domElement.toDataURL('image/png');
}
/** Un sector de muestra, armado con el mismo código del mapa. */
function sector(cell, colors) {
  const before = W.pickables.length, g = W.sectorMesh({ rot: 0, owner: null, pop: D.SECTOR[cell.t].sq.map(() => null), disc: null, def: null, npc: [], ships: [], orb: null, mono: null, ...cell }, colors);
  W.pickables.length = before; // (no es parte del mapa: que no se pueda tocar)
  return g;
}

// ───────── dibujos explicativos (canvas, estilo holograma) ─────────
function diagram(w, h, paint) {
  const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2; const g = c.getContext('2d'); g.scale(2, 2);
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0b1a2c'); gr.addColorStop(1, '#060d18');
  g.fillStyle = gr; g.beginPath(); g.roundRect(0, 0, w, h, 12); g.fill();
  g.strokeStyle = 'rgba(122,240,255,.25)'; g.lineWidth = 1; g.stroke();
  paint(g, w, h); return c.toDataURL();
}
function txt(g, t, x, y, col = '#e6f6ff', size = 12, weight = 700) { g.fillStyle = col; g.font = `${weight} ${size}px "Exo 2", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y); }
function hexPath(g, cx, cy, r) { g.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k - Math.PI / 6; const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; k ? g.lineTo(x, y) : g.moveTo(x, y); } g.closePath(); }
function arrow(g, x1, y1, x2, y2, col = '#7af0ff') { g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); const a = Math.atan2(y2 - y1, x2 - x1); g.beginPath(); g.moveTo(x2, y2); g.lineTo(x2 - 8 * Math.cos(a - 0.4), y2 - 8 * Math.sin(a - 0.4)); g.lineTo(x2 - 8 * Math.cos(a + 0.4), y2 - 8 * Math.sin(a + 0.4)); g.fill(); }
// la ronda: acciones → combate → mantenimiento → producción → limpieza
const roundImg = () => diagram(560, 120, (g, w) => {
  const steps = [['🚀', 'Acciones', 'hasta que pasan'], ['⚔️', 'Combate', 'si hay enemigos'], ['🪙', 'Mantenimiento', 'pagás discos'], ['🏭', 'Producción', 'ciencia y metal'], ['🧹', 'Limpieza', 'vuelven discos']];
  const x = i => 56 + i * ((w - 112) / 4);
  steps.forEach(([e, t, s], i) => {
    g.fillStyle = 'rgba(122,240,255,.08)'; g.strokeStyle = 'rgba(122,240,255,.5)'; g.beginPath(); g.arc(x(i), 46, 24, 0, 7); g.fill(); g.stroke();
    txt(g, e, x(i), 47, '#fff', 20, 400); txt(g, t, x(i), 84, '#7af0ff', 12); txt(g, s, x(i), 102, '#8fb0c4', 10, 500);
    if (i < 4) arrow(g, x(i) + 28, 46, x(i + 1) - 30, 46);
  });
});
// mantenimiento: cuantos más discos afuera, más caro
const upkeepImg = () => diagram(360, 170, (g, w, h) => {
  const n = 14, bw = (w - 60) / n, max = D.UPKEEP[n - 1];
  for (let i = 0; i < n; i++) { const v = D.UPKEEP[i], bh = (v / max) * (h - 70); g.fillStyle = i < 6 ? '#06d6a0' : i < 10 ? '#ffd166' : '#ff7b54'; g.fillRect(36 + i * bw + 2, h - 34 - bh, bw - 4, bh); txt(g, String(v), 36 + i * bw + bw / 2, h - 40 - bh, '#e6f6ff', 9); txt(g, String(i), 36 + i * bw + bw / 2, h - 22, '#8fb0c4', 9, 500); }
  txt(g, 'discos afuera (sectores + acciones) →', w / 2, h - 8, '#8fb0c4', 10, 500); txt(g, 'créditos por ronda', 70, 14, '#7af0ff', 11);
});
// el dado del combate
const hitImg = () => diagram(360, 140, (g) => {
  const die = (x, y, v, col) => { g.fillStyle = col; g.beginPath(); g.roundRect(x - 16, y - 16, 32, 32, 7); g.fill(); txt(g, String(v), x, y + 1, '#10141c', 17); };
  die(30, 36, 4, '#ffd166'); txt(g, '+', 62, 36, '#e6f6ff', 16); txt(g, '🎯 2', 92, 36, '#7af0ff', 13); txt(g, '−', 124, 36, '#e6f6ff', 16); txt(g, '🛡 0', 154, 36, '#ff7b54', 13); txt(g, '= 6', 194, 36, '#06d6a0', 15);
  txt(g, '✔ pega (6 o más)', 284, 36, '#06d6a0', 12);
  g.strokeStyle = 'rgba(122,240,255,.15)'; g.beginPath(); g.moveTo(14, 72); g.lineTo(346, 72); g.stroke();
  die(30, 106, 6, '#ffd166'); txt(g, 'un 6 siempre pega', 110, 106, '#ffd166', 12);
  die(210, 106, 1, '#5a6b7a'); txt(g, 'un 1 siempre falla', 286, 106, '#8fb0c4', 12);
});
// agujeros de gusano: hace falta uno de cada lado
const wormImg = () => diagram(360, 150, (g, w) => {
  const pair = (cx, ok) => {
    for (const dx of [-38, 38]) { hexPath(g, cx + dx, 66, 36); g.fillStyle = 'rgba(18,48,73,.9)'; g.fill(); g.strokeStyle = 'rgba(122,240,255,.45)'; g.lineWidth = 1.5; g.stroke(); }
    const ring = (x, on) => { g.strokeStyle = on ? '#c9d1dc' : 'rgba(255,255,255,.12)'; g.lineWidth = 3; g.beginPath(); g.ellipse(x, 66, 4, 10, 0, 0, 7); g.stroke(); };
    ring(cx - 8, true); ring(cx + 8, ok);
    txt(g, ok ? '✔ conectados' : '✖ falta un agujero', cx, 128, ok ? '#06d6a0' : '#ff7b54', 12);
  };
  pair(95, true); pair(265, false);
});
// puntos por rama de tecnología
const branchImg = () => diagram(360, 110, (g, w) => {
  for (let n = 1; n <= 7; n++) { const x = 28 + (n - 1) * 46, on = n >= 4; g.fillStyle = on ? 'rgba(255,209,102,.18)' : 'rgba(122,240,255,.07)'; g.strokeStyle = on ? '#ffd166' : 'rgba(122,240,255,.4)'; g.beginPath(); g.roundRect(x - 18, 22, 36, 36, 6); g.fill(); g.stroke(); txt(g, String(n), x, 40, '#e6f6ff', 14); txt(g, D.BRANCH_VP[n] ? `${D.BRANCH_VP[n]}★` : '—', x, 76, on ? '#ffd166' : '#8fb0c4', 12); }
  txt(g, 'tecnologías en una rama → puntos al final', w / 2, 98, '#8fb0c4', 10, 500);
});
const mouseImg = () => diagram(330, 120, (g) => {
  const m = (x, label, btn) => {
    g.fillStyle = '#c9d6e3'; g.beginPath(); g.roundRect(x - 20, 16, 40, 58, 18); g.fill(); g.fillStyle = '#7af0ff';
    if (btn === 'l') { g.beginPath(); g.roundRect(x - 20, 16, 20, 26, [18, 0, 0, 0]); g.fill(); }
    if (btn === 'r') { g.beginPath(); g.roundRect(x, 16, 20, 26, [0, 18, 0, 0]); g.fill(); }
    if (btn === 'w') { g.fillRect(x - 3, 22, 6, 14); }
    txt(g, label, x, 96, '#e6f6ff', 11);
  };
  m(60, 'arrastrar: mover', 'l'); m(165, 'derecho: girar', 'r'); m(270, 'rueda: zoom', 'w');
});

// ───────── animaciones (SVG con movimiento) ─────────
// una nave que cruza dos agujeros de gusano y frena donde hay un enemigo
const moveAnim = () => {
  const hx = [70, 180, 290];
  const hex = (cx, cy, r) => Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 3 * k - Math.PI / 6; return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`; }).join(' ');
  return `<svg class="hanim" viewBox="0 0 360 150" role="img" aria-label="Una nave se mueve por agujeros de gusano y frena donde hay un enemigo">
    <defs><radialGradient id="wg"><stop offset="0" stop-color="#7af0ff" stop-opacity=".9"/><stop offset="1" stop-color="#7af0ff" stop-opacity="0"/></radialGradient></defs>
    <rect width="360" height="150" rx="12" fill="#07111e" stroke="rgba(122,240,255,.25)"/>
    ${hx.map((x, i) => `<polygon points="${hex(x, 70, 52)}" fill="rgba(18,48,73,.85)" stroke="${i === 0 ? '#4cc9f0' : 'rgba(122,240,255,.4)'}" stroke-width="${i === 0 ? 3 : 1.5}"/>`).join('')}
    ${[125, 235].map(x => `<ellipse cx="${x}" cy="70" rx="5" ry="13" fill="none" stroke="#c9d1dc" stroke-width="3"><animate attributeName="stroke" values="#c9d1dc;#7af0ff;#c9d1dc" dur="1.6s" repeatCount="indefinite"/></ellipse><circle cx="${x}" cy="70" r="16" fill="url(#wg)" opacity=".5"><animate attributeName="r" values="10;18;10" dur="1.6s" repeatCount="indefinite"/></circle>`).join('')}
    <g><circle cx="290" cy="70" r="11" fill="#6b2f3a" stroke="#ff6b7a" stroke-width="2"/><circle cx="290" cy="70" r="4" fill="#ff6b7a"/></g>
    <g><polygon points="0,-9 7,8 0,4 -7,8" fill="#e6f6ff" stroke="#4cc9f0" stroke-width="2" transform="rotate(90)"/>
      <animateMotion dur="4s" repeatCount="indefinite" keyPoints="0;0;0.5;0.5;0.92;0.92" keyTimes="0;0.15;0.4;0.55;0.8;1" calcMode="linear" path="M70,70 L180,70 L270,70"/></g>
    <text x="180" y="138" text-anchor="middle" fill="#8fb0c4" font-size="11" font-family="Exo 2, sans-serif">el motor dice cuántos pasos · donde hay enemigos se frena</text>
  </svg>`;
};
// una batalla: los dos lados tiran, los rayos pegan y una nave explota
const battleAnim = () => `<svg class="hanim" viewBox="0 0 360 150" role="img" aria-label="Batalla: dos flotas se disparan y una nave explota">
    <rect width="360" height="150" rx="12" fill="#07111e" stroke="rgba(122,240,255,.25)"/>
    <g transform="translate(70,70)"><polygon points="-12,-9 14,0 -12,9 -6,0" fill="#e6f6ff" stroke="#4cc9f0" stroke-width="2"/></g>
    <g transform="translate(60,40)"><polygon points="-9,-7 11,0 -9,7 -4,0" fill="#e6f6ff" stroke="#4cc9f0" stroke-width="2"/></g>
    <g transform="translate(290,70)"><g><polygon points="12,-9 -14,0 12,9 6,0" fill="#e6f6ff" stroke="#f72585" stroke-width="2"/><animate attributeName="opacity" values="1;1;0;0;1" keyTimes="0;.55;.6;.95;1" dur="3s" repeatCount="indefinite"/></g>
      <circle r="4" fill="#ffd2a0"><animate attributeName="r" values="0;0;26;0;0" keyTimes="0;.55;.7;.85;1" dur="3s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;0;.9;0;0" keyTimes="0;.55;.62;.85;1" dur="3s" repeatCount="indefinite"/></circle></g>
    <line x1="84" y1="70" x2="276" y2="70" stroke="#ff9f4a" stroke-width="3" stroke-linecap="round" opacity="0"><animate attributeName="opacity" values="0;0;1;0;0" keyTimes="0;.45;.5;.58;1" dur="3s" repeatCount="indefinite"/></line>
    <line x1="276" y1="66" x2="72" y2="44" stroke="#ffe08a" stroke-width="2" stroke-linecap="round" opacity="0"><animate attributeName="opacity" values="0;0;1;0;0" keyTimes="0;.18;.22;.3;1" dur="3s" repeatCount="indefinite"/></line>
    ${[['#ffe08a', 150, '3', '.1'], ['#ff9f4a', 190, '6', '.38']].map(([c, x, v, t]) => `<g transform="translate(${x},118)"><rect x="-13" y="-13" width="26" height="26" rx="5" fill="${c}"><animateTransform attributeName="transform" type="rotate" values="0;360;360" keyTimes="0;${t};1" dur="3s" repeatCount="indefinite"/></rect><text y="5" text-anchor="middle" font-size="15" font-weight="700" fill="#10141c" font-family="Exo 2, sans-serif">${v}</text></g>`).join('')}
    <text x="180" y="20" text-anchor="middle" fill="#8fb0c4" font-size="11" font-family="Exo 2, sans-serif">misiles primero · después tira primero la iniciativa más alta</text>
  </svg>`;

// ───────── una nave girando (3D de verdad), arriba de todo ─────────
let spinStop = null;
function spinner(canvas) {
  spinStop?.();
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
  const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(0xcfe8ff, 0x1a1030, 1.5)); const d = new THREE.DirectionalLight(0xffffff, 2.5); d.position.set(2, 3, 2); sc.add(d); const rim = new THREE.DirectionalLight(0x7af0ff, 1.4); rim.position.set(-2, 1, -2); sc.add(rim);
  const cam = new THREE.PerspectiveCamera(30, 2.4, 0.01, 50); cam.position.set(0, 0.45, 1.9); cam.lookAt(0, 0.05, 0);
  const g = new THREE.Group(); sc.add(g);
  const ships = [['dreadnought', '#4cc9f0', 0], ['cruiser', '#f72585', -0.55], ['interceptor', '#ffd166', 0.55]];
  for (const [t, c, x] of ships) { const m = makeShip(t, c); m.scale.setScalar(t === 'dreadnought' ? 1.25 : 1.1); m.position.x = x; m.userData.base = Math.random() * 6; g.add(m); }
  let raf = 0, t0 = performance.now();
  const loop = now => {
    if (!canvas.isConnected || canvas.closest('.hidden')) { stop(); return; }
    const t = (now - t0) / 1000, w = canvas.clientWidth || 480, h = canvas.clientHeight || 200;
    r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
    g.children.forEach((m, i) => { m.rotation.y = t * 0.6 + i; m.position.y = Math.sin(t * 1.4 + m.userData.base) * 0.04; });
    r.render(sc, cam); raf = requestAnimationFrame(loop);
  };
  const stop = () => { cancelAnimationFrame(raf); r.dispose(); spinStop = null; };
  spinStop = stop; raf = requestAnimationFrame(loop);
}

// ───────── las imágenes (se hacen una vez) ─────────
let cache = null;
function images() {
  if (cache) return cache;
  const I = {}, col = '#4cc9f0';
  for (const t of D.SHIP_TYPES) I[t] = shot(makeShip(t, col), { fit: 1.25 });
  for (const n of ['ancient', 'guardian', 'core', 'ancientHome', 'anomaly']) I[n] = shot(makeNpc(n), { fit: 1.25 });
  const colors = ['#4cc9f0', '#f72585', '#ffd166', '#06d6a0', '#ff7b54', '#b388ff'];
  const home = D.SECTOR[221];
  I.home = shot(sector({ t: 221, owner: 0, pop: home.sq.map(s => (!s.adv && s.r !== 'gris' ? { pl: 0, r: s.r } : null)), ships: [{ id: 1, pl: 0, type: 'interceptor' }] }, colors), { w: 240, h: 170, dist: 2.2, height: 2.0 });
  I.rich = shot(sector({ t: 101, disc: 0 }, colors), { w: 240, h: 170, dist: 2.2, height: 2.0 });
  I.ancientSec = shot(sector({ t: 102, npc: [{ type: 'ancient' }, { type: 'ancient' }] }, colors), { w: 240, h: 170, dist: 2.2, height: 2.0 });
  I.round = roundImg(); I.upkeep = upkeepImg(); I.hit = hitImg(); I.worm = wormImg(); I.branch = branchImg(); I.mouse = mouseImg();
  return (cache = I);
}

const SECTIONS = [['objetivo', 'Objetivo'], ['galaxia', 'La galaxia'], ['ronda', 'La ronda'], ['acciones', 'Acciones'], ['discos', 'Discos y créditos'], ['naves', 'Naves y planos'], ['combate', 'Combate'], ['neutrales', 'Neutrales'], ['tecno', 'Tecnología'], ['especies', 'Especies'], ['diplo', 'Diplomacia'], ['expansiones', 'Expansiones'], ['online', 'Online'], ['controles', 'Controles'], ['creditos', 'Créditos']];

export function rulesHTML(st) {
  const I = images(), img = (k, cls = '') => `<img class="hi ${cls}" src="${I[k]}" alt="">`;
  const exp = st?.exp || [], rounds = st?.rounds || 8;
  const spList = D.speciesFor(['especies']);
  return `
  <canvas class="hspin" id="helpSpin" aria-label="Naves girando"></canvas>
  <nav class="htoc">${SECTIONS.map(([id, t]) => `<a href="#h-${id}">${t}</a>`).join('')}</nav>

  <section id="h-objetivo"><h3>🎯 Objetivo</h3>
  <p>Al final de la ronda ${rounds} gana quien tenga <b>más puntos (★)</b>. Los puntos salen de:</p>
  <ul><li><b>Sectores</b> que controlás (cada uno vale 1 a 4, y +1 si tiene artefacto).</li><li><b>Reputación</b>: fichas que se ganan peleando (boca abajo hasta el final).</li><li><b>Descubrimientos</b> guardados (2 cada uno) y <b>monolitos</b> (3 cada uno).</li><li><b>Tecnología</b>: con 4, 5, 6 o 7 en una rama, 1, 2, 3 o 5 puntos.</li><li><b>Embajadores</b> (1 cada uno), lo de tu <b>especie</b> y, con expansiones, desarrollos y evolución. El <b>Traidor</b> resta 2.</li></ul>
  <p>Si hay empate, gana quien tiene más recursos guardados.</p></section>

  <section id="h-galaxia"><h3>🌌 La galaxia</h3>
  <p>El mapa son hexágonos (<b>sectores</b>) en anillos: el <b>Núcleo</b> en el centro, los mundos de origen en el anillo II y afuera lo que falta explorar. Los sectores se dan vuelta a medida que se explora.</p>
  <div class="hgrid"><figure>${img('home', 'sec')}<figcaption><b>Tu mundo de origen</b><br>Con tus primeros cubos de población y tu primera nave. Nunca se pierde por deudas.</figcaption></figure>
  <figure>${img('rich', 'sec')}<figcaption><b>Un sector del anillo I</b><br>Planetas (cada color, un recurso), el valor en ★ y, a veces, un 🎁 descubrimiento o un artefacto.</figcaption></figure>
  <figure>${img('ancientSec', 'sec')}<figcaption><b>Defendido por Antiguos</b><br>Para tomarlo hay que vencerlos con naves.</figcaption></figure></div>
  <div class="hrow">${img('worm', 'wide')}<p><b>Agujeros de gusano</b>: los anillos en los bordes. Dos sectores vecinos están conectados si los dos tienen agujero en ese lado. Al explorar, girás el sector nuevo para que conecte con lo tuyo.</p></div>
  <p><b>Planetas:</b> 🟫 metal, 🔷 ciencia, 🪙 créditos y ⚪ gris (cualquiera). Los que tienen un aro violeta son <b>avanzados</b>: hace falta su tecnología para poblarlos.</p></section>

  <section id="h-ronda"><h3>🔁 La ronda</h3>
  <div class="hrow">${img('round', 'full')}</div>
  <p>En la fase de acciones se juega <b>de a una acción por turno</b>, en ronda, hasta que todos pasan. El primero que pasa cobra 2 créditos y empieza la ronda siguiente.</p>
  <p><b>Después de pasar</b> te sigue tocando: podés <b>reaccionar</b> (construir, mejorar o mover una sola vez, con un disco) o seguir pasando.</p></section>

  <section id="h-acciones"><h3>🚀 Las acciones</h3>
  <p>Cada acción usa <b>un disco de influencia</b> (y cada disco afuera sube el mantenimiento). Dentro de una acción hacés varias "activaciones" según tu especie:</p>
  <div class="hacts">
    <div><b>🔭 Explorar</b><br>Das vuelta un sector al lado de lo tuyo. Lo podés tomar (con un disco), dejarlo libre o descartarlo.</div>
    <div><b>📡 Influir</b><br>Tomás sectores libres conectados (o donde tengas naves), o soltás uno. Además recuperás 2 naves colonia.</div>
    <div><b>🔬 Investigar</b><br>Comprás tecnología con 🔷 ciencia. Cada una de la misma rama abarata las siguientes.</div>
    <div><b>🛠 Mejorar</b><br>Cambiás piezas de los planos de tus naves (cañones, escudos, motores, energía…).</div>
    <div><b>🏗 Construir</b><br>Naves y estructuras con 🟫 metal, en tus sectores.</div>
    <div><b>🚀 Mover</b><br>Naves por agujeros de gusano, hasta lo que dé su motor.</div>
  </div>
  <div class="hrow">${moveAnim()}<p><b>Mover:</b> cada nave avanza tantos sectores como da su motor, pasando por agujeros de gusano. Donde hay enemigos (o neutrales) se tiene que frenar, y para irse de un sector con enemigos tienen que quedar trabadas tantas naves tuyas como enemigos haya.</p></div>
  <p><b>Gratis en tu turno:</b> 🛸 <b>Colonizar</b> (llevás cubos de población a planetas libres de tus sectores con tus naves colonia) y ⇄ <b>Cambiar</b> recursos (3 de uno por 1 de otro, según la especie).</p></section>

  <section id="h-discos"><h3>🪙 Discos y créditos</h3>
  <div class="hrow">${img('upkeep', 'wide')}<p>Al final de cada ronda cobrás los <b>créditos</b> que producís y pagás el <b>mantenimiento</b>: depende de cuántos discos tengas afuera (en sectores y en acciones). Crece cada vez más rápido: expandirse sin producir créditos te funde.</p></div>
  <p><b>Quiebra:</b> si no te alcanza, cambiás recursos por créditos o abandonás sectores hasta llegar a cero.</p>
  <p><b>Producción:</b> cada cubo que sacás de tu pista y ponés en un planeta deja a la vista un número más alto: eso producís por ronda.</p></section>

  <section id="h-naves"><h3>🛩️ Naves y planos</h3>
  <div class="hgrid">${D.SHIP_TYPES.map(t => `<figure>${img(t, 'ship')}<figcaption><b>${D.SHIPS[t].name}</b><br>${D.SHIPS[t].cost} 🟫 · ${D.SHIPS[t].slots} ranuras · hasta ${D.SHIPS[t].max}${D.SHIPS[t].static ? ' · no se mueve' : ''}</figcaption></figure>`).join('')}</div>
  <p>Cada tipo de nave tiene un <b>plano</b> con ranuras. Las piezas dan cañones (🟡 1 de daño, 🟠 2, 🔴 4), misiles, computadoras (🎯 para pegar), escudos (🛡), casco (❤), motores (movimiento e iniciativa) y fuentes de energía. <b>La energía no puede quedar negativa</b> y las naves que se mueven necesitan motor. Mejorar un plano cambia todas tus naves de ese tipo.</p></section>

  <section id="h-combate"><h3>⚔️ Combate</h3>
  <div class="hrow">${battleAnim()}<p>Al final de la ronda, donde hay naves enemigas (o neutrales) se pelea. Primero los <b>misiles</b>, una sola vez. Después, por <b>iniciativa</b> (la más alta primero), cada tipo de nave tira un dado por cañón, hasta que queda un solo bando.</p></div>
  <div class="hrow">${img('hit', 'wide')}<p>Pega con <b>dado + computadoras − escudos ≥ 6</b>. Un 6 siempre pega y un 1 siempre falla. Una nave se destruye cuando el daño <b>supera</b> su casco.</p></div>
  <p><b>Retirada:</b> antes de pelear, tu flota puede irse a un sector tuyo vecino; recibe un disparo al irse. La pantalla te muestra la chance de ganar.</p>
  <p><b>Después:</b> las naves atacan la población enemiga que quedó sin defensa. Un sector sin dueño con naves de un solo jugador pasa a ser suyo. Pelear da <b>reputación</b>: sacás fichas (más si destruiste mucho) y te quedás la mejor.</p></section>

  <section id="h-neutrales"><h3>👾 Neutrales</h3>
  <div class="hgrid">${[['ancient', 'Antiguo', 'Defienden sectores con descubrimiento.'], ['guardian', 'Guardián', 'Ocupa los mundos de origen libres: más fuerte, mejor botín.'], ['core', 'Defensa del Núcleo', 'Lo más difícil del mapa: el centro vale 4 ★ y artefacto.']].map(([k, n, t]) => `<figure>${img(k, 'ship')}<figcaption><b>${n}</b><br>${t}</figcaption></figure>`).join('')}</div></section>

  <section id="h-tecno"><h3>🔬 Tecnología</h3>
  <div class="hrow">${img('branch', 'wide')}<p>Tres ramas: <b>Militar</b>, <b>Red</b> y <b>Nano</b>. El mercado se repone en cada ronda. Cada tecnología que ya tenés en una rama descuenta 1 🔷 a las siguientes de esa rama (sin bajar del mínimo).</p></div>
  <p>Las tecnologías abren piezas nuevas para los planos, planetas avanzados, estructuras (orbital, monolito, base estelar), más discos y más construcciones por acción.</p></section>

  <section id="h-especies"><h3>🧬 Especies</h3>
  <div class="hspecies">${spList.map(k => `<div><b>${D.SPECIES[k].name}</b>${D.SPECIES[k].extra ? ' <small class="mute">(expansión)</small>' : ''}<br><small>${D.SPECIES[k].txt}</small></div>`).join('')}</div></section>

  <section id="h-diplo"><h3>🤝 Diplomacia (4 o más jugadores)</h3>
  <p><b>Embajadores:</b> con un vecino (sectores conectados) sin naves en los sectores del otro. Cada uno suma <b>1 ★</b> y <b>${D.AMB_INCOME} créditos por ronda</b>; los aliados no pelean entre sí.</p>
  <p><b>Traición:</b> meter naves en un sector del aliado rompe el acuerdo y te deja la ficha de <b>Traidor (−2 ★)</b>.</p>
  <p><b>🔗 Alianzas</b> (expansión): dos con embajadores se alían; al final cada uno suma el promedio de los dos y, si la alianza gana, ganan los dos.</p></section>

  <section id="h-expansiones"><h3>🧩 Expansiones${exp.length ? ` <small class="mute">(en esta partida: ${exp.length})</small>` : ''}</h3>
  <p>Se eligen en la pantalla de inicio y se pueden combinar todas.</p>
  <div class="hgrid">${img('anomaly', 'ship')}${img('ancientHome', 'ship')}</div>
  <ul class="hexp">${Object.entries(D.EXPANSIONS).map(([k, x]) => `<li class="${exp.includes(k) ? 'on' : ''}"><b>${x.name}</b>${exp.includes(k) ? ' ✔' : ''}: ${x.txt}</li>`).join('')}</ul></section>

  <section id="h-online"><h3>🌐 Online</h3>
  <p>Uno crea la sala y pasa el <b>código o el link</b>; los demás entran con su nombre y <b>cada uno elige su especie</b> (no se repiten). Quien creó la sala puede sumar bots.</p>
  <p>Con 2 o más personas, <b>los dados salen de lo que revela cada uno</b>: nadie elige el azar y al final se verifica la partida. Si se va quien llevaba la partida, otro la toma. Si alguien se desconecta, vuelve a entrar con su mismo nombre (mientras tanto juega un bot por él). Para seguir otro día: "Seguir la partida online guardada".</p></section>

  <section id="h-controles"><h3>🖱️ Controles</h3>
  <div class="hrow">${img('mouse', 'wide')}<p>Tocá los sectores marcados para explorar, tomar, construir o mover. Pasá el mouse por un sector para ver qué tiene. En el celular: un dedo mueve, dos dedos acercan y giran.</p></div></section>

  <section id="h-creditos"><h3>🎵 Créditos</h3>
  <p><b>Modelos 3D:</b> Quaternius, <i>Ultimate Space Kit</i> · CC0.</p>
  <p><b>Música:</b></p><ul class="credits">${TRACKS.map(t => `<li><i>${t.title}</i> · ${t.author} · ${t.license}</li>`).join('')}</ul></section>`;
}

/** Abre la ayuda. `to`: id de una sección (por ejemplo 'combate'). */
export function openHelp(st, to = null) {
  const box = document.querySelector('#help'), body = document.querySelector('#rulesBody');
  body.innerHTML = rulesHTML(st);
  box.classList.remove('hidden');
  spinner(document.querySelector('#helpSpin'));
  body.scrollTop = 0;
  if (to) setTimeout(() => document.getElementById('h-' + to)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
}
export function closeHelp() { document.querySelector('#help').classList.add('hidden'); spinStop?.(); }
