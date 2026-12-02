// core/env/space.js — el entorno espacial: la cubierta de observación de una nave, con una mesa holográfica en el medio.
// Es el equivalente de core/hall.js (la sala medieval) para los juegos de ciencia ficción. Todo es geometría y shaders propios:
// no hay que descargar nada. Afuera: una nebulosa y estrellas (por shader), un gigante gaseoso con anillos, una luna y una estrella.
//
// Escala: 1 unidad ≈ 4,5 cm, como la sala medieval. La tapa de la mesa está en y = 0 y el piso en y = -17.
import * as THREE from 'three';
import { loadModel, instance, animate } from './models.js';

export const FLOOR = -17;
export const TABLE_RADIUS = 22;
const HOLO = new THREE.Color('#38d6ff');

// ───────── cielo: nebulosa + estrellas ─────────
const NOISE = /* glsl */`
  vec3 hash3(vec3 p){ p = fract(p * 0.3183099 + vec3(.1,.2,.3)); p *= 17.0; return fract(vec3(p.x*p.y*p.z, p.x+p.y*p.z, p.x*p.y+p.z)); }
  float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(hash3(i).x, hash3(i+vec3(1,0,0)).x, f.x), mix(hash3(i+vec3(0,1,0)).x, hash3(i+vec3(1,1,0)).x, f.x), f.y),
               mix(mix(hash3(i+vec3(0,0,1)).x, hash3(i+vec3(1,0,1)).x, f.x), mix(hash3(i+vec3(0,1,1)).x, hash3(i+vec3(1,1,1)).x, f.x), f.y), f.z); }
  float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }`;
