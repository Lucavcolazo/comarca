// games/comarca/index.js — Comarca como módulo del framework (el contrato de juego, sin DOM ni red).
import * as R from './rules.js';

export default {
  id: 'comarca', nombre: 'Comarca', jugadores: [2, 6], page: 'index.html',
  testOpts: { size: 'short' }, // opciones para que las partidas de prueba terminen rápido
  descripcion: 'Armá el paisaje ficha por ficha: ciudades, caminos, monasterios y campos.',
  newGame: (opts, players, rng) => R.newGame({ ...opts, players }, rng),
  legalActions: (st, seat) => R.legalActions(st, seat),
  applyAction: (st, a, rng) => R.applyAction(st, a, rng),
  actors: st => (st.phase === 'over' ? [] : [R.actor(st)]),
  // los jugadores no pueden mandar 'timeout': el fin de tiempo lo declara quien lleva la partida (session.system)
  canAct: (st, seat, a) => st.phase !== 'over' && seat === R.actor(st) && a.type !== 'timeout',
  isOver: st => st.phase === 'over',
  view: (st, seat) => R.view(st, seat),
  /** Resultado: puntos y desglose por categoría de cada jugador, de mayor a menor. */
  result(st) {
    const ranking = st.players.map((p, seat) => ({ seat, name: p.name, color: p.color, points: p.score, breakdown: { ...(p.byCat || {}) } })).sort((a, b) => b.points - a.points || a.seat - b.seat);
    const top = ranking[0]?.points;
    return { over: st.phase === 'over', winners: st.phase === 'over' ? ranking.filter(r => r.points === top).map(r => r.seat) : [], ranking };
  },
  scene: () => import('./main.js'),   // Comarca tiene su propia página (index.html): la escena y el HUD viven en main.js
  bots: () => import('./bots.js'),
};
