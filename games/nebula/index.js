// games/nebula/index.js — Nébula como módulo del framework (el contrato de juego, sin DOM ni red).
import * as R from './rules.js';

export default {
  id: 'nebula', nombre: 'Nébula', jugadores: [2, 6], page: 'nebula.html',
  testOpts: { short: true, rounds: 4 }, // partidas de prueba más cortas
  arenaOpts: {},                       // la liga mide con partidas de verdad (8 rondas)
  descripcion: 'Imperios espaciales: explorá la galaxia, colonizá planetas y administrá tu influencia.',
  newGame: (opts, players, rng) => R.newGame({ ...opts, players }, rng),
  legalActions: (st, seat) => R.legalActions(st, seat),
  applyAction: (st, a, rng) => R.applyAction(st, a, rng),
  actors: st => R.actors(st),
  canAct: (st, seat, a) => R.allowed(st, seat, a),
  isOver: st => st.phase === 'over',
  view: (st, seat) => R.view(st, seat),
  result(st) {
    // con alianzas, cada miembro suma el promedio de la alianza (la diferencia se muestra como "Alianza")
    const ranking = st.players.map((p, seat) => { const b = R.breakdown(st, seat), own = R.vp(st, seat), pts = R.finalScore(st, seat); if (pts !== own) b.Alianza = pts - own; return { seat, name: p.name, color: p.color, points: pts, breakdown: b }; })
      .sort((a, b) => b.points - a.points || a.seat - b.seat);
    return { over: st.phase === 'over', winners: st.phase === 'over' ? [...(st.winners || [])] : [], ranking };
  },
  scene: () => import('./main.js'),
  bots: () => import('./bots.js'),
};
