// core/storage.js — estadísticas por nombre, guardadas en el navegador (IndexedDB `comarca-stats`, almacén `partidas`).
//
// No hay cuentas ni servidor: el nombre es la identidad ("Pato" y " pató " son la misma persona).
// Cada compu calcula el resultado con su propia copia del estado y lo guarda; la partida se identifica por el hash de
// su registro, así que si la misma partida llega dos veces (revancha, recarga, importar un archivo) no cuenta doble.
//
// Un registro de partida:
//   { id, juego, fecha, duracion_s, opciones, jugadores: [{ nombre, puntos, gano, desglose, bot? }] }
//   bot: { nivel: 'facil'|'medio'|'ultra' } cuando quien jugó ese asiento fue una IA.
import { canonical, sha256Hex } from './hash.js';

export const MIN_RANKING = 5; // partidas mínimas para entrar al ranking
export const LEVELS = ['facil', 'medio', 'ultra'];

/** Nombre normalizado: sin tildes, sin mayúsculas y sin espacios. Es la clave de la persona. */
export const normName = n => String(n ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, '');

/**
 * Arma el registro de una partida terminada.
 * @param game      juego del registro (id, result)
 * @param state     estado final
 * @param o.log     registro de la partida (si hay): el id sale de él, así es el mismo en todas las compus
 * @param o.bots    { [asiento]: 'facil'|'medio'|'ultra' }
 */
export function buildRecord(game, state, { log = null, opts = {}, durationS = 0, bots = {}, date = Date.now() } = {}) {
  const r = game.result(state);
  const jugadores = r.ranking.map(x => ({
    nombre: x.name, puntos: x.points, gano: r.winners.includes(x.seat), desglose: { ...(x.breakdown || {}) },
    ...(bots[x.seat] ? { bot: { nivel: bots[x.seat] } } : {}),
  }));
  // el id no depende de la compu: con registro, es el hash del registro; sin él, el del estado final sin relojes locales
  const basis = log ? { juego: game.id, log } : { juego: game.id, estado: stripClocks(state) };
  return { id: sha256Hex(canonical(basis)), juego: game.id, fecha: date, duracion_s: Math.max(0, Math.round(durationS)), opciones: opts, jugadores };
}
function stripClocks(st) { const c = JSON.parse(JSON.stringify(st)); for (const k of ['startedAt', 'endedAt', 'now']) delete c[k]; return c; }

// ───────── almacenamiento: IndexedDB en el navegador, memoria en Node (tests) ─────────
export function memoryBackend() {
  const m = new Map();
  return { async put(rec) { const had = m.has(rec.id); if (!had) m.set(rec.id, structuredClone(rec)); return !had; }, async all() { return [...m.values()].map(x => structuredClone(x)); }, async clear() { m.clear(); } };
}
export function idbBackend(name = 'comarca-stats') {
  let dbp;
  const open = () => dbp ||= new Promise((res, rej) => {
    const rq = indexedDB.open(name, 1);
    rq.onupgradeneeded = () => { const s = rq.result.createObjectStore('partidas', { keyPath: 'id' }); s.createIndex('juego', 'juego'); s.createIndex('fecha', 'fecha'); };
    rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
  });
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('partidas', mode); let out; t.oncomplete = () => res(out); t.onabort = () => rej(t.error); fn(t.objectStore('partidas'), v => (out = v)); }); };
  return {
    // add falla si el id ya existe: así no se cuenta dos veces aunque dos pestañas guarden a la vez
    put: rec => new Promise(async (res, rej) => { const db = await open(); const t = db.transaction('partidas', 'readwrite'), rq = t.objectStore('partidas').add(rec); let added = true; rq.onerror = e => { added = false; e.preventDefault(); e.stopPropagation(); }; t.oncomplete = () => res(added); t.onabort = () => rej(t.error); }),
    all: () => tx('readonly', (s, set) => { s.getAll().onsuccess = e => set(e.target.result); }),
    clear: () => tx('readwrite', s => s.clear()),
  };
}
const defaultBackend = () => (typeof indexedDB !== 'undefined' ? idbBackend() : memoryBackend());

// ───────── estadísticas (funciones puras sobre una lista de partidas) ─────────
const isHuman = j => !j.bot;
/** Partidas de una persona en un juego (las que jugó ella, no un bot que se llame igual). */
export function gamesOf(list, name, juego) {
  const k = normName(name);
  return list.filter(p => (!juego || p.juego === juego) && p.jugadores.some(j => isHuman(j) && normName(j.nombre) === k)).sort((a, b) => a.fecha - b.fecha);
}
const mine = (p, k) => p.jugadores.find(j => isHuman(j) && normName(j.nombre) === k);

