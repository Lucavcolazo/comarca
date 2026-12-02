// games/isla/bots.js — lo que la IA necesita saber de La Isla. Sin DOM ni red.
//
// determinize(vista, asiento, rng): arma una mesa posible desde lo que ese jugador ve. Las manos ajenas no se ven, pero sí cuántas
//   cartas tiene cada uno y cuántas de cada recurso hay en total fuera de la reserva y de mi mano: se reparten al azar esas cartas
//   (así la mesa es coherente con todo lo que se ve). Lo mismo con las cartas de desarrollo.
// evaluate(estado, asiento): [0,1] qué tan bien va (puntos, producción, mano, ruta).
// policy(estado, asiento, nivel, rng): la jugada de los niveles fácil y medio.
import * as R from './rules.js';
import { shuffle } from '../../core/rng.js';

const TOTAL = { base: { res: 19, dev: { knight: 14, vp: 5, road: 2, plenty: 2, monopoly: 2 } }, grande: { res: 24, dev: { knight: 20, vp: 5, road: 3, plenty: 3, monopoly: 3 } } };

export function determinize(view, seat, rng) {
  const st = JSON.parse(JSON.stringify(view)), T = TOTAL[st.layout] || TOTAL.base, N = st.players.length;
  const mine = seat != null && seat >= 0 ? st.players[seat] : null;
  // recursos escondidos: el total de cada uno menos lo que está en la reserva y en mi mano
  const hidden = []; for (const r of R.RES) for (let k = st.bank[r] + (mine?.res?.[r] ?? 0); k < T.res; k++) hidden.push(r);
  const others = st.players.map((p, i) => i).filter(i => st.players[i].res === null);
  shuffle(rng, hidden);
  // quien propuso un trato tiene lo que ofrece: esas cartas van primero a su mano
  const o = st.offer && !st.offer.hidden ? st.offer : null, payer = o ? o.by : -1, owed = o ? (o.by === st.cur ? o.give : o.get) : {};
  for (const i of others) {
    const p = st.players[i], n = p.n ?? 0; p.res = Object.fromEntries(R.RES.map(r => [r, 0]));
    let k = 0;
    if (i === payer) for (const [r, c] of Object.entries(owed)) for (let j = 0; j < c && k < n; j++) { const at = hidden.lastIndexOf(r); if (at < 0) break; hidden.splice(at, 1); p.res[r]++; k++; }
    for (; k < n; k++) p.res[hidden.length ? hidden.pop() : R.RES[rng.int(5)]]++;
    delete p.n;
  }
  // cartas de desarrollo: se descuentan las mías y los caballeros ya jugados; el resto se reparte entre las ajenas y el mazo
  const pool = Object.entries(T.dev).flatMap(([k, c]) => Array(c).fill(k));
  const take = k => { const j = pool.indexOf(k); if (j >= 0) pool.splice(j, 1); };
  if (st.playedDev) for (const k of st.playedDev) take(k); // mazo oculto: se anotan todas las jugadas
  else for (const p of st.players) for (let j = 0; j < (p.knights || 0); j++) take('knight');
  for (const p of st.players) for (const d of p.dev) if (d.k) take(d.k); // las mías y las cartas de punto ya mostradas
  shuffle(rng, pool);
  for (const i of others) for (const d of st.players[i].dev) if (!d.k) d.k = pool.length ? pool.pop() : 'knight';
  st.devDeck = []; for (let k = 0; k < (st.devDeckCount ?? 0); k++) st.devDeck.push(pool.length ? pool.pop() : 'knight');
  for (const p of st.players) delete p.tok; // las tapadas ya cuentan en las cartas de cada uno (las mías que sé, ya están a la vista)
  st.log = []; st.events = []; // para pensar no hace falta el historial (y copiar el estado sale más barato)
  delete st.devDeckCount; delete st.seat; delete st.mental; // para pensar alcanza con el mazo de siempre (con cartas posibles)
  if (st.offer?.hidden) st.offer = null;
  return st;
}

