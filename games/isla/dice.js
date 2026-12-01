// games/isla/dice.js — los dados de verdad: se agitan en un vaso con el mouse, se tiran sobre la mesa con física
// (cannon-es), chocan con las piezas y las tiran, y al final todo vuelve a su lugar y los dados quedan a la vista.
//
// Para que en todas las compus salga el mismo número, la física solo decide CÓMO caen: el número lo pone
// el anfitrión (las reglas). Se simula la tirada entera de una vez, se mira qué cara quedó arriba y se gira
// el dibujo del dado para que esa cara muestre el número que salió. Después se reproduce lo grabado.
import * as CANNON from 'cannon-es';
import * as W from './world.js?v=4';
import { TABLE_R } from '../../core/hall.js?v=10';
import * as TB from './table.js?v=3';
const { THREE, scene, camera, board, seats, hands } = W;

const G = 70;            // gravedad (la mesa mide ~48 unidades: con esto la caída se ve natural)
const DIE = 1.0;         // lado del dado
const FPS = 60;
export const hooks = { hit: null, rattle: null };

// ---------- el vaso ----------
const cupMat = new THREE.MeshStandardMaterial({ color: '#6b3f22', roughness: 0.7, side: THREE.DoubleSide });
const cup = new THREE.Group();
{
  const body = new THREE.Mesh(new THREE.LatheGeometry([[0.5, 0], [0.52, 0.02], [0.58, 1.25], [0.66, 1.3], [0.64, 1.36], [0.56, 1.33]].map(([x, y]) => new THREE.Vector2(x, y)), 28), cupMat);
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.5, 28), cupMat); bottom.rotation.x = Math.PI / 2; bottom.position.y = 0.01;
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.035, 8, 28), new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: 0.6, roughness: 0.35 })); band.rotation.x = Math.PI / 2; band.position.y = 0.45;
  body.castShadow = true; cup.add(body, bottom, band);
  // boca para abajo (se agita con la boca tapada contra la palma): la abertura mira hacia abajo
  cup.children.forEach(c => (c.position.y -= 0.68)); cup.rotation.x = Math.PI;
  cup.visible = false; scene.add(cup);
}

// ---------- brazo que sostiene el vaso (mismo armado que las manos de hall.js) ----------
let armPl = -1;
function poseArm(pl, target) {
  if (pl < 0 || pl === hands.hidden || !seats.list[pl]) { hideArm(); return; }
  const arm = hands.arm(pl), seat = seats.list[pl], sh = seats.shoulder(pl);
  const p = target.clone().add(new THREE.Vector3(0, 0.2, 0));
  const dir = new THREE.Vector3(p.x - sh.x, 0, p.z - sh.z).normalize();
  arm.hand.position.copy(p); arm.hand.lookAt(p.clone().add(dir));
  const wrist = p.clone().addScaledVector(dir, -1.1).add(new THREE.Vector3(0, 0.25, 0));
  const v = wrist.clone().sub(sh), len = v.length();
  arm.sleeve.position.copy(sh).addScaledVector(v, 0.5); arm.sleeve.scale.set(1, len, 1);
  arm.sleeve.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize());
  arm.cuff.position.copy(wrist); arm.cuff.lookAt(sh);
  arm.g.visible = true; seat.arms[1].visible = false; armPl = pl;
}
function hideArm() {
  if (armPl < 0) return;
  const a = hands.arms[armPl]; if (a) a.g.visible = false;
  if (seats.list[armPl]) seats.list[armPl].arms[1].visible = true;
  armPl = -1;
}

