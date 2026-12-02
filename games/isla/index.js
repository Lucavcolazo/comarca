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
  // quien tiene el turno (o descarta); con un trato pendiente, primero el que tiene que responderlo
  actors: st => (st.phase === 'over' ? [] : [...new Set([...(st.offer && st.phase === 'main' ? [R.offerResponder(st)] : []), ...R.actors(st)])]),
  // con un trato pendiente, el del turno podría seguir jugando, pero si es un bot espera la respuesta
  waits: (st, seat) => !!(st.offer && st.phase === 'main' && seat !== R.offerResponder(st)) || st.phase === 'stealWait' || st.phase === 'monoWait', // (tapar y mostrar cartas lo hace la sala, no el bot)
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
  /**
   * Mazo oculto de cartas de desarrollo en las salas online (core/crypto/hiddendeck.js): nadie sabe la carta de otro, ni el anfitrión.
   * types: qué carta es cada número del mazo · owners: qué posiciones están en qué mano · reveal: qué carta muestra una jugada.
   */
  hiddenDeck: {
    types: ({ opts, players }) => R.devTypes(R.layoutFor(opts, players.length)),
    owners: st => { const m = new Map(); if (st?.mental) st.players.forEach((p, i) => p.dev.forEach(d => { if (d.j != null) m.set(d.j, i); })); return m; },
    reveal: a => (a?.type === 'playDev' && a.j != null ? { j: a.j, k: a.k } : a?.type === 'showVp' && a.j != null ? { j: a.j, k: 'vp' } : null),
    // de las posiciones mías con esa carta, una que se pueda jugar ahora (no comprada en este turno)
    pick: (st, seat, js) => js.find(j => { const d = st.players[seat].dev.find(x => x.j === j); return d && d.k == null && d.t < st.turn; }) ?? null,
    // cartas de recurso tapadas (después de un robo del bandido): ver R.tokCommit
    tokens: st => (st?.mental ? st.players.flatMap((p, owner) => (p.tok || []).map(t => ({ ...t, owner }))) : []),
    tokCommit: R.tokCommit,
    kinds: R.RES,
    /** Qué cartas tiene que poner a la vista `seat` para hacer la jugada `a` (lo que paga). */
    costOf(st, seat, a) {
      const o = st.offer;
      switch (a.type) {
        case 'build': return st.phase === 'roads' ? null : R.COST[a.what]; // (los caminos gratis no se pagan)
        case 'buyDev': return R.COST.dev;
        case 'bank': return { [a.give]: R.ratios(st, seat)[a.give] };
        case 'offer': return a.give;
        case 'counter': return seat === st.cur ? a.give : a.get;
        case 'accept': return o ? (seat === st.cur ? o.give : o.get) : null;
        case 'discard': return a.res;
        default: return null;
      }
    },
  },
  scene: () => import('./main.js'),   // La Isla tiene su propia página (isla.html)
  bots: () => import('./bots.js'),
};