/** Perfil de una persona en un juego: partidas, victorias, promedio, mejor puntaje y desglose promedio. */
export function profile(list, name, juego) {
  const k = normName(name), gs = gamesOf(list, name, juego);
  const pts = gs.map(p => mine(p, k).puntos), wins = gs.filter(p => mine(p, k).gano).length;
  const sums = {}; for (const p of gs) for (const [c, v] of Object.entries(mine(p, k).desglose || {})) sums[c] = (sums[c] || 0) + v;
  let streak = 0, best = 0; for (const p of gs) { streak = mine(p, k).gano ? streak + 1 : 0; best = Math.max(best, streak); }
  let cur = 0; for (const p of [...gs].reverse()) { if (mine(p, k).gano) cur++; else break; }
  return {
    nombre: gs.length ? mine(gs.at(-1), k).nombre : name, partidas: gs.length, victorias: wins, porcentaje: gs.length ? wins / gs.length : 0,
    promedio: gs.length ? pts.reduce((a, b) => a + b, 0) / gs.length : 0, mejor: gs.length ? Math.max(...pts) : 0,
    desglose: Object.fromEntries(Object.entries(sums).map(([c, v]) => [c, v / gs.length])), rachaActual: cur, mejorRacha: best,
    duracionMedia_s: gs.length ? gs.reduce((a, p) => a + p.duracion_s, 0) / gs.length : 0,
  };
}

/** Récord contra cada nivel de IA: en las partidas donde había un bot de ese nivel. */
export function vsAI(list, name, juego) {
  const k = normName(name), out = Object.fromEntries(LEVELS.map(l => [l, { partidas: 0, victorias: 0 }]));
  for (const p of gamesOf(list, name, juego)) {
    const me = mine(p, k), levels = new Set(p.jugadores.filter(j => j.bot).map(j => j.bot.nivel));
    for (const l of levels) if (out[l]) { out[l].partidas++; if (me.gano) out[l].victorias++; }
  }
  return out;
}

/** Ranking de personas de un juego (solo con MIN_RANKING partidas o más), por % de victorias y luego promedio. */
export function ranking(list, juego, min = MIN_RANKING) {
  const names = new Map();
  for (const p of list) if (p.juego === juego) for (const j of p.jugadores) if (isHuman(j)) names.set(normName(j.nombre), j.nombre);
  return [...names].map(([k, n]) => profile(list, n, juego)).filter(x => x.partidas >= min)
    .sort((a, b) => b.porcentaje - a.porcentaje || b.promedio - a.promedio || b.partidas - a.partidas);
}

/** Historial de una persona (lo más nuevo primero), con contra quién jugó. */
export function history(list, name, juego) {
  const k = normName(name);
  return gamesOf(list, name, juego).reverse().map(p => ({ id: p.id, juego: p.juego, fecha: p.fecha, duracion_s: p.duracion_s, puntos: mine(p, k).puntos, gano: mine(p, k).gano, rivales: p.jugadores.filter(j => j !== mine(p, k)).map(j => ({ nombre: j.nombre, puntos: j.puntos, bot: j.bot?.nivel })) }));
}

// ───────── la base ─────────
export function openStats(backend = defaultBackend()) {
  const api = {
    backend,
    /** Guarda una partida. Devuelve false si ya estaba (misma id). */
    async add(rec) { if (!rec?.id || !Array.isArray(rec.jugadores)) throw new Error('registro inválido'); return backend.put(rec); },
    all: () => backend.all(),
    clear: () => backend.clear(),
    async profile(name, juego) { return profile(await backend.all(), name, juego); },
    async vsAI(name, juego) { return vsAI(await backend.all(), name, juego); },
    async ranking(juego, min) { return ranking(await backend.all(), juego, min); },
    async history(name, juego) { return history(await backend.all(), name, juego); },
    /** Archivo para llevarse las estadísticas a otra compu. */
    async exportJSON() { return JSON.stringify({ formato: 'comarca-stats', version: 1, partidas: await backend.all() }, null, 1); },
    /** Mezcla un archivo exportado: suma solo las que faltan. Devuelve { nuevas, repetidas, invalidas }. */
    async importJSON(text) {
      let d; try { d = JSON.parse(text); } catch { throw new Error('el archivo no es JSON'); }
      if (d?.formato !== 'comarca-stats' || !Array.isArray(d.partidas)) throw new Error('no es un archivo de estadísticas');
      const out = { nuevas: 0, repetidas: 0, invalidas: 0 };
      for (const p of d.partidas) {
        if (!validRecord(p)) { out.invalidas++; continue; }
        (await backend.put(p)) ? out.nuevas++ : out.repetidas++;
      }
      return out;
    },
  };
  return api;
}
export function validRecord(p) {
  return !!p && typeof p.id === 'string' && /^[0-9a-f]{64}$/.test(p.id) && typeof p.juego === 'string' && Number.isFinite(p.fecha) && Number.isFinite(p.duracion_s)
    && Array.isArray(p.jugadores) && p.jugadores.length > 0 && p.jugadores.every(j => typeof j.nombre === 'string' && Number.isFinite(j.puntos) && typeof j.gano === 'boolean');
}

/** Guarda la partida terminada de una sesión (o de un estado + registro). No hace nada si no terminó. */
export async function saveFinished(stats, game, state, extra = {}) {
  if (!game.isOver(state)) return null;
  const rec = buildRecord(game, state, extra);
  return { rec, added: await stats.add(rec) };
}