// ───────── evaluación ─────────
const sigmoid = x => 1 / (1 + Math.exp(-x));
const PIPS = n => (n ? 6 - Math.abs(7 - n) : 0);
function production(st, i) {
  const T = R.topo(st.layout); let s = 0;
  for (const [v, b] of Object.entries(st.buildings)) {
    if (b.pl !== i) continue;
    for (const h of T.verts[v].hexes) { const x = st.hexes[h]; if (R.TERRAIN[x.t].res && h !== st.robber) s += PIPS(x.n) * (b.city ? 2 : 1); }
  }
  return s;
}
/** Qué tan cerca está de poder pagar lo que más le conviene construir (0 a 1). */
function coverage(p, st) {
  let best = 0;
  for (const [k, cost] of Object.entries({ city: R.COST.city, settlement: R.COST.settlement, dev: R.COST.dev })) {
    const tot = Object.values(cost).reduce((a, b) => a + b, 0), have = Object.entries(cost).reduce((a, [r, c]) => a + Math.min(c, p.res[r]), 0);
    if (k === 'city' && !Object.values(st.buildings).some(b => b.pl === st.players.indexOf(p) && !b.city)) continue;
    best = Math.max(best, have / tot);
  }
  return best;
}
/** El mejor lugar donde podría fundar un pueblo ahora mismo (los caminos que abren lugares valen). */
function reach(st, i) {
  if (st.players[i].left.settlement <= 0) return 0;
  let best = 0; for (const v of R.settlementSpots(st, i)) best = Math.max(best, spot(st, v));
  return best;
}
function metric(st, i) {
  const p = st.players[i];
  return 10 * R.vp(st, i, true) + 0.45 * reach(st, i) + 0.55 * production(st, i) + 0.5 * R.handSize(p) + 2.2 * coverage(p, st) + 0.15 * R.roadLength(st, i) + 0.4 * p.knights + 0.8 * p.dev.filter(d => d.k !== 'vp').length;
}
export function evaluate(st, seat) {
  if (st.phase === 'over') return st.winner === seat ? 1 : 0;
  const me = metric(st, seat); let rival = -Infinity;
  for (let i = 0; i < st.players.length; i++) if (i !== seat) rival = Math.max(rival, metric(st, i));
  return sigmoid((me - rival) / 14);
}

/** Las jugadas que mira la IA: las de las reglas sin las ofertas de a montones, más la mejor oferta que se le ocurre (si hay). */
const baseLegal = (st, seat) => R.legalActions(st, seat, { offers: false }).filter(a => a.type !== 'undo');
export function legal(st, seat) {
  const L = baseLegal(st, seat);
  if (canOffer(st, seat)) { const o = offerIdea(st, seat); if (o) L.splice(L.length - 1, 0, o); } // antes de 'end'
  return L;
}

// ───────── jugadas ─────────
const spot = (st, v) => { const T = R.topo(st.layout), rs = new Set(); let s = 0; for (const h of T.verts[v].hexes) { const x = st.hexes[h]; s += PIPS(x.n); if (R.TERRAIN[x.t].res) rs.add(R.TERRAIN[x.t].res); } return s + rs.size * 1.5; };

