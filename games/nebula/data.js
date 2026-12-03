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
  1: { 1: 6, 2: 6, 3: 4, 4: 6 }, 2: { 1: 6, 2: 6, 3: 5, 4: 6 }, 3: { 1: 8, 2: 8, 3: 8, 4: 8 }, 4: { 1: 8, 2: 10, 3: 14, 4: 10 }, 5: { 1: 10, 2: 11, 3: 16, 4: 12 }, 6: { 1: 10, 2: 11, 3: 18, 4: 14 },
};
export const MAX_RING = 3; // con la expansión "Mapa grande" se suma el anillo IV (st.maxRing)

// ───────── descubrimientos ─────────
// Al tomar un sector con descubrimiento: se usa (efecto) o se guarda boca abajo (2 puntos al final).
export const DISCOVERIES = [
  { k: 'creditos', n: 3, txt: '+8 créditos', fx: { creditos: 8 } },
  { k: 'ciencia', n: 3, txt: '+5 ciencia', fx: { ciencia: 5 } },
  { k: 'metal', n: 3, txt: '+6 metal', fx: { metal: 6 } },
  { k: 'mixto', n: 2, txt: '+3 de cada recurso', fx: { metal: 3, ciencia: 3, creditos: 3 } },
  { k: 'colonia', n: 2, txt: '+1 nave colonia (para siempre)', fx: { colony: 1 } },
  { k: 'disco', n: 2, txt: '+1 disco de influencia', fx: { discs: 1 } },
  { k: 'nave', n: 2, txt: 'Un crucero gratis en ese sector', fx: { ship: 'cruiser' } },
  { k: 'tecno', n: 2, txt: 'La tecnología del mercado más barata para vos, gratis', fx: { tech: true } },
  { k: 'ancgun', n: 1, txt: 'Pieza antigua: Cañón antiguo (2 dados naranja)', fx: { part: 'ancgun' } },
  { k: 'ancshield', n: 1, txt: 'Pieza antigua: Escudo antiguo (−2, sin energía)', fx: { part: 'ancshield' } },
  { k: 'anchull', n: 1, txt: 'Pieza antigua: Casco antiguo (+3)', fx: { part: 'anchull' } },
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
  // portales de salto (expansión): con portal, conectados con todos los demás portales
  out.push({ id: 281, ring: 2, vp: 2, sq: [{ r: 'ciencia', adv: false }, { r: 'gris', adv: false }], wh: [true, false, true, true, false, true], art: false, disc: true, def: null, portal: true });
  out.push({ id: 381, ring: 3, vp: 1, sq: [{ r: 'metal', adv: false }], wh: [true, true, false, true, false, false], art: false, disc: false, def: null, portal: true });
  out.push({ id: 382, ring: 3, vp: 1, sq: [{ r: 'creditos', adv: false }], wh: [false, true, true, false, true, false], art: false, disc: true, def: null, portal: true });
  // anillo IV (expansión "Mapa grande") y mundos antiguos (expansión): con otra semilla, para que los de arriba no cambien
  const r4 = createRng(4040), p4 = a => a[r4.int(a.length)];
  const wh4 = n => { const s = new Set(); while (s.size < n) s.add(r4.int(6)); return [0, 1, 2, 3, 4, 5].map(i => s.has(i)); };
  const sq4 = (n, advP) => Array.from({ length: n }, () => ({ r: p4(['metal', 'ciencia', 'creditos', 'metal', 'ciencia', 'creditos', 'gris']), adv: r4.int(100) < advP }));
  for (let i = 0; i < 16; i++) { const anc = r4.int(100) < 15; out.push({ id: 401 + i, ring: 4, vp: p4([1, 1, 1, 2]), sq: sq4(p4([0, 1, 1, 2]), 5), wh: wh4(p4([2, 3, 3, 4])), art: r4.int(100) < 8, disc: anc || r4.int(100) < 35, def: anc ? 'ancient' : null }); }
  for (let i = 0; i < 3; i++) out.push({ id: 291 + i, ring: 2, vp: 4, sq: sq4(3, 50), wh: wh4(p4([4, 5])), art: true, disc: true, def: 'ancientHome', ancientWorld: true });
  // remanente de una supernova (expansión): reemplaza al sector que explota
  out.push({ id: 900, ring: 0, vp: 1, sq: [{ r: 'ciencia', adv: false }], wh: [true, true, true, true, true, true], art: false, disc: false, def: null, nova: true });
  // el Núcleo
  out.push({ id: 1, ring: 0, vp: 4, core: true, sq: [{ r: 'gris', adv: true }, { r: 'ciencia', adv: true }, { r: 'metal', adv: true }], wh: [true, true, true, true, true, true], art: true, disc: true, def: 'core' });
  return out;
}
export const SECTORS = makeSectors();
export const SECTOR = Object.fromEntries(SECTORS.map(s => [s.id, s]));
/** Los sectores que van a la pila de un anillo, según las expansiones (`exp`: lista; `true` = solo portales, por compatibilidad). */
export function sectorsOfRing(ring, exp = []) {
  const ex = Array.isArray(exp) ? exp : exp ? ['portales'] : [];
  return SECTORS.filter(s => s.ring === ring && !s.home && !s.guardian && !s.core && !s.nova && (ex.includes('portales') || !s.portal) && (ex.includes('mundos') || !s.ancientWorld));
}

