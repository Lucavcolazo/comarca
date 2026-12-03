// core/env/models.js — modelos 3D descargados (glTF/GLB, licencia CC0): carga con caché, copias (también de los animados) y tinte
// del color de cada jugador sobre la textura del modelo. Si un modelo no carga, quien lo pide sigue con su versión hecha a mano.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'; // los modelos van comprimidos con meshopt (gltf-transform): pesan un cuarto
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), cache = new Map();
/** Carga un GLB una sola vez. Devuelve una promesa de { scene, animations, size } (size: medidas originales). */
export function loadModel(url) {
  if (!cache.has(url)) cache.set(url, new Promise((res, rej) => loader.load(url, g => {
    g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    res({ scene: g.scene, animations: g.animations, size: new THREE.Box3().setFromObject(g.scene).getSize(new THREE.Vector3()) });
  }, undefined, rej)));
  return cache.get(url);
}
/** Lo ya cargado (o null): para armar sin esperar. */
const ready = new Map();
export async function preload(urls) { await Promise.all(urls.map(u => loadModel(u).then(m => ready.set(u, m)).catch(() => null))); }
export const loaded = url => ready.get(url) || null;

/**
 * Una copia lista para poner en escena: medida para que su lado más largo sea `size`, apoyada (base en y = 0) o centrada, y
 * teñida con `color` (mezcla con la textura: conserva el detalle). Los animados se copian con su esqueleto.
 */
export function instance(m, { size = 1, height = null, color = null, mix = 0.5, center = false } = {}) {
  const o = m.animations.length ? cloneSkinned(m.scene) : m.scene.clone(true);
  const k = height ? height / m.size.y : size / Math.max(m.size.x, m.size.y, m.size.z); o.scale.multiplyScalar(k);
  const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3());
  const g = new THREE.Group(); o.position.sub(center ? c : new THREE.Vector3(c.x, b.min.y, c.z)); g.add(o);
  if (color) o.traverse(x => { if (x.isMesh) x.material = Array.isArray(x.material) ? x.material.map(mt => tint(mt, color, mix)) : tint(x.material, color, mix); });
  g.userData.model = o;
  return g;
}
const tints = new Map();
/** El material con el color del equipo mezclado: el brillo de la textura se conserva y el tono pasa a ser el del jugador. */
function tint(mat, color, mix) {
  const key = mat.uuid + color + mix;
  if (tints.has(key)) return tints.get(key);
  const m = mat.clone(), team = new THREE.Color(color);
  m.onBeforeCompile = sh => {
    sh.uniforms.uTeam = { value: team }; sh.uniforms.uMix = { value: mix };
    sh.fragmentShader = 'uniform vec3 uTeam; uniform float uMix;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
      diffuseColor.rgb = mix(diffuseColor.rgb, uTeam * (lum * 1.35 + 0.12), uMix);`);
  };
  m.customProgramCacheKey = () => 'team' + mix;
  tints.set(key, m); return m;
}
/** Animaciones de un modelo animado: un mixer y una función para pasar a otra animación (por nombre corto: 'Idle', 'Wave'…). */
export function animate(group, m) {
  const mixer = new THREE.AnimationMixer(group.userData.model), clips = new Map(m.animations.map(a => [a.name.split('|').pop(), a]));
  let current = null;
  const play = (name, { once = false, fade = 0.3 } = {}) => {
    const clip = clips.get(name); if (!clip) return false;
    const a = mixer.clipAction(clip); a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat); a.clampWhenFinished = once;
    if (current && current !== a) current.crossFadeTo(a, fade, false); a.play(); current = a;
    return true;
  };
  return { mixer, play, has: n => clips.has(n), current: () => current };
}