// ───────── metas y tratos ─────────
// Cada bot (medio o ultra) mira qué le conviene construir (su "meta"), qué le falta y qué le sobra. Con eso:
//  · propone tratos a los demás: da algo que le sobra por algo que le falta, a quien más produce eso que le falta;
//  · cambia con la reserva cuando así completa la meta en este turno (o cuando tiene demasiadas cartas y le puede tocar un 7);
//  · responde los tratos que le proponen: acepta si lo acerca a su meta, contraoferta una vez si le falta otra cosa,
//    y nunca ayuda a quien está por ganar.
const total = o => R.RES.reduce((a, r) => a + (o?.[r] || 0), 0);
const MAX_TRIES = 2; // propuestas por turno (más que eso cansa a una persona)
/** Lo que le conviene construir, de lo que puede: [{k, cost, v}] de más a menos valioso. */
export function goals(st, seat) {
  const P = st.players[seat], out = [];
  if (R.citySpots(st, seat).length) out.push({ k: 'city', cost: R.COST.city, v: 10 });
  const sp = R.settlementSpots(st, seat);
  if (sp.length) out.push({ k: 'settlement', cost: R.COST.settlement, v: 9 + Math.max(...sp.map(v => spot(st, v))) / 20 });
  else if (P.left.settlement > 0 && R.roadSpots(st, seat).length) out.push({ k: 'road', cost: R.COST.road, v: 5 }); // un camino que abra lugar
  if ((st.devDeck?.length ?? st.devDeckCount ?? 0) > 0) out.push({ k: 'dev', cost: R.COST.dev, v: 4 });
  return out.sort((a, b) => b.v - a.v);
}
const missing = (res, cost) => Object.fromEntries(R.RES.map(r => [r, Math.max(0, (cost[r] || 0) - res[r])]));
const spare = (res, cost) => Object.fromEntries(R.RES.map(r => [r, Math.max(0, res[r] - (cost[r] || 0))]));
/** Cuánto produce `i` de un recurso (suma de probabilidades de los números de los hexágonos que toca). */
function produces(st, i, r) {
  const T = R.topo(st.layout); let s = 0;
  for (const [v, b] of Object.entries(st.buildings)) if (b.pl === i) for (const h of T.verts[v].hexes) { const x = st.hexes[h]; if (R.TERRAIN[x.t].res === r && h !== st.robber) s += PIPS(x.n) * (b.city ? 2 : 1); }
  return s;
}
/** Cambios con la reserva que completan `cost` con lo que sobra (o null si no alcanza). */
function bankRoute(st, seat, res, cost) {
  const rt = R.ratios(st, seat), m = missing(res, cost), sp = spare(res, cost), bank = { ...st.bank }, out = [];
  for (let guard = 0; total(m) > 0 && guard < 6; guard++) {
    const get = R.RES.filter(r => m[r] > 0 && bank[r] > 0)[0]; if (!get) return null;
    const give = R.RES.filter(r => sp[r] >= rt[r]).sort((a, b) => sp[b] / rt[b] - sp[a] / rt[a])[0]; if (!give) return null;
    sp[give] -= rt[give]; m[get]--; bank[get]--; out.push({ type: 'bank', give, get });
  }
  return total(m) ? null : out;
}
/** Qué tan buena es una mano para `seat`: lo cerca que deja de sus metas (contando lo que se puede cambiar en la reserva). */
export function handValue(st, seat, res) {
  const rt = R.ratios(st, seat); let best = 0;
  for (const g of goals(st, seat)) {
    const tot = total(g.cost), m = missing(res, g.cost), sp = spare(res, g.cost);
    const viaBank = R.RES.reduce((a, r) => a + Math.floor(sp[r] / rt[r]), 0);
    const prog = (tot - total(m) + Math.min(total(m), viaBank) * 0.8) / tot;
    best = Math.max(best, g.v * prog * prog);
  }
  const n = total(res);
  return best + 0.12 * n - (n > 7 ? 0.5 * (n - 7) : 0);
}
const publicVp = (st, i) => R.vp(st, i, false);
const nearWin = (st, i) => publicVp(st, i) >= (st.target ?? 10) - 2;
/** Cuánto gana `seat` dando `give` y recibiendo `get` (negativo: pierde). */
function tradeGain(st, seat, give, get) {
  const res = { ...st.players[seat].res };
  for (const [r, k] of Object.entries(give)) { res[r] -= k; if (res[r] < 0) return -Infinity; }
  for (const [r, k] of Object.entries(get)) res[r] += k;
  return handValue(st, seat, res) - handValue(st, seat, st.players[seat].res);
}
const canOffer = (st, seat) => st.phase === 'main' && seat === st.cur && !st.offer && !st.pairedTurn && (st.tries?.length ?? 0) < MAX_TRIES;
const sameTry = (t, to, give, get) => t.to === to && JSON.stringify(t.give) === JSON.stringify(give) && JSON.stringify(t.get) === JSON.stringify(get);
/** La oferta que más le conviene hacer ahora a otro jugador (o null). */
export function offerIdea(st, seat) {
  const P = st.players[seat], tries = st.tries || [];
  for (const g of goals(st, seat).slice(0, 2)) {
    const m = missing(P.res, g.cost); if (!total(m)) continue;
    const sp = spare(P.res, g.cost);
    const gives = R.RES.filter(r => sp[r] > 0).sort((a, b) => sp[b] - sp[a]);
    for (const want of R.RES.filter(r => m[r] > 0)) for (const give of gives) {
      const partners = st.players.map((_, i) => i).filter(i => i !== seat && !nearWin(st, i) && R.handSize(st.players[i]) > 0)
        .sort((a, b) => produces(st, b, want) - produces(st, a, want));
      for (const to of partners) for (const k of [1, 2]) {
        if (k > sp[give] || (k === 2 && sp[give] < 3)) continue; // 2 por 1 solo si sobra mucho
        const gv = { [give]: k }, gt = { [want]: 1 };
        if (tries.some(t => sameTry(t, to, gv, gt))) continue;
        if (tradeGain(st, seat, gv, gt) <= 0.05) continue;
        return { type: 'offer', to, give: gv, get: gt };
      }
    }
  }
  return null;
}
/** Respuesta de `seat` al trato pendiente: aceptar, contraofertar (una vez) o rechazar. */
export function respond(st, seat, level, rng) {
  const o = st.offer, L = R.legalActions(st, seat, { offers: false }), canAccept = L.some(a => a.type === 'accept');
  if (level === 'facil') return canAccept && rng.int(2) ? { type: 'accept' } : { type: 'reject' };
  // lo que da y lo que recibe `seat` (la oferta está escrita desde el jugador del turno)
  const iAmCur = seat === st.cur, partner = iAmCur ? o.to : st.cur;
  const myGive = iAmCur ? o.give : o.get, myGet = iAmCur ? o.get : o.give;
  if (canAccept && !nearWin(st, partner) && tradeGain(st, seat, myGive, myGet) > 0.05) return { type: 'accept' };
  // contraoferta: le doy lo que me pide, pero a cambio de lo que a mí me falta
  if (!iAmCur && o.id === 1 && !nearWin(st, partner) && total(o.get) <= 2) {
    for (const g of goals(st, seat).slice(0, 2)) {
      const m = missing(st.players[seat].res, g.cost);
      for (const want of R.RES.filter(r => m[r] > 0 && !o.get[r])) {
        const give = { [want]: 1 };
        if (tradeGain(st, seat, o.get, give) > 0.05) return { type: 'counter', give, get: { ...o.get } };
      }
    }
  }
  return { type: 'reject' };
}
/** El siguiente paso hacia la meta cuando no hay nada mejor que hacer: un trato, un cambio con la reserva o null. */
export function planStep(st, seat, { players = true } = {}) {
  const P = st.players[seat];
  for (const g of goals(st, seat).slice(0, 2)) {
    if (!total(missing(P.res, g.cost))) continue;
    if (players && canOffer(st, seat)) { const o = offerIdea(st, seat); if (o) return o; }
    const route = bankRoute(st, seat, P.res, g.cost); if (route) return route[0];
  }
  // con muchas cartas (un 7 se lleva la mitad): convertir lo que sobra en algo que falte, aunque no complete nada
  if (R.handSize(P) > 7) {
    const g = goals(st, seat)[0]; if (!g) return null;
    const m = missing(P.res, g.cost), sp = spare(P.res, g.cost), rt = R.ratios(st, seat);
    const give = R.RES.find(r => sp[r] >= rt[r]), get = R.RES.find(r => m[r] > 0 && st.bank[r] > 0);
    if (give && get) return { type: 'bank', give, get };
  }
  return null;
}

