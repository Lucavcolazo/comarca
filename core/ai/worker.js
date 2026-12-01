// core/ai/worker.js — Web Worker donde piensa el nivel ultra (así la pantalla no se traba mientras busca).
import { gameById } from '../../games/index.js';
import { chooseFromView } from './bot.js';
import { createRng } from '../rng.js';

self.onmessage = async ({ data: { id, gameId, view, seat, level, maxMs, iterations } }) => {
  try {
    const game = gameById(gameId), bots = await game.bots();
    const action = chooseFromView({ game, bots, view, seat, level, rng: createRng(), maxMs, iterations: iterations ?? Infinity });
    self.postMessage({ id, action });
  } catch (err) { self.postMessage({ id, error: String(err && err.stack || err) }); }
};
