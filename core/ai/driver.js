// core/ai/driver.js — hace jugar a los bots de una partida. Se lo llama cada vez que cambia el estado (`tick`).
//
// Solo juega quien lleva la partida (el que corre local o el anfitrión: `active()`); los demás reciben el estado como siempre.
// Mira de quién es el turno (`game.actors`), y si ese asiento es un bot, piensa y manda la jugada por el mismo camino que una persona
// (`submit(seat, acción)`), así pasa por las mismas reglas y llega a todos igual. El nivel ultra piensa en un Worker.
import { createRng } from '../rng.js';
import { chooseFromView, DEFAULT_ULTRA_MS } from './bot.js?v=2';

// `view(estado, asiento)`: lo que ve cada bot (por defecto, la vista del juego; uno con cartas ocultas le agrega las suyas, que sabe quien lo maneja)
export function createBotDriver({ game, getState, levelOf, submit, active = () => true, maxMs = DEFAULT_ULTRA_MS, delayMs = 700, onThink = () => { }, makeWorker, ponder = true, view: viewOf = (st, seat) => game.view(st, seat) }) {
  let bots = null, worker = null, nextId = 1, stopped = false, ultraMs = maxMs, ponderOn = ponder, seq = 0;
  const pond = new Set(); // asientos de bots ultra que están pensando mientras juegan los demás
  const waiting = new Map(), busy = new Map(); // busy: asiento → estado sobre el que piensa
  const rng = createRng();
  const load = async () => (bots ||= await game.bots());

  function getWorker() {
    if (!worker && !worker?.failed) {
      try { worker = makeWorker ? makeWorker() : new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); worker.onmessage = ({ data }) => { const r = waiting.get(data.id); waiting.delete(data.id); r?.(data); }; worker.onerror = () => { for (const r of waiting.values()) r({ error: 'worker' }); waiting.clear(); pond.clear(); worker.failed = true; worker = null; }; }
      catch { worker = { failed: true }; }
    }
    return !worker || worker.failed ? null : worker;
  }
  function ask(msg) {
    const w = getWorker(); if (!w) return Promise.resolve({ error: 'sin worker' });
    return new Promise(res => { const id = nextId++; waiting.set(id, res); w.postMessage({ id, type: 'choose', ...msg }); });
  }
  const post = msg => { const w = getWorker(); if (!w) return false; w.postMessage(msg); return true; };
  const forget = () => { if (pond.size) post({ type: 'reset' }); pond.clear(); };

  async function think(seat, state, level) {
    const view = viewOf(state, seat), b = await load();
    if (level === 'ultra') {
      const r = await ask({ gameId: game.id, view, seat, level, maxMs: ultraMs, seq });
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
    } catch (e) {
      console.warn('bot', e);
      // si el bot falla, juega cualquier jugada válida: la mesa nunca queda colgada
      try { if (!stopped && getState() === state) { const L = game.legalActions(state, seat); if (L.length) await submit(seat, L[rng.int(L.length)]); } } catch { }
    }
    finally { busy.delete(seat); onThink(seat, false, level); setTimeout(tick, 0); }
  }

  function tick() {
    if (stopped || !active()) return;
    const st = getState(); if (!st) return;
    if (game.isOver(st)) return forget();
    const actors = game.actors(st);
    for (const seat of actors) {
      const level = levelOf(seat); if (!level) continue;
      if (game.waits?.(st, seat)) continue; // por ejemplo: propuso un trato y espera la respuesta
      if (busy.get(seat) === st) continue;
      if (busy.has(seat)) continue;
      run(seat, level);
    }
    // los bots ultra a los que no les toca piensan igual: cuando alguien juegue, siguen por esa rama (ver core/ai/worker.js)
    if (ponderOn) for (let seat = 0, n = game.nSeats ? game.nSeats(st) : (st.players?.length ?? 0); seat < n; seat++) {
      if (levelOf(seat) !== 'ultra' || actors.includes(seat) || pond.has(seat) || busy.has(seat)) continue;
      if (post({ type: 'ponder', gameId: game.id, seat, view: viewOf(st, seat), seq, maxMs: ultraMs })) pond.add(seat);
    }
  }
  /** Se jugó `action` (la aplicó quien lleva la partida): los árboles que están pensando siguen por esa rama. Llamar después de actualizar el estado. */
  function observe(action) {
    seq++; const st = getState();
    if (st) for (const seat of pond) post({ type: 'advance', seat, action, view: viewOf(st, seat), seq, maxMs: ultraMs });
  }
  return {
    tick, observe,
    /** Partida nueva: se olvida lo pensado. */
    reset() { seq = 0; forget(); },
    setPonder(on) { ponderOn = !!on; if (!ponderOn) forget(); },
    stop() { stopped = true; worker?.terminate?.(); },
    setMaxMs(ms) { ultraMs = Math.max(5000, Math.min(10000, ms)); },
    get thinking() { return busy.size > 0; }, get pondering() { return pond.size > 0; },
  };
}