/** Jugada rápida y razonable (sirve para simular y para los niveles de la IA). */
export function quickMove(st, seat, rng, { greedy = true } = {}) {
  const L = baseLegal(st, seat); if (!L.length) return null; // (sin ofertas a otros: es para simular rápido)
  const by = t => L.filter(a => a.type === t);
  const rnd = l => l[rng.int(l.length)];
  switch (st.phase) {
    case 'setup': {
      if (by('settlement').length) return by('settlement').reduce((b, a) => (spot(st, a.v) + rng.int(100) * 1e-3 > spot(st, b.v) ? a : b));
      return rnd(by('road'));
    }
    case 'robber': {
      const h = L.filter(a => a.type === 'robber'), score = a => { let s = 0; for (const v of R.topo(st.layout).hexes[a.h].verts) { const b = st.buildings[v]; if (b) s += (b.pl === seat ? -3 : 1) * (b.city ? 2 : 1); } return s * PIPS(st.hexes[a.h].n) + rng.int(100) * 1e-3; };
      return h.reduce((b, a) => (score(a) > score(b) ? a : b));
    }
    case 'discard': return rnd(L);
    case 'steal': return rnd(L);
    case 'roll': return L.find(a => a.type === 'roll') || rnd(L);
    case 'order': return L.find(a => a.type === 'roll') || rnd(L);
  }
  if (st.offer && R.offerResponder(st) === seat) return respond(st, seat, 'medio', rng);
  const buildC = by('build').filter(a => a.what === 'city'), buildS = by('build').filter(a => a.what === 'settlement'), buildR = by('build').filter(a => a.what === 'road');
  if (buildC.length) return rnd(buildC);
  if (buildS.length) return buildS.reduce((b, a) => (spot(st, a.v) > spot(st, b.v) ? a : b));
  const dev = by('buyDev'); if (dev.length && st.players[seat].res.trigo + st.players[seat].res.piedra + st.players[seat].res.lana >= 4) return dev[0];
  const play = by('playDev'); if (play.length) { const k = play.find(a => a.k === 'knight'); if (k) return k; }
  if (buildR.length && st.players[seat].left.settlement > 0 && !R.settlementSpots(st, seat).length && R.roadLength(st, seat) < 9) return rnd(buildR);
  // cambiar con la reserva cuando así completa su meta (en las simulaciones no propone tratos a otros: sale caro y es incierto)
  if (greedy && (st.phase === 'main' || st.phase === 'paired')) { const t = planStep(st, seat, { players: false }); if (t && L.some(a => a.type === t.type && a.give === t.give && a.get === t.get)) return t; }
  return L.find(a => a.type === 'end') || rnd(L);
}

