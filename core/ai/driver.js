// core/ai/driver.js — hace jugar a los bots de una partida. Se lo llama cada vez que cambia el estado (`tick`).
//
// Solo juega quien lleva la partida (el que corre local o el anfitrión: `active()`); los demás reciben el estado como siempre.
// Mira de quién es el turno (`game.actors`), y si ese asiento es un bot, piensa y manda la jugada por el mismo camino que una persona
// (`submit(seat, acción)`), así pasa por las mismas reglas y llega a todos igual. El nivel ultra piensa en un Worker.
import { createRng } from '../rng.js';
import { chooseFromView, DEFAULT_ULTRA_MS } from './bot.js';

export function createBotDriver({ game, getState, levelOf, submit, active = () => true, maxMs = DEFAULT_ULTRA_MS, delayMs = 700, onThink = () => { }, makeWorker }) {
  let bots = null, worker = null, nextId = 1, stopped = false, ultraMs = maxMs;
  const waiting = new Map(), busy = new Map(); // busy: asiento → estado sobre el que piensa
  const rng = createRng();
  const load = async () => (bots ||= await game.bots());

  function ask(msg) {
    if (!worker && !worker?.failed) {
      try { worker = makeWorker ? makeWorker() : new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); worker.onmessage = ({ data }) => { const r = waiting.get(data.id); waiting.delete(data.id); r?.(data); }; worker.onerror = () => { for (const r of waiting.values()) r({ error: 'worker' }); waiting.clear(); worker.failed = true; worker = null; }; }
      catch { worker = { failed: true }; }
    }
    if (!worker || worker.failed) return Promise.resolve({ error: 'sin worker' });
    return new Promise(res => { const id = nextId++; waiting.set(id, res); worker.postMessage({ id, ...msg }); });
  }

  async function think(seat, state, level) {
    const view = game.view(state, seat), b = await load();
    if (level === 'ultra') {
      const r = await ask({ gameId: game.id, view, seat, level, maxMs: ultraMs });
      if (r.action) return r.action;
      return chooseFromView({ game, bots: b, view, seat, level, rng, maxMs: Math.min(ultraMs, 1500) }); // sin Worker: en el hilo principal y más corto
    }
    return chooseFromView({ game, bots: b, view, seat, level, rng });
  }

  async function run(seat, level) {
    const state = getState();
    busy.set(seat, state); onThink(seat, true, level);
    try {
      await new Promise(r => setTimeout(r, level === 'ultra' ? 100 : delayMs));
      if (stopped || getState() !== state) return;
      const action = await think(seat, state, level);
      if (stopped || getState() !== state) return; // mientras pensaba pasó algo (una persona jugó, se cayó la sala): se vuelve a decidir
      let ok = action && await submit(seat, action); // submit puede devolver una promesa (azar compartido: hay que pedir las revelaciones por la red)
      if (!ok && getState() === state) { const L = game.legalActions(state, seat); if (L.length) ok = await submit(seat, L[rng.int(L.length)]); } // red de seguridad: nunca dejar la mesa colgada
    } catch (e) { console.warn('bot', e); }
    finally { busy.delete(seat); onThink(seat, false, level); setTimeout(tick, 0); }
  }

  function tick() {
    if (stopped || !active()) return;
    const st = getState(); if (!st || game.isOver(st)) return;
    for (const seat of game.actors(st)) {
      const level = levelOf(seat); if (!level) continue;
      if (busy.get(seat) === st) continue;
      if (busy.has(seat)) continue;
      run(seat, level);
    }
  }
  return { tick, stop() { stopped = true; worker?.terminate?.(); }, setMaxMs(ms) { ultraMs = Math.max(5000, Math.min(10000, ms)); }, get thinking() { return busy.size > 0; } };
}