function sky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: NOISE + /* glsl */`
      varying vec3 vDir; uniform float uTime;
      void main(){
        vec3 d = normalize(vDir);
        float n1 = fbm(d * 2.2 + vec3(0.0, 0.0, uTime * 0.003));
        float n2 = fbm(d * 4.5 + vec3(5.2, 1.3, 0.0));
        float band = exp(-pow(d.y * 2.6 + sin(d.x * 2.0) * 0.4 + 0.1, 2.0)); // una franja como la de la Vía Láctea
        vec3 col = vec3(0.004, 0.006, 0.016);
        col += vec3(0.35, 0.10, 0.45) * pow(n1, 3.0) * 1.6 * (0.4 + band);
        col += vec3(0.05, 0.30, 0.42) * pow(n2, 4.0) * 2.2 * band;
        col += vec3(0.55, 0.22, 0.10) * pow(max(0.0, n1 * n2 - 0.18), 2.0) * 5.0 * band;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), mat);
}
function stars(n = 3200) {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const tints = [[1, 1, 1], [0.75, 0.85, 1], [1, 0.9, 0.75], [1, 0.75, 0.7]];
  for (let i = 0; i < n; i++) {
    const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    pos.set([r * Math.cos(th) * 850, u * 850, r * Math.sin(th) * 850], i * 3);
    const t = tints[Math.floor(rnd() * tints.length)], b = 0.4 + rnd() * 0.6; col.set([t[0] * b, t[1] * b, t[2] * b], i * 3);
    size[i] = rnd() < 0.03 ? 4 + rnd() * 3 : 1 + rnd() * 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, uniforms: { uTime: { value: 0 } },
    vertexShader: `attribute float size; varying vec3 vCol; uniform float uTime; void main(){ vCol = color * (0.75 + 0.25 * sin(uTime * (1.0 + size) + position.x)); gl_PointSize = size * 1.6; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vCol; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vCol * a, a); }`,
    vertexColors: true,
  });
  return new THREE.Points(g, mat);
}

// ───────── un gigante gaseoso con anillos, atmósfera y una luna ─────────
function gasGiant() {
  const g = new THREE.Group();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSun: { value: new THREE.Vector3(1, 0.3, 0.6).normalize() } },
    vertexShader: `varying vec3 vN; varying vec3 vP; void main(){ vN = normalize(normalMatrix * normal); vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: NOISE + /* glsl */`
      varying vec3 vN; varying vec3 vP; uniform float uTime; uniform vec3 uSun;
      void main(){
        vec3 p = normalize(vP);
        float lat = p.y + fbm(p * 3.0 + vec3(uTime * 0.01, 0.0, 0.0)) * 0.18;
        float b = sin(lat * 22.0) * 0.5 + 0.5, b2 = sin(lat * 51.0 + 1.3) * 0.5 + 0.5;
        vec3 c = mix(vec3(0.72, 0.52, 0.36), vec3(0.93, 0.82, 0.64), b);
        c = mix(c, vec3(0.55, 0.32, 0.25), b2 * 0.35);
        float storm = smoothstep(0.12, 0.0, length(vec2(atan(p.z, p.x) - 0.8, (p.y + 0.25) * 2.5)));
        c = mix(c, vec3(0.75, 0.28, 0.18), storm * 0.8);
        vec3 L = normalize((viewMatrix * vec4(uSun, 0.0)).xyz);
        float diff = clamp(dot(vN, L) * 1.1 + 0.08, 0.0, 1.0);
        gl_FragColor = vec4(c * diff, 1.0);
      }`,
  });
  const planet = new THREE.Mesh(new THREE.SphereGeometry(120, 96, 64), mat); g.add(planet);
  // atmósfera: un borde que brilla (Fresnel)
  const atm = new THREE.Mesh(new THREE.SphereGeometry(126, 64, 48), new THREE.ShaderMaterial({
    transparent: true, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 3.0); gl_FragColor = vec4(vec3(1.0, 0.7, 0.45) * f * 1.4, f); }`,
  }));
  g.add(atm);
  // anillos: una textura con bandas hecha en un canvas
  const c = document.createElement('canvas'); c.width = 512; c.height = 8; const x = c.getContext('2d');
  for (let i = 0; i < 512; i++) { const a = (Math.sin(i * 0.11) * 0.5 + 0.5) * (Math.sin(i * 0.031 + 1) * 0.3 + 0.7) * (i < 40 || i > 490 ? 0 : 1); x.fillStyle = `rgba(${210 + Math.sin(i * 0.05) * 30 | 0},${180 + Math.sin(i * 0.07) * 25 | 0},${150},${a * 0.8})`; x.fillRect(i, 0, 1, 8); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const rg = new THREE.RingGeometry(150, 250, 128, 1), uv = rg.attributes.uv, pos = rg.attributes.position;
  for (let i = 0; i < uv.count; i++) { const r = Math.hypot(pos.getX(i), pos.getY(i)); uv.setXY(i, (r - 150) / 100, 0.5); }
  const ring = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, color: '#c9b49c' }));
  ring.rotation.x = Math.PI / 2 - 0.25; ring.rotation.y = 0.18; g.add(ring);
  const moon = new THREE.Mesh(new THREE.SphereGeometry(14, 48, 32), new THREE.MeshStandardMaterial({ color: '#9aa3ad', roughness: 1 }));
  moon.position.set(260, 60, 120); g.add(moon);
  g.position.set(-300, 40, -560);
  g.userData = { planet, mat, moon };
  return g;
}

// ───────── la cubierta y la mesa holográfica ─────────
const metal = (color, o = {}) => new THREE.MeshStandardMaterial({ color, metalness: 0.75, roughness: 0.38, ...o });
const glow = (color, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), toneMapped: false });
function panelTexture() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  g.fillStyle = '#1a2029'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = 22 + ((i * 7 + j * 13) % 5) * 3; g.fillStyle = `rgb(${v},${v + 5},${v + 12})`; g.fillRect(i * 128 + 3, j * 128 + 3, 122, 122);
    g.fillStyle = 'rgba(0,0,0,.35)'; for (const [a, b] of [[10, 10], [112, 10], [10, 112], [112, 112]]) { g.beginPath(); g.arc(i * 128 + a + 3, j * 128 + b + 3, 3, 0, 7); g.fill(); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(10, 10);
  return t;
}
export function buildDeck(scene) {
  const deck = new THREE.Group(); scene.add(deck);
  scene.background = new THREE.Color('#010205'); scene.fog = null;
  const sk = sky(), st = stars(), giant = gasGiant(); scene.add(sk, st, giant);
  // estrella lejana (la que ilumina el planeta): un punto muy brillante que el bloom hace brillar
  const sun = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), glow('#fff2d6', 2.2)); sun.position.set(600, 180, 380); scene.add(sun);

  // piso de la cubierta (paneles) con tiras de luz
  const floor = new THREE.Mesh(new THREE.CircleGeometry(85, 96), metal('#ffffff', { map: panelTexture(), metalness: 0.6, roughness: 0.55 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR; floor.receiveShadow = true; deck.add(floor);
  for (const [r, k] of [[30, 0.22], [46, 0.14], [62, 0.1]]) { const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.12, 6, 160), glow(HOLO, k)); t.rotation.x = Math.PI / 2; t.position.y = FLOOR + 0.05; deck.add(t); }
  // la mesa: pie de metal, tapa de vidrio oscuro con borde de luz y un cono de luz del proyector
  const base = new THREE.Mesh(new THREE.CylinderGeometry(9, 13, -FLOOR - 1.2, 48), metal('#232a35')); base.position.y = FLOOR / 2 - 0.6; base.castShadow = true; deck.add(base);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_RADIUS + 0.8, TABLE_RADIUS - 1, 1.6, 96), metal('#2b3340')); collar.position.y = -1.1; deck.add(collar);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_RADIUS, TABLE_RADIUS, 0.3, 96), new THREE.MeshStandardMaterial({ color: '#0b141d', metalness: 0.5, roughness: 0.5, transparent: true, opacity: 0.96, emissive: '#06141c', emissiveIntensity: 0.3 }));
  top.position.y = -0.15; top.receiveShadow = true; deck.add(top);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(TABLE_RADIUS + 0.2, 0.12, 8, 160), glow(HOLO, 0.45)); rim.rotation.x = Math.PI / 2; rim.position.y = 0.02; deck.add(rim);
  const rim2 = new THREE.Mesh(new THREE.TorusGeometry(TABLE_RADIUS - 2.2, 0.04, 6, 160), glow(HOLO, 0.2)); rim2.rotation.x = Math.PI / 2; rim2.position.y = 0.03; deck.add(rim2);
  // rejilla del holograma (líneas que respiran)
  const gridMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uCol: { value: HOLO } },
    vertexShader: `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec2 vP; uniform float uTime; uniform vec3 uCol;
      void main(){ vec2 g = abs(fract(vP / 2.0) - 0.5); float line = smoothstep(0.47, 0.5, max(g.x, g.y));
        float r = length(vP) / ${TABLE_RADIUS.toFixed(1)}; float scan = smoothstep(0.03, 0.0, abs(fract(r * 1.0 - uTime * 0.15) - 0.5) - 0.47);
        float a = (line * 0.045 + scan * 0.04) * smoothstep(1.0, 0.85, r); gl_FragColor = vec4(uCol * a, a); }`,
  });
  const grid = new THREE.Mesh(new THREE.CircleGeometry(TABLE_RADIUS - 0.3, 96), gridMat); grid.rotation.x = -Math.PI / 2; grid.position.y = 0.04; deck.add(grid);
  // estructura del ventanal (costillas de la cúpula) y baranda
  const ribMat = metal('#1d232d');
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, rib = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1), ribMat);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(Math.cos(a) * 84, FLOOR, Math.sin(a) * 84), new THREE.Vector3(Math.cos(a) * 92, 70, Math.sin(a) * 92), new THREE.Vector3(Math.cos(a) * 30, 110, Math.sin(a) * 30));
    rib.geometry = new THREE.TubeGeometry(curve, 24, 0.7, 6); deck.add(rib);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4, 0.4), glow('#9fdcff', 0.3)); lamp.position.set(Math.cos(a) * 83, FLOOR + 3, Math.sin(a) * 83); deck.add(lamp);
  }
  const rail = new THREE.Mesh(new THREE.TorusGeometry(74, 0.35, 8, 200), metal('#3a4452')); rail.rotation.x = Math.PI / 2; rail.position.y = FLOOR + 6; deck.add(rail);
  const railGlow = new THREE.Mesh(new THREE.TorusGeometry(74, 0.08, 6, 200), glow('#ff9a3c', 0.18)); railGlow.rotation.x = Math.PI / 2; railGlow.position.y = FLOOR + 5.3; deck.add(railGlow);

  // luces: fría arriba, cálida desde la estrella, y el brillo del holograma
  scene.add(new THREE.HemisphereLight('#7fa8ff', '#0a0c12', 0.35));
  const key = new THREE.DirectionalLight('#ffe2bd', 1.4); key.position.set(60, 80, 40); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 220 }); key.shadow.bias = -0.0005;
  scene.add(key, key.target);
  const holoLight = new THREE.PointLight('#bfe9ff', 30, 70, 1.6); holoLight.position.set(0, 14, 0); scene.add(holoLight);

  return {
    deck, key,
    update(dt, t) {
      sk.material.uniforms.uTime.value = t; st.material.uniforms.uTime.value = t; gridMat.uniforms.uTime.value = t;
      giant.userData.mat.uniforms.uTime.value = t; giant.userData.planet.rotation.y = t * 0.004;
      giant.userData.moon.position.set(Math.cos(t * 0.01) * 270, 60 + Math.sin(t * 0.01) * 20, Math.sin(t * 0.01) * 270);
      holoLight.intensity = 28 + Math.sin(t * 2.3) * 2;
    },
  };
}

// ───────── la tripulación: una figura por jugador alrededor de la mesa ─────────
function nameSprite(text, color) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96; const g = c.getContext('2d');
  g.font = '600 46px "Exo 2", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = color; g.shadowBlur = 16; g.fillStyle = '#e9f6ff'; g.fillText(text, 256, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false })); s.scale.set(10, 1.9, 1);
  return s;
}
/** Un tripulante con traje y casco (el visor brilla con el color del jugador). `kind` varía la silueta. */
function buildCrew(color, kind) {
  const g = new THREE.Group(), col = new THREE.Color(color);
  const suit = metal(['#d7dde6', '#5b6472', '#2c3442', '#9aa6b6'][kind % 4], { metalness: 0.35, roughness: 0.55 });
  const accent = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.08, metalness: 0.4, roughness: 0.45 });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  for (const sx of [-1.1, 1.1]) { add(new THREE.CylinderGeometry(0.75, 0.6, 9, 12), suit, sx, FLOOR + 4.5, 0); add(new THREE.BoxGeometry(1.6, 0.9, 2.4), metal('#20262f'), sx, FLOOR + 0.45, 0.35); }
  const torso = add(new THREE.CylinderGeometry(2.4, 1.9, 8, 16), suit, 0, FLOOR + 13, 0);
  add(new THREE.BoxGeometry(5.8, 1.4, 2.6), accent, 0, FLOOR + 16.6, 0); // hombreras
  add(new THREE.BoxGeometry(2.2, 2.4, 0.4), accent, 0, FLOOR + 13.5, 1.95); // pechera
  for (const sx of [-3.1, 3.1]) { const arm = add(new THREE.CylinderGeometry(0.6, 0.55, 7, 10), suit, sx, FLOOR + 13, 1.2); arm.rotation.x = -0.6; }
  const head = add(new THREE.SphereGeometry(2.1, 24, 16), suit, 0, FLOOR + 19.6, 0);
  const visor = add(new THREE.SphereGeometry(1.75, 24, 16, Math.PI * 0.15, Math.PI * 0.7, Math.PI * 0.32, Math.PI * 0.36), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.45, metalness: 0.6, roughness: 0.2 }), 0, FLOOR + 19.6, 0.55);
  if (kind % 3 === 1) add(new THREE.CylinderGeometry(0.08, 0.08, 3, 6), suit, 1.2, FLOOR + 22.5, 0); // antena
  const halo = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.12, 6, 48), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(0.8) }));
  halo.rotation.x = Math.PI / 2; halo.position.y = FLOOR + 23.3; halo.visible = false; g.add(halo);
  g.userData = { torso, head, visor, halo };
  return g;
}
/**
 * La tripulación: una figura por jugador alrededor de la mesa. Con `modelFor(jugador, i)` (url de un GLB animado) se usa ese modelo
 * —con su animación de reposo y reacciones— y mientras carga (o si falla) se ve la figura hecha con geometría.
 */
export class Crew {
  constructor(scene, { modelFor = null, height = 30 } = {}) { this.scene = scene; this.list = []; this.key = ''; this.modelFor = modelFor; this.height = height; }
  setPlayers(players) {
    const key = players.map(p => p.name + p.color + (p.species || '')).join('|'); if (key === this.key) return; this.key = key;
    for (const s of this.list) this.scene.remove(s.group);
    this.list = players.map((p, i) => {
      const a = (i / players.length) * Math.PI * 2, group = buildCrew(p.color, i);
      group.position.set(Math.sin(a) * 31, 0, Math.cos(a) * 31); group.rotation.y = a + Math.PI;
      const label = nameSprite(p.name, p.color); label.position.set(0, FLOOR + this.height + 4, 0); group.add(label);
      this.scene.add(group);
      const s = { group, phase: i * 1.7, color: p.color, anim: null };
      const url = this.modelFor?.(p, i);
      if (url) loadModel(url).then(m => {
        if (!this.list.includes(s)) return;
        const fig = instance(m, { height: this.height, color: p.color, mix: 0.28 }); fig.position.y = FLOOR;
        for (const c of [...group.children]) if (c !== label && c !== group.userData.halo) c.visible = false;
        group.add(fig); s.anim = animate(fig, m); s.anim.play('Idle') || s.anim.play('Flying_Idle');
        s.anim.mixer.addEventListener('finished', () => s.anim.play(s.anim.has('Idle') ? 'Idle' : 'Flying_Idle'));
        group.userData.halo.position.y = FLOOR + this.height + 1.5;
      }).catch(() => { });
      return s;
    });
  }
  /** Una reacción: 'cheer' (festeja), 'sad' (se lamenta), 'hello' (saluda: le toca). */
  react(i, kind) {
    const s = this.list[i]; if (!s?.anim) return;
    const names = { cheer: ['Yes', 'Wave', 'Dance', 'Hello'], sad: ['No', 'HitReact', 'HitRecieve_1'], hello: ['Wave', 'Hello', 'Yes'] }[kind] || [];
    for (const n of names) if (s.anim.has(n)) { s.anim.play(n, { once: true }); return; }
  }
  update(dt, t, cur) {
    this.list.forEach((s, i) => {
      const u = s.group.userData, on = i === cur;
      if (s.anim) s.anim.mixer.update(dt);
      else { u.torso.position.y = -17 + 13 + Math.sin(t * 1.4 + s.phase) * 0.12; u.head.rotation.y = Math.sin(t * 0.5 + s.phase) * 0.25; }
      u.halo.visible = on; if (on) { u.halo.rotation.z = t * 2; }
    });
  }
}