// ---------- apuntar: el vaso sigue al mouse con el clic apretado ----------
const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -3.2), ray = new THREE.Raycaster();
let aim = null;
export function startAim(pl, count, ndc) {
  aim = { pl, count, hist: [], pos: new THREE.Vector3(), shake: 0 };
  W.dice.forEach((d, i) => (d.visible = i < count));
  cup.visible = true; play = null;
  moveAim(ndc);
}
export function moveAim(ndc) {
  if (!aim) return;
  ray.setFromCamera(ndc, camera);
  const p = new THREE.Vector3();
  if (!ray.ray.intersectPlane(aimPlane, p)) return;
  // que no se vaya de la mesa
  const ov = Math.hypot(p.x / (TABLE_R.x - 1), p.z / (TABLE_R.z - 1)); if (ov > 1) { p.x /= ov; p.z /= ov; }
  aim.pos.copy(p);
  const now = performance.now();
  aim.hist.push({ t: now, p: p.clone() });
  while (aim.hist.length > 2 && now - aim.hist[0].t > 140) aim.hist.shift();
}
export const aiming = () => !!aim;
/** Soltar: devuelve cómo salen los dados (posición, velocidad y una semilla para el giro). */
export function release() {
  if (!aim) return null;
  const h = aim.hist, a = h[0], b = h[h.length - 1], dt = Math.max(0.016, (b.t - a.t) / 1000);
  const v = b.p.clone().sub(a.p).divideScalar(dt); v.y = 0;
  let sp = v.length();
  if (sp < 3) { v.copy(aim.pos).multiplyScalar(-1).setY(0).normalize(); sp = 7; } // casi sin mover: se tiran hacia el centro
  v.normalize().multiplyScalar(Math.min(22, Math.max(6, sp * 0.9)));
  const t = { p: [aim.pos.x, aim.pos.y, aim.pos.z].map(r3), v: [v.x, 1.5, v.z].map(r3), seed: Math.floor(Math.random() * 1e9) };
  aim = null;
  return t;
}
export function cancelAim() { aim = null; cup.visible = false; hideArm(); }
const r3 = x => Math.round(x * 1000) / 1000;
/** Tirada automática (botón o tecla): sale del lado de quien tira, hacia el centro de la isla. */
export function autoThrow(pl, n) {
  const dir = seats.viewOffset(pl, n, 1, 0).normalize(), side = new THREE.Vector3(-dir.z, 0, dir.x);
  const start = dir.clone().multiplyScalar(Math.min(W.islandSpan() + 2.5, TABLE_R.z - 1.5)).addScaledVector(side, (Math.random() - 0.5) * 4).setY(3.2);
  const v = start.clone().setY(0).multiplyScalar(-1).normalize().multiplyScalar(9 + Math.random() * 5).addScaledVector(side, (Math.random() - 0.5) * 4);
  return { p: [start.x, start.y, start.z].map(r3), v: [v.x, 1.5, v.z].map(r3), seed: Math.floor(Math.random() * 1e9) };
}

