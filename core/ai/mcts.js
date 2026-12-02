// core/ai/mcts.js — búsqueda de jugadas genérica (ISMCTS: Monte Carlo con información oculta), para cualquier juego del contrato.
//
// Un bot NO hace trampa: la búsqueda arranca de `view(estado, asiento)` (lo que ese jugador ve) y, para cada simulación,
// el juego le arma ("determiniza") un estado completo posible: reparte al azar lo que no se ve de forma coherente con lo que sí se ve.
// El árbol es de un solo observador: los nodos se identifican por la secuencia de jugadas y cada jugador del árbol elige
// maximizando su propio premio (el de los demás también cuenta: así modela rivales que juegan para ganar, no para perder).
//
// La búsqueda se puede seguir de a pedazos y reaprovechar: mientras juegan los demás el bot "piensa" (`step`), y cuando alguien juega
// `advance(jugada, vistaNueva)` se queda con la rama de esa jugada (con menos peso, porque ahora se sabe más) y sigue desde ahí.
//
// Lo que cada juego le da (en games/<id>/bots.js):
//   determinize(vista, asiento, rng) → estado completo posible
//   evaluate(estado, asiento)        → [0,1] qué tan bien va ese asiento (1 = ganó)
//   legal(estado, asiento)           → (opcional) jugadas a considerar; por defecto game.legalActions sin 'undo'
//   rolloutDepth(estado)             → (opcional) cuántas jugadas simular antes de evaluar (Infinity = hasta el final)
//   rolloutPolicy(estado, asiento, rng) → (opcional) jugada rápida para simular; por defecto al azar
//   prior(estado, jugada, asiento, rng)  → (opcional) [0,1] una primera opinión de cada jugada de la raíz; vale como unas visitas de arranque
//   rootWidth                        → (opcional) con muchas jugadas posibles, la raíz solo mira las `rootWidth` mejores según `prior`
//                                       (así el tiempo se gasta en mirar adelante las buenas y no en probar todas una vez)
//   reuse                            → (opcional) cuánto se conserva de lo pensado al cambiar de raíz: 1 todo, 0 nada (por defecto 0.5).
//                                       Si entre una jugada y la siguiente sale algo al azar que cambia lo que se puede hacer (una ficha
//                                       nueva), conviene poco.
import { createRng } from '../rng.js';

const PRIOR_VISITS = 6;
const keyOf = a => { const { by, ...r } = a; return JSON.stringify(r); };