// ═════════════ etapa 2: naves, piezas y combate ═════════════
/** Dados de cañón: daño por impacto. Un 6 siempre pega y un 1 siempre falla; si no, pega con dado + computadoras − escudos ≥ 6. */
export const DIE_DMG = { y: 1, o: 2, r: 4 };
/**
 * Piezas de nave. Cada una ocupa una ranura del plano. e: energía (+ produce, − consume). Efectos:
 * guns: dados de cañón por ronda · missiles: dados que disparan una sola vez antes del combate · comp: + para pegar · shield: − al tiro enemigo
 * hull: vida · move/init: movimiento e iniciativa (motores) · tech: tecnología que hace falta para usarla (sin tech: de arranque)
 */
export const PARTS = {
  ion: { name: 'Cañón de iones', guns: ['y'], e: -1 },
  plasma: { name: 'Cañón de plasma', guns: ['o'], e: -2, tech: 'plasma' },
  antimat: { name: 'Cañón de antimateria', guns: ['r'], e: -4, tech: 'antimat' },
  missile: { name: 'Misiles de plasma', missiles: ['o', 'o'], e: 0, tech: 'missile' },
  elec: { name: 'Computadora electrónica', comp: 1, e: 0 },
  positron: { name: 'Computadora de positrones', comp: 2, init: 1, e: -1, tech: 'positron' },
  gluon: { name: 'Computadora gluónica', comp: 3, init: 2, e: -2, tech: 'gluon' },
  hull: { name: 'Casco', hull: 1, e: 0 },
  hull2: { name: 'Casco mejorado', hull: 2, e: 0, tech: 'hull2' },
  gauss: { name: 'Escudo de desvío', shield: 1, e: 0, tech: 'gauss' },
  phase: { name: 'Escudo de fase', shield: 2, e: -1, tech: 'phase' },
  ndrive: { name: 'Motor nuclear', move: 1, init: 1, e: -1 },
  fdrive: { name: 'Motor de fusión', move: 2, init: 2, e: -2, tech: 'fdrive' },
  tdrive: { name: 'Motor taquiónico', move: 3, init: 3, e: -3, tech: 'tdrive' },
  nsource: { name: 'Fuente nuclear', e: 3 },
  fsource: { name: 'Fuente de fusión', e: 6, tech: 'fsource' },
  zsource: { name: 'Fuente de punto cero', e: 9, tech: 'zsource' },
  // piezas antiguas (de descubrimientos): solo las tiene quien las encontró
  ancgun: { name: 'Cañón antiguo', guns: ['o', 'o'], e: -2, extra: true },
  ancshield: { name: 'Escudo antiguo', shield: 2, e: 0, extra: true },
  anchull: { name: 'Casco antiguo', hull: 3, e: 0, extra: true },
  // piezas de tecnologías raras (expansión)
  axion: { name: 'Cañón de axiones', guns: ['r', 'y'], e: -3, tech: 'axion' },
  qcomp: { name: 'Computadora cuántica', comp: 3, init: 1, e: -1, tech: 'qcomp' },
  warpd: { name: 'Motor de curvatura', move: 4, init: 1, e: -2, tech: 'warp' },
};
/** Tipos de nave: ranuras, iniciativa base, energía base, costo en metal, cuántas como mucho y el plano de arranque. */
export const SHIPS = {
  interceptor: { name: 'Interceptor', slots: 4, init: 2, e: 0, cost: 3, max: 8, rep: 1, bp: ['ion', 'ndrive', 'nsource', null] },
  cruiser: { name: 'Crucero', slots: 6, init: 1, e: 0, cost: 5, max: 4, rep: 2, bp: ['ion', 'hull', 'ndrive', 'nsource', 'elec', null] },
  dreadnought: { name: 'Acorazado', slots: 8, init: 0, e: 0, cost: 8, max: 2, rep: 3, bp: ['ion', 'ion', 'hull', 'hull', 'ndrive', 'nsource', 'elec', null] },
  starbase: { name: 'Base estelar', slots: 5, init: 4, e: 3, cost: 3, max: 4, rep: 1, static: true, tech: 'starbase', bp: ['ion', 'hull', 'hull', 'elec', null] },
};
export const SHIP_TYPES = Object.keys(SHIPS);
/** Estructuras (no pelean): el orbital suma un lugar de población (ciencia o créditos); el monolito vale 3 puntos. Una de cada una por sector. */
export const STRUCTS = { orbital: { name: 'Orbital', cost: 4, tech: 'orbital' }, monolith: { name: 'Monolito', cost: 10, tech: 'monolith', vp: 3 } };
/** Los neutrales: Antiguos, Guardianes y la defensa del Núcleo (planos fijos). */
export const NPC = {
  ancient: { name: 'Antiguo', guns: ['y', 'y'], comp: 1, shield: 0, hull: 2, init: 2, rep: 1 },
  guardian: { name: 'Guardián', guns: ['y', 'y', 'y'], comp: 1, shield: 0, hull: 3, init: 3, rep: 2 },
  core: { name: 'Defensa del Núcleo', guns: ['y', 'y', 'y', 'y'], comp: 1, shield: 0, hull: 7, init: 0, rep: 3 },
  // expansiones
  ancientHome: { name: 'Nave madre antigua', guns: ['o', 'o', 'y'], comp: 2, shield: 1, hull: 5, init: 3, rep: 3 },
  anomaly: { name: 'Anomalía', guns: ['o', 'o', 'o'], comp: 1, shield: 1, hull: 8, init: 5, rep: 4 },
};
export const NPC_COUNT = { 1: 2, 2: 1, 3: 1 }; // Antiguos por sector según el anillo
/** Fichas de reputación (valen puntos al final, ocultas). Se sacan de una bolsa después de cada batalla; cada uno se queda una. */
export const REP_BAG = [...Array(12).fill(1), ...Array(10).fill(2), ...Array(8).fill(3), ...Array(4).fill(4)];
/** Con el mazo oculto (online) las fichas que no te quedás se descartan en vez de volver a la bolsa: la bolsa es más grande. */
export const REP_BAG_MENTAL = [...Array(17).fill(1), ...Array(14).fill(2), ...Array(11).fill(3), ...Array(6).fill(4)];
/** Qué descubrimiento es cada carta del mazo de descubrimientos (el índice en DISCOVERIES). */
export const DISC_TYPES = DISCOVERIES.flatMap((d, i) => Array(d.n).fill(i));
export const REP_SLOTS = 4;