// ---------- simulación ----------
function rng(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function buildWorld(st) {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -G, 0), allowSleep: true });
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.solver.iterations = 12;
  const matDie = new CANNON.Material('die'), matStatic = new CANNON.Material('mesa'), matPiece = new CANNON.Material('pieza');
  world.addContactMaterial(new CANNON.ContactMaterial(matDie, matStatic, { friction: 0.28, restitution: 0.38 }));
  world.addContactMaterial(new CANNON.ContactMaterial(matDie, matPiece, { friction: 0.2, restitution: 0.45 }));
  world.addContactMaterial(new CANNON.ContactMaterial(matPiece, matStatic, { friction: 0.5, restitution: 0.2 }));
  world.addContactMaterial(new CANNON.ContactMaterial(matDie, matDie, { friction: 0.2, restitution: 0.4 }));
  const s = board.scale.x;
  // mesa
  const table = new CANNON.Body({ mass: 0, material: matStatic, shape: new CANNON.Plane() });
  table.quaternion.setFromEuler(-Math.PI / 2, 0, 0); world.addBody(table);
  // borde de la mesa: paredes invisibles alrededor del óvalo
  for (let k = 0; k < 32; k++) {
    const a = (k / 32) * Math.PI * 2, x = Math.sin(a) * (TABLE_R.x - 0.4), z = Math.cos(a) * (TABLE_R.z - 0.4);
    const wall = new CANNON.Body({ mass: 0, material: matStatic, shape: new CANNON.Box(new CANNON.Vec3(2.6, 3, 0.3)) });
    wall.position.set(x, 3, z); wall.quaternion.setFromEuler(0, Math.atan2(x / (TABLE_R.x * TABLE_R.x), z / (TABLE_R.z * TABLE_R.z)), 0);
    world.addBody(wall);
  }
  // la isla: un cilindro por hexágono (tierra y mar)
  const topo = W.islandTopo();
  if (topo) {
    const land = new CANNON.Cylinder(0.99 * s, 0.99 * s, W.H * s, 12), sea = new CANNON.Cylinder(0.99 * s, 0.99 * s, W.SEA_Y * s, 12);
    for (const h of topo.hexes) { const b = new CANNON.Body({ mass: 0, material: matStatic, shape: land }); b.position.set(h.x * s + board.position.x, (W.H * s) / 2, h.z * s + board.position.z); world.addBody(b); }
    for (const h of topo.sea) { const b = new CANNON.Body({ mass: 0, material: matStatic, shape: sea }); b.position.set(h.x * s + board.position.x, (W.SEA_Y * s) / 2, h.z * s + board.position.z); world.addBody(b); }
  }
  // piezas que se pueden mover (dormidas hasta que algo las toca)
  const actors = [];
  for (const obj of W.physicsActors()) {
    const sz = obj.userData.size; if (!sz) continue;
    const half = new CANNON.Vec3((sz[0] * s) / 2, (sz[1] * s) / 2, (sz[2] * s) / 2);
    const wp = obj.getWorldPosition(new THREE.Vector3()), wq = obj.getWorldQuaternion(new THREE.Quaternion());
    const lift = obj.userData.center ? new THREE.Vector3() : new THREE.Vector3(0, half.y, 0); // del pie de la pieza a su centro
    const liftW = lift.clone().applyQuaternion(wq);
    const b = new CANNON.Body({ mass: Math.max(0.08, half.x * half.y * half.z * 6), material: matPiece, shape: new CANNON.Box(half), sleepSpeedLimit: 0.4, sleepTimeLimit: 0.2, linearDamping: 0.15, angularDamping: 0.2 });
    b.position.set(wp.x + liftW.x, wp.y + liftW.y + 0.002, wp.z + liftW.z); b.quaternion.set(wq.x, wq.y, wq.z, wq.w);
    world.addBody(b); b.sleep();
    actors.push({ obj, b, lift: lift.clone(), home: { p: obj.position.clone(), q: obj.quaternion.clone() } });
  }
  return { world, matDie, actors };
}
// caras de la caja: +x, -x, +y, -y, +z, -z → valores (opuestas suman 7)
const FACE_VAL = [3, 4, 1, 6, 2, 5];
const AXES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(a => new THREE.Vector3(...a));
function simulate(st, throwP, count) {
  const { world, matDie, actors } = buildWorld(st), rnd = rng(throwP.seed | 0);
  const p = new THREE.Vector3(...throwP.p), v = new THREE.Vector3(...throwP.v), side = new THREE.Vector3(-v.z, 0, v.x).normalize();
  const dice = [];
  for (let i = 0; i < count; i++) {
    const b = new CANNON.Body({ mass: 1, material: matDie, shape: new CANNON.Box(new CANNON.Vec3(DIE / 2, DIE / 2, DIE / 2)), sleepSpeedLimit: 0.25, sleepTimeLimit: 0.35, linearDamping: 0.05, angularDamping: 0.08 });
    const o = side.clone().multiplyScalar((i - (count - 1) / 2) * 0.9);
    b.position.set(p.x + o.x, p.y - 0.4 + rnd() * 0.2, p.z + o.z);
    b.quaternion.setFromEuler(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28);
    b.velocity.set(v.x * (0.9 + rnd() * 0.2) + (rnd() - 0.5) * 1.5, v.y, v.z * (0.9 + rnd() * 0.2) + (rnd() - 0.5) * 1.5);
    b.angularVelocity.set((rnd() - 0.5) * 30, (rnd() - 0.5) * 30, (rnd() - 0.5) * 30);
    b.addEventListener('collide', e => { const iv = Math.abs(e.contact.getImpactVelocityAlongNormal()); if (iv > 1.5) hits.push({ f: frames.length, v: iv }); });
    world.addBody(b); dice.push(b);
  }
  const frames = [], hits = [];
  const bodies = [...dice, ...actors.map(a => a.b)];
  let still = 0;
  for (let f = 0; f < FPS * 8; f++) {
    world.step(1 / 120); world.step(1 / 120);
    const fr = new Float32Array(bodies.length * 7);
    bodies.forEach((b, k) => { fr.set([b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w], k * 7); });
    frames.push(fr);
    const calm = dice.every(b => b.sleepState === CANNON.Body.SLEEPING || (b.velocity.lengthSquared() < 0.06 && b.angularVelocity.lengthSquared() < 0.15));
    still = calm ? still + 1 : 0;
    if (still > 15 || f > FPS * 5) break;
  }
  // qué cara quedó arriba en cada dado
  const tops = dice.map(b => {
    const q = new THREE.Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
    let best = 0, by = -2; AXES.forEach((a, k) => { const y = a.clone().applyQuaternion(q).y; if (y > by) { by = y; best = k; } });
    return best;
  });
  return { frames, hits, tops, actors, count };
}

// ---------- reproducir ----------
let play = null;
export const busy = () => !!play || !!aim;
/**
 * Tira los dados con los parámetros dados y hace que muestren `values`.
 * onDone se llama cuando los dados quedaron quietos y a la vista.
 */
