// games/comarca/bots.js — lo que la IA necesita saber de Comarca. Sin DOM ni red: corre en el navegador, en un Worker y en Node.
//
// determinize(vista, asiento, rng): arma un estado completo posible desde lo que ese jugador ve. En Comarca casi no hay
//   información oculta: las fichas que faltan salir son una bolsa sin orden y la vista dice cuántas quedan de cada una.
// evaluate(estado, asiento): [0,1]. Los puntos que tendría cada uno si la partida terminara ahora, más el valor de los seguidores libres.
// policy(estado, asiento, nivel, rng): la jugada de los niveles fácil y medio.
import * as R from './rules.js';
import { shuffle } from '../../core/rng.js';

// con las claves ordenadas: el orden en que vienen en la vista no tiene que contar nada del orden del mazo
const expand = bag => Object.entries(bag || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).flatMap(([id, n]) => Array(n).fill(id));

export function determinize(view, seat, rng) {
  const st = JSON.parse(JSON.stringify(view));
  st.deck = shuffle(rng, expand(st.bag)); st.riverDeck = shuffle(rng, expand(st.riverBag));
  // los mensajes que quedan en el mazo no se ven: se reparten al azar entre los que no salieron
  st.msgDeck = shuffle(rng, [1, 2, 3, 4, 5, 6, 7, 8]).slice(0, view.msgLeft ?? 0);
  st.undo = null; st.noUndo = true; st.log = []; // para pensar no hace falta poder deshacer ni el historial (y así copiar el estado sale más barato)
  for (const k of ['bag', 'riverBag', 'msgLeft', 'left', 'canUndo', 'seat']) delete st[k];
  return st;
}

const sigmoid = x => 1 / (1 + Math.exp(-x));
/** Qué tan bien va `seat` (1 = ganó seguro). Usa el puntaje proyectado: lo que cobraría cada uno si terminara ya. */
export function evaluate(st, seat) {
  const s = R.projected(st), P = st.players;
  // un seguidor libre vale algo: se puede poner donde más conviene (menos al final, cuando ya no hay fichas)
  const left = Math.min(1, R.remaining(st) / 20);
  const score = i => s[i] + (P[i].meeples || 0) * 0.45 * left;
  let rival = -Infinity; for (let i = 0; i < s.length; i++) if (i !== seat) rival = Math.max(rival, score(i));
  const d = score(seat) - (s.length > 1 ? rival : 0), mean = s.reduce((a, b) => a + b, 0) / s.length;
  return sigmoid(d / 9 + (s[seat] - mean) / 30);
}

export const legal = (st, seat) => R.legalActions(st, seat).filter(a => a.type !== 'undo');

/** Valor de una jugada mirando un poco adelante: poner una ficha se evalúa con la mejor figura que se puede poner después. */
function lookahead(st, a, seat, rng) {
  const next = R.applyAction(st, { ...a, by: seat }, rng);
  if (!next || next === st) return -1;
  if (next.phase === 'meeple' && R.actor(next) === seat) {
    let best = -1;
    for (const m of legal(next, seat)) { const n2 = R.applyAction(next, { ...m, by: seat }, rng); if (n2 && n2 !== next) best = Math.max(best, evaluate(n2, seat)); }
    return best;
  }
  return evaluate(next, seat);
}

export function policy(st, seat, level, rng) {
  const acts = legal(st, seat); if (!acts.length) return null;
  if (acts.length === 1) return acts[0];
  if (level === 'rollout') { // simulaciones: codiciosa sobre pocas opciones y sin mirar adelante (tiene que ser rápida)
    const list = st.phase === 'place' ? shuffle(rng, [...acts]).slice(0, 4) : acts;
    let bv = -Infinity, ba = list[0];
    for (const a of list) { const n = R.applyAction(st, { ...a, by: seat }, rng); if (!n || n === st) continue; const v = evaluate(n, seat) + rng.int(1000) * 1e-9; if (v > bv) { bv = v; ba = a; } }
    return ba;
  }
  if (level === 'facil') {
    // casi azar: tres de cada diez jugadas son un error (cualquiera); el resto mira solo seis opciones al azar
    if (rng.int(10) < 3) return acts[rng.int(acts.length)];
    const sample = shuffle(rng, [...acts]).slice(0, 6);
    return best(sample);
  }
  return best(acts);
  function best(list) {
    let bv = -Infinity, ba = list[0];
    for (const a of list) { const v = lookahead(st, a, seat, rng) + rng.int(1000) * 1e-9; if (v > bv) { bv = v; ba = a; } }
    return ba;
  }
}

/** Primera opinión de cada jugada para la búsqueda: la misma mirada adelante del nivel medio. */
export const prior = (st, a, seat, rng) => lookahead(st, a, seat, rng);

/** Simulaciones del nivel ultra: cortas, salvo al final de la partida, donde se juega hasta el último punto. */
export const rolloutDepth = st => (R.remaining(st) <= 5 ? Infinity : 6);
export const rolloutPolicy = (st, seat, rng) => policy(st, seat, 'rollout', rng);
export const priorVisits = 12;
// Muchas veces hay 30 o más lugares para la ficha: la búsqueda mira a fondo solo los mejores según la primera opinión.
export const rootWidth = 8;
// Entre una jugada y la siguiente sale una ficha al azar y eso cambia casi todo lo que se puede hacer: de lo pensado antes se conserva muy poco.
export const reuse = 0.1;