/** Una búsqueda que se puede seguir de a pedazos. Ver `search` para el uso de una sola vez. */
export function createSearch({ game, bots, view, seat, rng = createRng(), c = 0.8, now = () => Date.now(), reuse = bots.reuse ?? 0.5 }) {
  const legal = bots.legal || ((st, s) => game.legalActions(st, s).filter(a => a.type !== 'undo'));
  let root = mk(null, null, seat), cur = view, total = 0, spent = 0, rootKeys = null;
  const rootPrior = new Map(); // opinión de cada jugada de la raíz (se calcula una sola vez por raíz)
  const nSeats = () => (game.nSeats ? game.nSeats(cur) : (cur.players?.length ?? 2));
  const api = {
    seq: 0,
    get iterations() { return total; },
    /** Milisegundos que lleva pensando la raíz actual (con lo heredado, a menor peso). */
    get spent() { return spent; },
    get view() { return cur; },
    /** Sigue buscando `timeMs` (o `iterations`). `first` es un estado ya determinizado para la primera simulación. */
    step({ timeMs = 50, iterations = Infinity, minIts = 0, first = null } = {}) {
      const t0 = now(); let it = 0;
      while (it < iterations && (it < minIts || now() - t0 < timeMs)) { simulate(it === 0 && first ? first : bots.determinize(cur, seat, rng)); it++; total++; }
      spent += now() - t0; return it;
    },
    /** La partida avanzó con `action` (de quien sea): la raíz pasa a ser esa rama y la vista, la nueva. */
    advance(action, newView) {
      const kid = root.kids.get(keyOf(action)); cur = newView;
      rootKeys = null; rootPrior.clear();
      if (!kid) { root = mk(null, null, seat); spent = 0; return false; }
      for (const stack = [kid]; stack.length;) { const x = stack.pop(); x.n *= reuse; x.w *= reuse; x.avail *= reuse; for (const k of x.kids.values()) stack.push(k); }
      kid.parent = null; root = kid; spent *= reuse; return true;
    },
    /** La vista cambió sin que se jugara nada que cuente (por ejemplo, se miró de nuevo): se busca con la nueva. */
    setView(v) { cur = v; },
    result() {
      const stats = [...root.kids.values()].map(k => ({ action: k.action, n: k.n, value: k.n ? k.w / k.n : 0 })).sort((a, b) => b.n - a.n || b.value - a.value);
      return { action: stats[0]?.action ?? null, stats };
    },
    get nodes() { let n = 0; for (const stack = [root]; stack.length;) { const x = stack.pop(); n++; for (const k of x.kids.values()) stack.push(k); } return n; },
  };
  return api;

  function mk(action, parent, player) { return { action, parent, player, n: 0, w: 0, avail: 0, kids: new Map() }; }
  function prime(kid, st, who, a) {
    if (kid.primed || !bots.prior) return;
    kid.primed = true; const k = keyOf(a), pv = rootPrior.has(k) ? rootPrior.get(k) : bots.prior(st, a, who, rng);
    if (Number.isFinite(pv)) { const pn = bots.priorVisits ?? PRIOR_VISITS; kid.n += pn; kid.w += pn * pv; }
  }
  function simulate(st) {
    let node = root; const path = [];
    // ── selección y expansión ──
    for (let guard = 0; guard < 400; guard++) {
      if (game.isOver(st)) break;
      const actors = game.actors(st); if (!actors.length) break;
      const who = actors.includes(seat) && node === root ? seat : actors[0];
      const acts = legal(st, who); if (!acts.length) break;
      let keyed = acts.map(a => [keyOf(a), a]);
      if (node === root && bots.rootWidth && bots.prior && keyed.length > bots.rootWidth) {
        if (!rootKeys) {
          for (const [k, a] of keyed) if (!rootPrior.has(k)) rootPrior.set(k, bots.prior(st, a, who, rng));
          rootKeys = new Set(keyed.slice().sort((x, y) => rootPrior.get(y[0]) - rootPrior.get(x[0])).slice(0, bots.rootWidth).map(([k]) => k));
        }
        const f = keyed.filter(([k]) => rootKeys.has(k)); if (f.length) keyed = f;
      }
      for (const [k] of keyed) { const kid = node.kids.get(k); if (kid) kid.avail++; }
      const fresh = keyed.filter(([k]) => !node.kids.has(k));
      let pickK, pickA;
      if (fresh.length) {
        [pickK, pickA] = fresh[rng.int(fresh.length)]; const kid = mk(pickA, node, who); kid.avail = 1; node.kids.set(pickK, kid);
        if (node === root) prime(kid, st, who, pickA);
      }
      else {
        if (node === root && bots.prior) for (const [k, a] of keyed) prime(node.kids.get(k), st, who, a); // ramas heredadas de una raíz anterior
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
    const n = nSeats(), reward = new Array(n); for (let i = 0; i < n; i++) reward[i] = bots.evaluate(st, i);
    for (const k of path) { k.n++; k.w += reward[k.player] ?? 0; }
    root.n++;
  }
}

/**
 * @returns {{ action, iterations, ms, stats: [{action, n, value}] }}
 * Corta por tiempo (`timeMs`) o por cantidad de iteraciones (`iterations`), lo que llegue primero.
 */
export function search({ game, bots, view, seat, rng = createRng(), timeMs = 1000, iterations = Infinity, c = 0.8, now = () => Date.now() }) {
  const legal = bots.legal || ((st, s) => game.legalActions(st, s).filter(a => a.type !== 'undo'));
  const t0 = now();
  // la jugada: si solo hay una, no hace falta pensar
  const first = bots.determinize(view, seat, rng), rootActs = legal(first, seat);
  if (rootActs.length <= 1) return { action: rootActs[0] ?? null, iterations: 0, ms: 0, stats: [] };
  const s = createSearch({ game, bots, view, seat, rng, c, now });
  const it = s.step({ timeMs, iterations, minIts: 8, first }), r = s.result();
  return { action: r.action ?? rootActs[0], iterations: it, ms: now() - t0, stats: r.stats };
}

/**
 * Presupuesto de tiempo: una sola jugada no se piensa; si hay para elegir, se usa todo el tiempo configurado
 * (antes, con pocas jugadas pensaba mucho menos y el tope casi nunca se usaba).
 * @param maxMs tope configurable (5000–10000; por defecto 10000)
 */
export function budgetFor(nLegal, maxMs = 10000) {
  return nLegal <= 1 ? 0 : maxMs;
}
