// core/ai/mcts.js — búsqueda de jugadas genérica (ISMCTS: Monte Carlo con información oculta), para cualquier juego del contrato.
//
// Un bot NO hace trampa: la búsqueda arranca de `view(estado, asiento)` (lo que ese jugador ve) y, para cada simulación,
// el juego le arma ("determiniza") un estado completo posible: reparte al azar lo que no se ve de forma coherente con lo que sí se ve.
// El árbol es de un solo observador: los nodos se identifican por la secuencia de jugadas y cada jugador del árbol elige
// maximizando su propio premio (el de los demás también cuenta: así modela rivales que juegan para ganar, no para perder).
//
// Lo que cada juego le da (en games/<id>/bots.js):
//   determinize(vista, asiento, rng) → estado completo posible
//   evaluate(estado, asiento)        → [0,1] qué tan bien va ese asiento (1 = ganó)
//   legal(estado, asiento)           → (opcional) jugadas a considerar; por defecto game.legalActions sin 'undo'
//   rolloutDepth(estado)             → (opcional) cuántas jugadas simular antes de evaluar (Infinity = hasta el final)
//   rolloutPolicy(estado, asiento, rng) → (opcional) jugada rápida para simular; por defecto al azar
//   prior(estado, jugada, asiento, rng)  → (opcional) [0,1] una primera opinión de cada jugada de la raíz; vale como unas visitas de arranque
import { createRng } from '../rng.js';

const PRIOR_VISITS = 6;
const keyOf = a => { const { by, ...r } = a; return JSON.stringify(r); };

/**
 * @returns {{ action, iterations, ms, stats: [{action, n, value}] }}
 * Corta por tiempo (`timeMs`) o por cantidad de iteraciones (`iterations`), lo que llegue primero.
 */
export function search({ game, bots, view, seat, rng = createRng(), timeMs = 1000, iterations = Infinity, c = 0.8, now = () => Date.now() }) {
  const legal = bots.legal || ((st, s) => game.legalActions(st, s).filter(a => a.type !== 'undo'));
  const t0 = now(), root = mk(null, null, seat), nSeats = game.nSeats ? game.nSeats(view) : (view.players?.length ?? 2);
  let it = 0, rootActs = null;
  // la jugada: si solo hay una, no hace falta pensar
  const first = bots.determinize(view, seat, rng); rootActs = legal(first, seat);
  if (rootActs.length <= 1) return { action: rootActs[0] ?? null, iterations: 0, ms: 0, stats: [] };

  while (it < iterations && (it < 8 || now() - t0 < timeMs)) {
    const st = it === 0 ? first : bots.determinize(view, seat, rng);
    simulate(st);
    it++;
  }
  const stats = [...root.kids.values()].map(k => ({ action: k.action, n: k.n, value: k.n ? k.w / k.n : 0 })).sort((a, b) => b.n - a.n || b.value - a.value);
  return { action: stats[0]?.action ?? rootActs[0], iterations: it, ms: now() - t0, stats };

  function mk(action, parent, player) { return { action, parent, player, n: 0, w: 0, avail: 0, kids: new Map() }; }
  function simulate(st) {
    let node = root; const path = [];
    // ── selección y expansión ──
    for (let guard = 0; guard < 400; guard++) {
      if (game.isOver(st)) break;
      const actors = game.actors(st); if (!actors.length) break;
      const who = actors.includes(seat) && node === root ? seat : actors[0];
      const acts = legal(st, who); if (!acts.length) break;
      const keyed = acts.map(a => [keyOf(a), a]);
      for (const [k] of keyed) { const kid = node.kids.get(k); if (kid) kid.avail++; }
      const fresh = keyed.filter(([k]) => !node.kids.has(k));
      let pickK, pickA;
      if (fresh.length) {
        [pickK, pickA] = fresh[rng.int(fresh.length)]; const kid = mk(pickA, node, who); kid.avail = 1; node.kids.set(pickK, kid);
        if (bots.prior && node === root) { const pv = bots.prior(st, pickA, who, rng); if (Number.isFinite(pv)) { const pn = bots.priorVisits ?? PRIOR_VISITS; kid.n = pn; kid.w = pn * pv; } }
      }
      else {
        let best = -Infinity;
        for (const [k, a] of keyed) { const kid = node.kids.get(k), u = kid.w / kid.n + c * Math.sqrt(Math.log(kid.avail + 1) / kid.n); if (u > best) { best = u; pickK = k; pickA = a; } }
      }
      const kid = node.kids.get(pickK);
      const next = game.applyAction(st, { ...pickA, by: who }, rng);
      if (!next || next === st) { node.kids.delete(pickK); break; } // jugada inválida en esta determinización
      st = next; node = kid; path.push(kid);
      if (kid.n === 0) break; // recién expandido: a simular
    }
    // ── simulación ──
    let depth = bots.rolloutDepth ? bots.rolloutDepth(st) : 6;
    while (depth-- > 0 && !game.isOver(st)) {
      const actors = game.actors(st); if (!actors.length) break;
      const who = actors[0], a = bots.rolloutPolicy ? bots.rolloutPolicy(st, who, rng) : (l => l[rng.int(l.length)])(legal(st, who));
      if (!a) break;
      const next = game.applyAction(st, { ...a, by: who }, rng);
      if (!next || next === st) break;
      st = next;
    }
    // ── premio para cada jugador ──
    const reward = new Array(nSeats); for (let i = 0; i < nSeats; i++) reward[i] = bots.evaluate(st, i);
    for (const k of path) { k.n++; k.w += reward[k.player] ?? 0; }
    root.n++;
  }
}

/**
 * Presupuesto de tiempo adaptativo: una sola jugada no se piensa; con pocas se piensa poco; con muchas, hasta el tope.
 * @param maxMs tope configurable (5000–10000; por defecto 8000)
 */
export function budgetFor(nLegal, maxMs = 8000) {
  if (nLegal <= 1) return 0;
  return Math.min(maxMs, Math.round(500 + 350 * Math.min(nLegal, 40)));
}
