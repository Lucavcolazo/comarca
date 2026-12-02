// core/ai/bot.js — elige la jugada de un bot. Los tres niveles parten SOLO de la vista del asiento (game.view): sin trampas.
//   facil: casi azar (3 de cada 10 jugadas son un error)   medio: la mejor jugada de un paso con la función de evaluación
//   ultra: búsqueda Monte Carlo con información oculta (core/ai/mcts.js) con presupuesto de tiempo adaptativo
import { createRng } from '../rng.js';
import { search, budgetFor } from './mcts.js?v=2';

export const LEVELS = ['facil', 'medio', 'ultra'];
export const LEVEL_NAME = { facil: 'Fácil', medio: 'Medio', ultra: 'Ultra' };
export const DEFAULT_ULTRA_MS = 10000; // configurable de 5 a 10 segundos (por defecto, lo máximo: el ultra piensa todo lo que puede)

/** Jugada de `seat` en `state` (el estado real: de ahí solo se toma la vista de ese asiento). Devuelve la acción sin `by`. */
export function chooseMove({ game, bots, state, seat, level = 'medio', rng = createRng(), maxMs = DEFAULT_ULTRA_MS, iterations = Infinity }) {
  const view = game.view(state, seat);
  return chooseFromView({ game, bots, view, seat, level, rng, maxMs, iterations });
}
export function chooseFromView({ game, bots, view, seat, level = 'medio', rng = createRng(), maxMs = DEFAULT_ULTRA_MS, iterations = Infinity }) {
  if (level === 'ultra') {
    const probe = bots.determinize(view, seat, rng), fx = bots.fixed?.(probe, seat, rng); if (fx) return fx; // lo que el juego decide sin buscar
    const n = bots.legal(probe, seat).length;
    const r = search({ game, bots, view, seat, rng, timeMs: budgetFor(n, maxMs), iterations });
    return r.action;
  }
  const st = bots.determinize(view, seat, rng);
  return bots.policy(st, seat, level, rng);
}
