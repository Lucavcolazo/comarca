// core/ai/worker.js — Web Worker donde piensa el nivel ultra (así la pantalla no se traba mientras busca).
//
// Mensajes (todos se atienden de a uno, en el orden en que llegan):
//   { id, type:'choose', gameId, seat, view, level, maxMs, seq }  → responde { id, action }: la jugada de ese asiento
//   { type:'ponder', gameId, seat, view, seq, maxMs }             → empieza a pensar mientras juegan los demás (un árbol por asiento)
//   { type:'advance', seat, action, view, seq, maxMs }            → alguien jugó `action`: el árbol sigue por esa rama
//   { type:'reset' }                                              → partida nueva o terminada: se olvida todo
// `seq` cuenta las jugadas de la partida: si no es la que sigue, el árbol está desactualizado y se tira.
import { gameById } from '../../games/index.js';
import { chooseFromView } from './bot.js?v=2';
import { createSearch, budgetFor } from './mcts.js?v=2';
import { createRng } from '../rng.js';

export const trees = new Map(); // asiento → { s: búsqueda, gameId, seq, ponder, cap } (se exporta para los tests)
const rng = createRng();
let queue = Promise.resolve(), looping = false;

/** Mientras haya árboles pensando, avanza de a pedazos de 25 ms y deja pasar los mensajes entre uno y otro. */
async function loop() {
  if (looping) return; looping = true;
  try {
    for (; ;) {
      let did = false;
      for (const e of trees.values()) if (e.ponder && e.s.spent < e.cap) { e.s.step({ timeMs: 25 }); did = true; }
      if (!did) break;
      await new Promise(r => setTimeout(r, 0));
    }
  } finally { looping = false; }
}

async function handle(m) {
  const { type = 'choose', gameId, seat, view } = m;
  if (type === 'reset') { trees.clear(); return; }
  if (type === 'ponder') {
    const old = trees.get(seat);
    if (old && old.gameId === gameId && old.seq === m.seq) { old.ponder = true; old.cap = 2 * m.maxMs; loop(); return; }
    const game = gameById(gameId), bots = await game.bots();
    trees.set(seat, { s: createSearch({ game, bots, view, seat, rng }), gameId, seq: m.seq, ponder: true, cap: 2 * m.maxMs });
    loop(); return; // sin esperarlo: mientras piensa los demás mensajes tienen que poder pasar
  }
  if (type === 'advance') {
    const e = trees.get(seat); if (!e) return;
    if (m.seq !== e.seq + 1) { trees.delete(seat); return; } // se perdió una jugada: este árbol ya no sirve
    e.s.advance(m.action, view); e.seq = m.seq; e.ponder = true; e.cap = 2 * m.maxMs;
    loop(); return;
  }
  if (type === 'choose') {
    const { id, level, maxMs } = m;
    try {
      const game = gameById(gameId), bots = await game.bots(), e = trees.get(seat);
      let action = null;
      if (e && e.gameId === gameId && e.seq === m.seq && level === 'ultra') {
        e.ponder = false; e.s.setView(view);
        const probe = bots.determinize(view, seat, rng), L = bots.legal(probe, seat), fx = bots.fixed?.(probe, seat, rng);
        if (fx) action = fx;
        else if (L.length <= 1) action = L[0] ?? null;
        else { e.s.step({ timeMs: Math.max(1000, budgetFor(L.length, maxMs) - e.s.spent), minIts: 8 }); action = e.s.result().action; } // lo pensado mientras tanto cuenta
      }
      action ??= chooseFromView({ game, bots, view, seat, level, rng, maxMs });
      self.postMessage({ id, action });
    } catch (err) { self.postMessage({ id, error: String(err && err.stack || err) }); }
  }
}

self.onmessage = ({ data }) => { queue = queue.then(() => handle(data)).catch(err => { if (data.id) self.postMessage({ id: data.id, error: String(err && err.stack || err) }); }); };