export function playThrow(st, values, throwP, pl, n, onDone) {
  aim = null;
  const sim = simulate(st, throwP, values.length);
  // girar el dibujo de cada dado para que la cara de arriba muestre el número que salió
  const fix = sim.tops.map((face, i) => {
    const want = AXES[FACE_VAL.indexOf(values[i])], got = AXES[face];
    return new THREE.Quaternion().setFromUnitVectors(want, got);
  });
  W.dice.forEach((d, i) => { d.visible = i < values.length; d.scale.setScalar(DIE); });
  for (const a of sim.actors) a.obj.userData.phys = true;
  play = { sim, fix, t: 0, stage: 'fly', onDone, pl, values, hitK: 0, cupT: 0, cupFrom: new THREE.Vector3(...throwP.p), dir: new THREE.Vector3(...throwP.v).setY(0).normalize() };
  cup.visible = true; cup.position.copy(play.cupFrom);
}
const _p = new THREE.Vector3(), _q = new THREE.Quaternion();
function applyFrame(f) {
  const { sim, fix } = play, fr = sim.frames[Math.min(f, sim.frames.length - 1)];
  for (let i = 0; i < sim.count; i++) {
    const d = W.dice[i];
    d.position.set(fr[i * 7], fr[i * 7 + 1], fr[i * 7 + 2]);
    d.quaternion.set(fr[i * 7 + 3], fr[i * 7 + 4], fr[i * 7 + 5], fr[i * 7 + 6]).multiply(fix[i]);
  }
  sim.actors.forEach((a, k) => {
    const o = (sim.count + k) * 7;
    _q.set(fr[o + 3], fr[o + 4], fr[o + 5], fr[o + 6]);
    _p.set(fr[o], fr[o + 1], fr[o + 2]).sub(a.lift.clone().applyQuaternion(_q));
    // mundo → tablero
    a.obj.position.copy(_p).sub(board.position).divideScalar(board.scale.x);
    a.obj.quaternion.copy(_q);
  });
}
// dónde quedan los dados al final: en la mesa, fuera de la isla, para que todos los vean
// Busca alrededor de la isla un lugar de la mesa que se vea en la pantalla (lejos del HUD), el más cercano a donde paró.
function restSpot(d, i) {
  const half = W.getIslandHalf(), from = d.position.clone().setY(0);
  camera.updateMatrixWorld();
  let best = null, bd = Infinity;
  for (let k = 0; k < 72; k++) for (const e of [1.1, 1.22]) {
    const a = (k / 72) * Math.PI * 2, p = new THREE.Vector3(Math.sin(a) * (half.x + 0.6) * e, 0, Math.cos(a) * (half.z + 0.6) * e);
    if (Math.hypot(p.x / (TABLE_R.x - 1.4), p.z / (TABLE_R.z - 1.4)) > 1 || TB.occupied(p)) continue;
    const s = p.clone().setY(DIE / 2).project(camera);
    if (s.z > 1 || Math.abs(s.x) > 0.8 || s.y > 0.78 || s.y < -0.45 || (s.x < -0.4 && s.y > -0.2)) continue; // fuera de pantalla o debajo del HUD
    const dd = p.distanceTo(from) * 0.25 + Math.abs(s.x - 0.55) * 5 + Math.abs(s.y - 0.15) * 5; // mejor a la derecha, a media altura
    if (dd < bd) { bd = dd; best = p; }
  }
  if (best) return best.setY(DIE / 2);
  const p = from;
  const e = Math.hypot(p.x / (half.x + 0.6), p.z / (half.z + 0.6));
  if (e < 1.05) { if (p.lengthSq() < 0.01) p.set(0, 0, 1); p.multiplyScalar(1.1 / Math.max(0.05, e)); }
  const ov = Math.hypot(p.x / (TABLE_R.x - 1.4), p.z / (TABLE_R.z - 1.4)); if (ov > 1) { p.x /= ov; p.z /= ov; }
  return p.setY(DIE / 2);
}
export function update(dt, time) {
  if (aim) {
    // agitar: el vaso tiembla y los dados suenan
    const h = aim.hist, sp = h.length > 1 ? h[h.length - 1].p.distanceTo(h[0].p) : 0;
    aim.shake = Math.min(1, aim.shake * 0.9 + sp * 0.05);
    cup.visible = true;
    cup.position.copy(aim.pos).add(new THREE.Vector3(Math.sin(time * 40) * 0.08 * aim.shake, Math.abs(Math.sin(time * 23)) * 0.15 * aim.shake, Math.cos(time * 37) * 0.08 * aim.shake));
    cup.rotation.set(Math.PI + Math.sin(time * 31) * 0.15 * aim.shake, 0, Math.cos(time * 29) * 0.15 * aim.shake);
    W.dice.forEach((d, i) => { if (i < aim.count) { d.position.copy(cup.position).add(new THREE.Vector3((i - 0.5) * 0.3, -0.25 + Math.sin(time * 50 + i) * 0.1 * aim.shake, 0)); d.rotation.set(time * 9 * aim.shake + i, time * 7 * aim.shake, i); d.scale.setScalar(DIE * 0.55); } });
    if (aim.shake > 0.2 && Math.random() < aim.shake * 0.5) hooks.rattle?.(aim.shake);
    poseArm(aim.pl, cup.position);
    return;
  }
  if (!play) return;
  play.t += dt;
  if (play.stage === 'fly') {
    // el vaso se da vuelta y se va
    play.cupT += dt;
    const k = Math.min(1, play.cupT / 0.35);
    cup.position.copy(play.cupFrom).addScaledVector(play.dir, k * 0.8); cup.position.y += k * 0.6;
    cup.rotation.set(Math.PI - k * 1.9 * Math.sign(1), 0, 0); cup.rotation.y = Math.atan2(play.dir.x, play.dir.z);
    if (k < 1) poseArm(play.pl, cup.position); else { cup.visible = false; hideArm(); }
    const f = Math.floor(play.t * FPS);
    applyFrame(f);
    while (play.hitK < play.sim.hits.length && play.sim.hits[play.hitK].f <= f) hooks.hit?.(play.sim.hits[play.hitK++].v);
    if (f >= play.sim.frames.length - 1) { play.stage = 'pause'; play.t = 0; }
  } else if (play.stage === 'pause') {
    if (play.t > 0.7) {
      play.stage = 'home'; play.t = 0;
      play.from = play.sim.actors.map(a => ({ p: a.obj.position.clone(), q: a.obj.quaternion.clone() }));
      play.dfrom = W.dice.slice(0, play.sim.count).map(d => ({ p: d.position.clone(), q: d.quaternion.clone() }));
      play.dto = W.dice.slice(0, play.sim.count).map((d, i) => {
        // quieto, derecho, con el número arriba y girado hacia quien mira
        const yaw = Math.atan2(camera.position.x - d.position.x, camera.position.z - d.position.z);
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(UPQ[play.values[i]]);
        return { p: restSpot(d, i).add(new THREE.Vector3(0, 0, 0)), q };
      });
      // si quedaron uno encima del otro, separarlos
      // el segundo, al lado del primero (de izquierda a derecha en la pantalla)
      if (play.dto.length === 2) { const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize(); play.dto[1].p.copy(play.dto[0].p).addScaledVector(right, DIE * 1.35); }
    }
  } else if (play.stage === 'home') {
    const k = Math.min(1, play.t / 0.9), e = k * k * (3 - 2 * k);
    play.sim.actors.forEach((a, i) => {
      a.obj.position.lerpVectors(play.from[i].p, a.home.p, e); a.obj.position.y += Math.sin(k * Math.PI) * 0.25;
      a.obj.quaternion.slerpQuaternions(play.from[i].q, a.home.q, e);
    });
    W.dice.slice(0, play.sim.count).forEach((d, i) => {
      d.position.lerpVectors(play.dfrom[i].p, play.dto[i].p, e); d.position.y += Math.sin(k * Math.PI) * 1.2;
      d.quaternion.slerpQuaternions(play.dfrom[i].q, play.dto[i].q, e);
    });
    if (k >= 1) {
      for (const a of play.sim.actors) a.obj.userData.phys = false;
      const cb = play.onDone; play = null; cb?.();
    }
  }
}
const UPQ = {
  1: new THREE.Quaternion(), 6: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI),
  3: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2), 4: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2),
  2: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), 5: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2),
};
/** Al entrar a una partida ya empezada: los dados de la última tirada, quietos en la mesa. */
export function showStill(values, viewSpot) {
  W.dice.forEach((d, i) => (d.visible = !!values && i < values.length));
  if (!values) return;
  values.forEach((v, i) => { const d = W.dice[i]; d.scale.setScalar(DIE); d.position.copy(viewSpot).add(new THREE.Vector3(i * 1.15, DIE / 2, 0)); d.quaternion.copy(UPQ[v]); });
}
