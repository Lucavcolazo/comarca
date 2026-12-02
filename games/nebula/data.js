// games/nebula/data.js — los datos de Nébula: sectores, tablas de la economía, descubrimientos y armado según jugadores.
// Juego propio inspirado en las mecánicas de los juegos de imperios espaciales (ver docs/plan-galaxia.md): los números son nuestros
// y se equilibran con la liga de bots (npm run liga -- --game nebula).
import { createRng } from '../../core/rng.js';

export const RES = ['metal', 'ciencia', 'creditos'];
export const RES_NAME = { metal: 'Metal', ciencia: 'Ciencia', creditos: 'Créditos' };

// ───────── economía ─────────
/** Producción según cuántos cubos de esa pista hay en el mapa (el número más alto que queda a la vista). 11 cubos por pista. */
export const TRACK = [2, 3, 4, 6, 8, 10, 12, 15, 18, 21, 24, 28];
export const CUBES = TRACK.length - 1;
/** Mantenimiento según cuántos discos de influencia están afuera de la pista (en sectores o en acciones). Crece cada vez más. */
export const UPKEEP = [0, 0, 0, 1, 2, 3, 5, 7, 10, 13, 17, 21, 25, 30, 35, 40, 46, 52, 58];
export const START = { metal: 3, ciencia: 3, creditos: 8, discs: 13, colony: 3, explore: 1, influence: 2, trade: 3 };
export const PASS_BONUS = 2; // el primero que pasa cobra esto y empieza la ronda siguiente

// ───────── mapa (coordenadas axiales) ─────────
// Lado i del hexágono = dirección i. El lado opuesto es (i + 3) % 6.
export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
export const key = (q, r) => q + ',' + r;
export const unkey = k => k.split(',').map(Number);
export const ringOf = (q, r) => (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
/** Los 6 lugares de origen (anillo II, en las puntas). Según cuántos son, se usan estos. */
export const HOMES = DIRS.map(([q, r]) => [2 * q, 2 * r]);
export const HOME_SLOTS = { 1: [0], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5] };
/** Cuántos sectores hay en la pila de cada anillo, según jugadores (normal / corta). */
export const PILES = {
  1: { 1: 6, 2: 6, 3: 4 }, 2: { 1: 6, 2: 6, 3: 5 }, 3: { 1: 8, 2: 8, 3: 8 }, 4: { 1: 8, 2: 10, 3: 14 }, 5: { 1: 10, 2: 11, 3: 16 }, 6: { 1: 10, 2: 11, 3: 18 },
};
export const MAX_RING = 3;

// ───────── descubrimientos ─────────
// Al tomar un sector con descubrimiento: se usa (efecto) o se guarda boca abajo (2 puntos al final).
export const DISCOVERIES = [
  { k: 'creditos', n: 3, txt: '+8 créditos', fx: { creditos: 8 } },
  { k: 'ciencia', n: 3, txt: '+5 ciencia', fx: { ciencia: 5 } },
  { k: 'metal', n: 3, txt: '+6 metal', fx: { metal: 6 } },
  { k: 'mixto', n: 2, txt: '+3 de cada recurso', fx: { metal: 3, ciencia: 3, creditos: 3 } },
  { k: 'colonia', n: 2, txt: '+1 nave colonia (para siempre)', fx: { colony: 1 } },
  { k: 'disco', n: 2, txt: '+1 disco de influencia', fx: { discs: 1 } },
];
export const DISC_VP = 2;

// ───────── sectores ─────────
// Cada sector: { id, ring, vp, sq: [{ r: 'metal'|'ciencia'|'creditos'|'gris', adv }], wh: [6 lados con agujero], art, disc, def }
// def: quién lo defiende (Antiguos 'ancient', Guardián 'guardian', el Núcleo 'core'). En la etapa 1 (sin combate) no se puede influir ahí.
// Se arman con una semilla fija: siempre son los mismos (como un mazo impreso), y quedan bien repartidos.
function makeSectors() {
  const rng = createRng(20261202), out = [];
  const pick = a => a[rng.int(a.length)];
  const wh = n => { const s = new Set(); while (s.size < n) s.add(rng.int(6)); return [0, 1, 2, 3, 4, 5].map(i => s.has(i)); };
  const squares = (n, advP) => Array.from({ length: n }, () => ({ r: pick(['metal', 'ciencia', 'creditos', 'metal', 'ciencia', 'creditos', 'gris']), adv: rng.int(100) < advP }));
  const SPEC = {
    1: { n: 10, vp: [3, 4, 4, 3, 2], sq: [2, 3, 3, 2], whs: [4, 5, 6, 5], adv: 30, art: 35, disc: 50, anc: 40, base: 101 },
    2: { n: 11, vp: [2, 2, 3, 1, 2], sq: [1, 2, 2, 3], whs: [3, 4, 5, 4], adv: 15, art: 20, disc: 40, anc: 25, base: 201 },
    3: { n: 18, vp: [1, 1, 2, 1, 2], sq: [0, 1, 1, 2, 2], whs: [2, 3, 4, 3], adv: 5, art: 10, disc: 30, anc: 10, base: 301 },
  };
  for (const ring of [1, 2, 3]) {
    const S = SPEC[ring];
    for (let i = 0; i < S.n; i++) {
      const anc = rng.int(100) < S.anc;
      out.push({ id: S.base + i, ring, vp: pick(S.vp), sq: squares(pick(S.sq), S.adv), wh: wh(pick(S.whs)), art: rng.int(100) < S.art, disc: anc || rng.int(100) < S.disc, def: anc ? 'ancient' : null });
    }
  }
  // Guardianes: ocupan los lugares de origen que quedan vacíos
  for (let i = 0; i < 4; i++) out.push({ id: 271 + i, ring: 2, vp: 3, sq: squares(3, 40), wh: [true, true, true, true, true, true], art: true, disc: true, def: 'guardian', guardian: true });
  // mundos de origen (uno por jugador)
  for (let i = 0; i < 6; i++) out.push({ id: 221 + i, ring: 2, vp: 3, home: true, sq: [{ r: 'creditos', adv: false }, { r: 'ciencia', adv: false }, { r: 'metal', adv: false }, { r: 'gris', adv: true }], wh: [true, true, true, true, true, true], art: false, disc: false, def: null });
  // el Núcleo
  out.push({ id: 1, ring: 0, vp: 4, core: true, sq: [{ r: 'gris', adv: true }, { r: 'ciencia', adv: true }, { r: 'metal', adv: true }], wh: [true, true, true, true, true, true], art: true, disc: true, def: 'core' });
  return out;
}
export const SECTORS = makeSectors();
export const SECTOR = Object.fromEntries(SECTORS.map(s => [s.id, s]));
export const sectorsOfRing = ring => SECTORS.filter(s => s.ring === ring && !s.home && !s.guardian && !s.core);