// ═════════════ etapa 3: tecnología ═════════════
// Tres ramas; cada tecnología que tenés en una rama descuenta 1 de ciencia a las siguientes de esa rama (sin bajar del mínimo).
// Puntos por rama al final: 4 → 1, 5 → 2, 6 → 3, 7 → 5.
export const BRANCHES = ['militar', 'red', 'nano'];
export const BRANCH_NAME = { militar: 'Militar', red: 'Red', nano: 'Nano' };
export const BRANCH_VP = [0, 0, 0, 0, 1, 2, 3, 5];
export const TECHS = {
  gauss: { b: 'militar', name: 'Escudos de desvío', cost: 3, min: 2, txt: 'Pieza: escudo −1 al tiro enemigo' },
  plasma: { b: 'militar', name: 'Cañón de plasma', cost: 5, min: 3, txt: 'Pieza: dado naranja (2 de daño)' },
  missile: { b: 'militar', name: 'Misiles de plasma', cost: 6, min: 3, txt: 'Pieza: 2 dados naranja una vez, antes del combate' },
  starbase: { b: 'militar', name: 'Base estelar', cost: 4, min: 2, txt: 'Construir bases estelares (no se mueven)' },
  phase: { b: 'militar', name: 'Escudos de fase', cost: 8, min: 5, txt: 'Pieza: escudo −2' },
  antimat: { b: 'militar', name: 'Cañón de antimateria', cost: 12, min: 7, txt: 'Pieza: dado rojo (4 de daño)' },
  bombs: { b: 'militar', name: 'Bombas de neutrones', cost: 5, min: 3, txt: 'Tus naves destruyen toda la población enemiga sin tirar' },
  advmine: { b: 'militar', name: 'Minería avanzada', cost: 6, min: 4, txt: 'Podés poblar los planetas avanzados de metal' },
  positron: { b: 'red', name: 'Computadora de positrones', cost: 5, min: 3, txt: 'Pieza: +2 para pegar, +1 de iniciativa' },
  fsource: { b: 'red', name: 'Fuente de fusión', cost: 4, min: 3, txt: 'Pieza: +6 de energía' },
  adveco: { b: 'red', name: 'Economía avanzada', cost: 6, min: 4, txt: 'Podés poblar los planetas avanzados de créditos' },
  orbital: { b: 'red', name: 'Orbital', cost: 5, min: 3, txt: 'Construir orbitales: un lugar más de población' },
  fdrive: { b: 'red', name: 'Motor de fusión', cost: 4, min: 3, txt: 'Pieza: movimiento +2, iniciativa +2' },
  gluon: { b: 'red', name: 'Computadora gluónica', cost: 9, min: 5, txt: 'Pieza: +3 para pegar, +2 de iniciativa' },
  qgrid: { b: 'red', name: 'Red cuántica', cost: 8, min: 5, txt: '+2 discos de influencia' },
  zsource: { b: 'red', name: 'Fuente de punto cero', cost: 10, min: 6, txt: 'Pieza: +9 de energía' },
  hull2: { b: 'nano', name: 'Casco mejorado', cost: 3, min: 2, txt: 'Pieza: casco +2' },
  advlabs: { b: 'nano', name: 'Laboratorios avanzados', cost: 6, min: 4, txt: 'Podés poblar los planetas avanzados de ciencia' },
  robotics: { b: 'nano', name: 'Robótica avanzada', cost: 5, min: 3, txt: '+1 disco de influencia' },
  wormgen: { b: 'nano', name: 'Generador de agujeros', cost: 7, min: 4, txt: 'Alcanza con un agujero de gusano para conectar' },
  monolith: { b: 'nano', name: 'Monolito', cost: 9, min: 5, txt: 'Construir monolitos (3 puntos cada uno)' },
  metasyn: { b: 'nano', name: 'Metasíntesis', cost: 8, min: 5, txt: 'Los planetas avanzados grises aceptan cualquier población' },
  nanobots: { b: 'nano', name: 'Nanorrobots', cost: 4, min: 2, txt: '+1 construcción por acción de Construir' },
  tdrive: { b: 'nano', name: 'Motor taquiónico', cost: 10, min: 6, txt: 'Pieza: movimiento +3, iniciativa +3' },
  // tecnologías raras (expansión "Tecnologías raras"): una sola copia de cada una, siempre en el mercado
  axion: { b: 'militar', rare: true, name: 'Cañón de axiones', cost: 12, min: 8, txt: 'Pieza: un dado rojo y uno amarillo' },
  cloak: { b: 'militar', rare: true, name: 'Camuflaje', cost: 7, min: 5, txt: 'Tus naves nunca quedan trabadas' },
  qcomp: { b: 'red', rare: true, name: 'Computadora cuántica', cost: 10, min: 7, txt: 'Pieza: +3 para pegar con poca energía' },
  ansible: { b: 'red', rare: true, name: 'Red ansible', cost: 9, min: 6, txt: '+1 disco y +1 movimiento de influencia' },
  warp: { b: 'nano', rare: true, name: 'Motor de curvatura', cost: 9, min: 6, txt: 'Pieza: movimiento +4' },
  forge: { b: 'nano', rare: true, name: 'Forja orbital', cost: 8, min: 5, txt: 'Construir cuesta 1 menos' },
};
export const TECH_IDS = Object.keys(TECHS).filter(t => !TECHS[t].rare);
export const RARE_IDS = Object.keys(TECHS).filter(t => TECHS[t].rare);
/** Expansiones del menú (interruptores de la pantalla de inicio). */
export const EXPANSIONS = {
  desarrollos: { name: 'Desarrollos', txt: 'Proyectos grandes que se compran con recursos de varios tipos al investigar: ascensor orbital, astilleros, red de espionaje, museo… (4 a la vista).' },
  evolucion: { name: 'Evolución', txt: 'Mejoras de tu especie que se compran al investigar, como alternativa a la tecnología: más casco, iniciativa, discos, naves colonia…' },
  alianzas: { name: 'Alianzas', txt: '4 o más jugadores: dos que ya tienen embajadores pueden aliarse. La alianza suma el promedio de los dos y, si gana, ganan los dos. Traicionar al aliado la rompe.' },
  mundos: { name: 'Mundos antiguos', txt: '3 sectores del anillo II con una nave madre antigua y su escolta: muy difíciles, pero valen 4 puntos, tienen artefacto, descubrimiento y planetas avanzados.' },
  anomalias: { name: 'Anomalías', txt: 'Desde la ronda 2, una entidad se mueve sola por el mapa al empezar cada ronda: destruye un cubo de población donde llega y pelea con las naves que encuentra.' },
  distorsion: { name: 'Distorsión temporal', txt: '4 sectores con distorsión: las naves de su dueño tienen +2 de iniciativa y repiten una vez cada dado que falla.' },
  supernova: { name: 'Supernova', txt: 'En una ronda al azar (desde la 3) explota una estrella: el sector desaparece con todo lo que hay y queda un remanente; los vecinos pierden un cubo de población.' },
  especies: { name: 'Especies extra', txt: '4 especies más: Nómadas del Vacío, Gremio Mercader, Exiliados de Kor y Místicos de Vel.' },
  grande: { name: 'Mapa grande', txt: 'Se suma el anillo IV: más sectores para explorar en partidas de 5 y 6.' },
  raras: { name: 'Tecnologías raras', txt: '6 tecnologías de una sola copia, siempre en el mercado: cañón de axiones, camuflaje, computadora cuántica, red ansible, motor de curvatura y forja orbital.' },
  portales: { name: 'Portales de salto', txt: '3 sectores con portal entre las pilas: todos los sectores con portal están conectados entre sí, aunque estén lejos.' },
};
// ───────── desarrollos y evolución (expansiones) ─────────
// cost: recursos · vp: puntos · colony/discs: para siempre · prod: producción extra por ronda · rep: fichas de reputación para sacar
// cheap: construir más barato · hull/init: en todas las naves · museum: 1 punto por artefacto al final
export const DEVELOPMENTS = {
  elevador: { name: 'Ascensor orbital', cost: { metal: 6, creditos: 4 }, vp: 3, txt: '3 puntos' },
  arca: { name: 'Arca de colonización', cost: { metal: 3, ciencia: 3 }, vp: 1, colony: 2, txt: '+2 naves colonia y 1 punto' },
  espias: { name: 'Red de espionaje', cost: { creditos: 6, ciencia: 2 }, rep: 3, txt: 'Sacás 3 fichas de reputación y te quedás la mejor' },
  museo: { name: 'Museo galáctico', cost: { creditos: 5, ciencia: 5 }, museum: true, txt: '1 punto por cada artefacto de tus sectores al final' },
  diplo: { name: 'Cuerpo diplomático', cost: { creditos: 8 }, vp: 1, discs: 1, txt: '+1 disco de influencia y 1 punto' },
  astillero: { name: 'Astilleros', cost: { metal: 7 }, cheap: 1, txt: 'Construir cuesta 1 menos' },
  mineria: { name: 'Minería de asteroides', cost: { metal: 3, creditos: 5 }, prod: { metal: 2 }, txt: '+2 de metal por ronda' },
  laboratorio: { name: 'Laboratorio profundo', cost: { ciencia: 6, creditos: 3 }, prod: { ciencia: 2 }, txt: '+2 de ciencia por ronda' },
};
export const DEV_MARKET = 4;
export const EVOLUTIONS = {
  longeva: { name: 'Vida longeva', cost: { ciencia: 3, metal: 2 }, colony: 1, txt: '+1 nave colonia' },
  colmena: { name: 'Mente colmena', cost: { ciencia: 5 }, discs: 1, txt: '+1 disco de influencia' },
  coraza: { name: 'Piel acorazada', cost: { ciencia: 4, metal: 3 }, hull: 1, txt: '+1 de casco en todas tus naves' },
  reflejos: { name: 'Reflejos', cost: { ciencia: 4 }, init: 1, txt: '+1 de iniciativa en todas tus naves' },
  simbiosis: { name: 'Simbiosis', cost: { ciencia: 4, creditos: 2 }, prod: { creditos: 3 }, txt: '+3 créditos por ronda' },
  ascension: { name: 'Ascensión', cost: { ciencia: 9 }, vp: 3, txt: '3 puntos' },
};
export const WARP_SECTORS = 4, WARP_INIT = 2;
// diplomacia (4 o más jugadores): embajadores
export const AMB_VP = 1, AMB_INCOME = 2, MAX_TREATIES = 3, TRAITOR_VP = -2;
export const TECH_COPIES = 2;
/** Cuántas tecnologías salen al mercado al empezar y en cada limpieza, según jugadores. */
export const MARKET_DRAW = { 1: 4, 2: 5, 3: 6, 4: 7, 5: 8, 6: 9 };
export const MAX_PER_BRANCH = 7;

