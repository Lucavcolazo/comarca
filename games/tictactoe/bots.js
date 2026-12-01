// games/tictactoe/bots.js — lo que la IA necesita saber del ta-te-ti (no hay información oculta: la vista es el estado).
import { legalActions } from './rules.js';
export const determinize = view => structuredClone(view);
export const evaluate = (st, seat) => (st.phase !== 'over' ? 0.5 : st.winner === 'draw' ? 0.5 : st.winner === seat ? 1 : 0);
export const legal = (st, seat) => legalActions(st, seat);
export const policy = (st, seat, level, rng) => { const L = legalActions(st, seat); return L[rng.int(L.length)]; };
export const rolloutDepth = () => 9;