export function policy(st, seat, level, rng) {
  const L = legal(st, seat); if (!L.length) return null;
  if (L.length === 1) return L[0];
  // un trato que me toca responder
  if (st.offer && st.phase === 'main' && R.offerResponder(st) === seat) return respond(st, seat, level, rng);
  // fácil: casi azar (3 de cada 10 jugadas son un error cualquiera; el resto, jugadas de las que construyen, pero sin comerciar)
  if (level === 'facil') {
    if (rng.int(10) < 3) return L[rng.int(L.length)];
    const noTrade = L.filter(a => !['bank', 'offer', 'counter'].includes(a.type));
    return noTrade[rng.int(noTrade.length)];
  }
  // medio: la mejor jugada de un paso según la evaluación (los tratos van aparte: un paso no alcanza para ver qué valen)
  let bv = -Infinity, ba = L[0];
  for (const a of L) {
    if (a.type === 'bank' || a.type === 'offer') continue;
    const next = R.applyAction(st, { ...a, by: seat }, rng);
    if (!next || next === st) continue;
    const v = evaluate(next, seat) + rng.int(1000) * 1e-7 + (a.type === 'end' ? -1e-4 : 0);
    if (v > bv) { bv = v; ba = a; }
  }
  // si lo mejor es terminar el turno, antes ve si con un trato o un cambio con la reserva llega a su meta
  if (ba.type === 'end' && (st.phase === 'main' || st.phase === 'paired')) return planStep(st, seat) || ba;
  return ba;
}

/**
 * Primera opinión de la búsqueda (nivel ultra): la jugada que haría el nivel medio vale más de entrada. La búsqueda la cambia solo
 * si las simulaciones muestran algo mejor. (Se calcula una vez por situación: el medio no depende de las manos ajenas.)
 */
const medioPick = new Map();
export function prior(st, a, seat, rng) {
  const key = [seat, st.turn, st.phase, JSON.stringify(st.players[seat].res), st.offer?.id ?? 0, Object.keys(st.buildings).length, Object.keys(st.roads).length, st.players[seat].dev.length, st.robber, (st.tries || []).length].join('|');
  if (!medioPick.has(key)) { if (medioPick.size > 2000) medioPick.clear(); medioPick.set(key, JSON.stringify(policy(st, seat, 'medio', rng) ?? null)); }
  const { by, ...r } = a;
  return medioPick.get(key) === JSON.stringify(r) ? 0.85 : 0.45;
}
/** Situaciones que el nivel ultra no busca: responder un trato lo decide con su regla de metas (las simulaciones lo hacían aceptar tratos malos). */
export function fixed(st, seat, rng) {
  if (st.offer && st.phase === 'main' && R.offerResponder(st) === seat) return respond(st, seat, 'medio', rng);
  return null;
}

/** Simulaciones del nivel ultra: unas tres rondas con jugadas rápidas y se evalúa. */
export const rolloutDepth = st => 9 * st.players.length;
export const rolloutPolicy = (st, seat, rng) => quickMove(st, seat, rng);
// Casi todo lo que importa es público: de lo pensado mientras juegan los demás se conserva bastante.
export const reuse = 0.6;
