// games/tictactoe/index.js — el contrato de juego del ta-te-ti (lo único que el framework necesita saber).
import * as R from './rules.js';

export default {
  id: 'tictactoe', nombre: 'Ta-te-ti', jugadores: [2, 2], hidden: true, // hidden: no sale en el selector, es la prueba del framework
  testOpts: {}, // opciones para que las partidas de prueba terminen rápido
  descripcion: 'Tres en línea. Un juego mínimo para probar que el framework alcanza.',
  newGame: (opts, players, rng) => R.newGame(opts, players, rng),
  legalActions: R.legalActions,
  applyAction: (st, a) => R.applyAction(st, a),
  actors: st => (st.phase === 'over' ? [] : [st.cur]),
  canAct: (st, seat) => st.phase !== 'over' && seat === st.cur,
  isOver: st => st.phase === 'over',
  view: st => structuredClone(st), // no hay información oculta
  result(st) {
    const ranking = st.players.map((p, seat) => ({ seat, name: p.name, color: p.color, points: st.winner === seat ? 1 : 0, breakdown: {} })).sort((a, b) => b.points - a.points || a.seat - b.seat);
    return { over: st.phase === 'over', winners: st.winner === 'draw' || st.winner == null ? (st.phase === 'over' ? [0, 1] : []) : [st.winner], ranking };
  },
  scene: () => import('./scene.js'),
  bots: () => import('./bots.js'),
};
