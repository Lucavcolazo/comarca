// games/isla/index.js — La Isla como módulo del framework (el contrato de juego, sin DOM ni red).
import * as R from './rules.js';

export default {
  id: 'isla', nombre: 'La Isla', jugadores: [2, 6], page: 'isla.html',
  testOpts: { target: 4 }, // opciones para que las partidas de prueba terminen rápido
  arenaOpts: { target: 10 }, // la arena de bots mide con partidas de verdad
  descripcion: 'Fundá pueblos en una isla de hexágonos, juntá recursos, comerciá y llegá primero a los puntos.',
  newGame: (opts, players, rng) => R.newGame({ ...opts, players }, rng),
  legalActions: (st, seat) => R.legalActions(st, seat),
  applyAction: (st, a, rng) => R.applyAction(st, a, rng),
  // además de quien tiene el turno (o descarta), responde un trato pendiente
  actors: st => (st.phase === 'over' ? [] : [...new Set([...R.actors(st), ...(st.offer && st.phase === 'main' ? [R.offerResponder(st)] : [])])]),
  canAct: (st, seat, a) => R.allowed(st, seat, a),
  isOver: st => st.phase === 'over',
  view: (st, seat) => R.view(st, seat),
  /** Resultado: puntos (con las cartas de punto ya dadas vuelta) y desglose de cada jugador. */
  result(st) {
    const ranking = st.players.map((p, seat) => {
      const b = Object.values(st.buildings), pueblos = b.filter(x => x.pl === seat && !x.city).length, ciudades = b.filter(x => x.pl === seat && x.city).length;
      return {
        seat, name: p.name, color: p.color, points: R.vp(st, seat, true),
        breakdown: { Pueblos: pueblos, Ciudades: ciudades * 2, 'Ruta comercial más larga': st.longest?.pl === seat ? 2 : 0, 'Ejército más grande': st.army?.pl === seat ? 2 : 0, 'Cartas de punto': p.dev.filter(d => d.k === 'vp').length },
      };
    }).sort((a, b) => b.points - a.points || a.seat - b.seat);
    return { over: st.phase === 'over', winners: st.phase === 'over' && st.winner != null ? [st.winner] : [], ranking };
  },
  scene: () => import('./main.js'),   // La Isla tiene su propia página (isla.html)
  bots: () => import('./bots.js'),
};