// ═════════════ especies ═════════════
// Cada una: recursos iniciales, tecnologías de arranque, naves colonia, discos, cuántas veces hace cada acción,
// valor de cambio y reglas propias (flags).
const BASE_ACTS = { explore: 1, influence: 2, research: 1, upgrade: 2, build: 2, move: 3 };
export const SPECIES = {
  humanos: { name: 'Liga Sol (humanos)', txt: 'Pareja: buena para aprender.', res: { metal: 3, ciencia: 3, creditos: 8 }, techs: [], colony: 3, discs: 13, acts: BASE_ACTS, trade: 3, start: 'interceptor' },
  aureo: { name: 'Imperio Áureo', txt: 'Rico y con tecnología, pero con 2 discos menos. Empieza con 1 ficha de reputación.', res: { metal: 3, ciencia: 2, creditos: 16 }, techs: ['gauss', 'fdrive'], colony: 3, discs: 11, acts: BASE_ACTS, trade: 3, start: 'interceptor', rep: 1 },
  hydria: { name: 'Colectivo Hydria', txt: 'Científicos: mucha ciencia, laboratorios avanzados e investigan 2 por acción.', res: { metal: 2, ciencia: 8, creditos: 6 }, techs: ['advlabs'], colony: 3, discs: 13, acts: { ...BASE_ACTS, research: 2 }, trade: 3, start: 'interceptor' },
  flora: { name: 'Florecientes', txt: 'Exploran 2 por acción y suman 1 punto por sector al final; su población muere si quedan naves enemigas.', res: { metal: 4, ciencia: 3, creditos: 6 }, techs: [], colony: 4, discs: 13, acts: { ...BASE_ACTS, explore: 2 }, trade: 3, start: 'interceptor', flags: { sectorVp: 1, frail: true } },
  draco: { name: 'Vigías de Draco', txt: 'Conviven con los Antiguos (no pelean y pueden tomar sus sectores) y suman 1 punto por cada Antiguo que quede.', res: { metal: 3, ciencia: 4, creditos: 6 }, techs: ['fdrive'], colony: 3, discs: 13, acts: BASE_ACTS, trade: 3, start: 'interceptor', flags: { ancientFriends: true } },
  forja: { name: 'Forja Mecánica', txt: 'Construyen 1 más barato cada cosa y mejoran 3 piezas por acción.', res: { metal: 5, ciencia: 3, creditos: 6 }, techs: ['positron'], colony: 3, discs: 13, acts: { ...BASE_ACTS, upgrade: 3 }, trade: 3, start: 'interceptor', flags: { cheapBuild: 1 } },
  onix: { name: 'Hegemonía Ónix', txt: 'Guerreros: empiezan con un crucero, escudos y bombas, y sus naves tienen +1 de iniciativa.', res: { metal: 4, ciencia: 3, creditos: 6 }, techs: ['gauss', 'bombs'], colony: 3, discs: 13, acts: BASE_ACTS, trade: 4, start: 'cruiser', flags: { initBonus: 1 } },
};
// especies extra (expansión)
SPECIES.nomadas = { extra: true, name: 'Nómadas del Vacío', txt: 'Viajeros: empiezan con un crucero, sus naves tienen +1 de movimiento, exploran 2 y mueven 4 por acción, pero tienen un disco menos.', res: { metal: 4, ciencia: 2, creditos: 8 }, techs: [], colony: 3, discs: 12, acts: { ...BASE_ACTS, explore: 2, move: 4 }, trade: 3, start: 'cruiser', flags: { moveBonus: 1 } };
SPECIES.mercaderes = { extra: true, name: 'Gremio Mercader', txt: 'Comerciantes: cambian 2 por 1, empiezan con muchos créditos y cobran +2 créditos por ronda.', res: { metal: 2, ciencia: 2, creditos: 14 }, techs: [], colony: 3, discs: 13, acts: BASE_ACTS, trade: 2, start: 'interceptor', flags: { income: 2 } };
SPECIES.exiliados = { extra: true, name: 'Exiliados de Kor', txt: 'Naves robadas: empiezan con un acorazado y casco mejorado, pero con pocos recursos y un disco menos.', res: { metal: 2, ciencia: 2, creditos: 6 }, techs: ['hull2'], colony: 3, discs: 12, acts: BASE_ACTS, trade: 3, start: 'dreadnought' };
SPECIES.misticos = { extra: true, name: 'Místicos de Vel', txt: 'Buscadores: empiezan con un descubrimiento guardado y cada descubrimiento guardado les vale 1 punto más.', res: { metal: 3, ciencia: 5, creditos: 6 }, techs: [], colony: 3, discs: 13, acts: BASE_ACTS, trade: 3, start: 'interceptor', flags: { discVp: 1, startDisc: 1 } };
/** Las especies del juego base (las extra se suman con la expansión). */
export const SPECIES_IDS = Object.keys(SPECIES).filter(k => !SPECIES[k].extra);
export const EXTRA_SPECIES_IDS = Object.keys(SPECIES).filter(k => SPECIES[k].extra);
export const speciesFor = exp => (exp?.includes('especies') ? [...SPECIES_IDS, ...EXTRA_SPECIES_IDS] : SPECIES_IDS);
