import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../games/isla/rules.js';
import { dice as rollsOf } from '../core/rng.js';

const P = n => Array.from({ length: n }, (_, i) => ({ name: 'J' + i, color: '#' + i + '00' }));

test('el tablero base tiene 19 hexágonos, 54 esquinas, 72 lados y 9 puertos', () => {
  const T = R.topo('base');
  assert.equal(T.hexes.length, 19); assert.equal(T.verts.length, 54); assert.equal(T.edges.length, 72); assert.equal(T.coast.length, 30);
  const st = R.newGame({ players: P(4), seed: 1 });
  assert.equal(st.harbors.length, 9);
  assert.equal(new Set(st.harbors.map(h => h.e)).size, 9);
  // ningún par de puertos comparte esquina
  const vs = st.harbors.flatMap(h => [T.edges[h.e].a, T.edges[h.e].b]);
  assert.equal(new Set(vs).size, vs.length);
});

test('el tablero grande (5-6 jugadores) tiene 30 hexágonos y 11 puertos', () => {
  const st = R.newGame({ players: P(6), seed: 3 });
  assert.equal(st.layout, 'grande'); assert.equal(st.hexes.length, 30); assert.equal(st.harbors.length, 11);
  assert.equal(st.hexes.filter(h => h.t === 'desierto').length, 2);
});

test('los 6 y 8 nunca quedan pegados y el bandido arranca en el desierto', () => {
  for (let seed = 1; seed < 40; seed++) {
    const st = R.newGame({ players: P(4), seed }), T = R.topo('base');
    const hot = i => st.hexes[i].n === 6 || st.hexes[i].n === 8;
    for (let i = 0; i < 19; i++) if (hot(i)) assert.ok(!T.hexes[i].near.some(hot), 'seed ' + seed);
    assert.equal(st.hexes[st.robber].t, 'desierto');
  }
});

function doSetup(st, picks) {
  // picks: lista de [vértice, lado] para cada paso de la serpiente
  for (const [v, e] of picks) {
    st = R.applyAction(st, { type: 'settlement', v });
    st = R.applyAction(st, { type: 'road', e: e ?? R.roadSpots(st)[0] });
  }
  return st;
}
// orden fijo 0,1,2,…: cada uno saca menos que el anterior
function skipOrder(st) { while (st.phase === 'order') st = R.applyAction(st, { type: 'roll' }, rollsOf(...[6, 6 - st.cur])); return st; }
function autoSetup(st) {
  st = skipOrder(st);
  while (st.phase === 'setup') {
    const v = R.settlementSpots(st)[0];
    st = R.applyAction(st, { type: 'settlement', v });
    st = R.applyAction(st, { type: 'road', e: R.roadSpots(st)[0] });
  }
  return st;
}

test('fundación en serpiente: 0,1,2,2,1,0 y el segundo pueblo cobra', () => {
  let st = skipOrder(R.newGame({ players: P(3), seed: 5 }));
  const order = [];
  while (st.phase === 'setup') {
    order.push(st.cur);
    const v = R.settlementSpots(st)[0];
    const before = R.handSize(st.players[st.cur]);
    const second = st.setup.i >= 3;
    st = R.applyAction(st, { type: 'settlement', v });
    const T = R.topo('base'), prod = T.verts[v].hexes.filter(h => st.hexes[h].t !== 'desierto').length;
    assert.equal(R.handSize(st.players[order.at(-1)]) - before, second ? prod : 0);
    st = R.applyAction(st, { type: 'road', e: R.roadSpots(st)[0] });
  }
  assert.deepEqual(order, [0, 1, 2, 2, 1, 0]);
  assert.equal(st.phase, 'roll'); assert.equal(st.cur, 0);
});

test('regla de distancia: no se puede fundar pegado a otro pueblo', () => {
  let st = skipOrder(R.newGame({ players: P(2), seed: 7 }));
  const T = R.topo('base');
  st = R.applyAction(st, { type: 'settlement', v: 10 });
  st = R.applyAction(st, { type: 'road', e: R.roadSpots(st)[0] });
  const nb = T.verts[10].adj[0];
  const s2 = R.applyAction(st, { type: 'settlement', v: nb });
  assert.equal(s2, st, 'no cambia nada');
  assert.ok(!R.settlementSpots(st).includes(nb));
});

test('tirar los dados reparte recursos; ciudad cobra 2', () => {
  let st = autoSetup(R.newGame({ players: P(2), seed: 11 }));
  const T = R.topo('base');
  // buscar un número que toque un edificio de J0
  const v = +Object.keys(st.buildings).find(k => st.buildings[k].pl === 0);
  const h = T.verts[v].hexes.find(h => st.hexes[h].n && h !== st.robber);
  st.buildings[v].city = true;
  const r = R.TERRAIN[st.hexes[h].t].res, before = st.players[0].res[r];
  const n = st.hexes[h].n, d = n <= 7 ? [1, n - 1] : [6, n - 6];
  st = R.applyAction(st, { type: 'roll' }, rollsOf(...d));
  assert.equal(st.phase, 'main');
  assert.ok(st.players[0].res[r] - before >= 2);
});

test('con 7: descartan la mitad, se mueve el bandido y se roba', () => {
  let st = autoSetup(R.newGame({ players: P(3), seed: 13 }));
  for (const r of R.RES) st.players[1].res[r] = 2; // 10 cartas
  st.players[2].res = { madera: 1, ladrillo: 1, lana: 1, trigo: 1, piedra: 1 };
  st = R.applyAction(st, { type: 'roll' }, rollsOf(...[3, 4]));
  assert.equal(st.phase, 'discard'); assert.deepEqual(R.actors(st), [1]);
  assert.equal(R.allowed(st, 0, { type: 'discard' }), false);
  const bad = R.applyAction(st, { type: 'discard', by: 1, res: { madera: 2 } });
  assert.equal(bad, st);
  st = R.applyAction(st, { type: 'discard', by: 1, res: { madera: 2, ladrillo: 2, lana: 1 } });
  assert.equal(R.handSize(st.players[1]), 5);
  assert.equal(st.phase, 'robber');
  // poner el bandido donde está el pueblo de J2
  const T = R.topo('base');
  const v2 = +Object.keys(st.buildings).find(k => st.buildings[k].pl === 2);
  const h = T.verts[v2].hexes.find(h => h !== st.robber);
  st = R.applyAction(st, { type: 'robber', h });
  if (st.phase === 'steal') st = R.applyAction(st, { type: 'steal', pl: 2 });
  assert.equal(st.phase, 'main');
  assert.equal(st.robber, h);
  assert.equal(R.handSize(st.players[2]) + R.handSize(st.players[0]) >= 5, true);
});

test('construir cuesta lo que tiene que costar y respeta las piezas', () => {
  let st = autoSetup(R.newGame({ players: P(2), seed: 17 }));
  st = R.applyAction(st, { type: 'roll' }, rollsOf(...[2, 3]));
  st.phase = 'main';
  const e = R.roadSpots(st)[0];
  assert.equal(R.applyAction(st, { type: 'build', what: 'road', e }), st, 'sin recursos no se puede');
  st.players[0].res = { madera: 5, ladrillo: 5, lana: 5, trigo: 5, piedra: 5 };
  const s2 = R.applyAction(st, { type: 'build', what: 'road', e });
  assert.equal(s2.players[0].res.madera, 4); assert.equal(s2.roads[e], 0); assert.equal(s2.players[0].left.road, 12);
  // ciudad
  const v = R.citySpots(s2)[0];
  const s3 = R.applyAction(s2, { type: 'build', what: 'city', v });
  assert.equal(s3.buildings[v].city, true); assert.equal(s3.players[0].res.piedra, 2); assert.equal(s3.players[0].res.trigo, 3);
  assert.equal(R.vp(s3, 0), 3);
});

test('camino más largo: 5 tramos dan +2 y un pueblo ajeno lo corta', () => {
  let st = R.newGame({ players: P(2), seed: 19 });
  const T = R.topo('base');
  // armar a mano un camino de 6 lados recorriendo el borde de un hexágono
  const h = T.hexes[9];
  st.phase = 'main'; st.turn = 3; st.cur = 0;
  st.buildings[h.verts[0]] = { pl: 0, city: false };
  st.players[0].res = { madera: 9, ladrillo: 9, lana: 0, trigo: 0, piedra: 0 };
  for (let k = 0; k < 5; k++) st = R.applyAction(st, { type: 'build', what: 'road', e: h.edges[k] });
  assert.equal(R.roadLength(st, 0), 5);
  assert.equal(st.longest?.pl, 0);
  assert.equal(R.vp(st, 0), 3);
  // un pueblo de J1 en el medio del camino lo corta
  st.buildings[h.verts[3]] = { pl: 1, city: false };
  assert.ok(R.roadLength(st, 0) < 5);
});

test('cartas de desarrollo: no se juegan el mismo turno; caballeros dan el ejército', () => {
  let st = autoSetup(R.newGame({ players: P(2), seed: 23 }));
  st = R.applyAction(st, { type: 'roll' }, rollsOf(...[2, 3])); st.phase = 'main';
  st.players[0].res = { madera: 0, ladrillo: 0, lana: 5, trigo: 5, piedra: 5 };
  st.devDeck = ['knight', 'knight', 'knight', 'monopoly'];
  st = R.applyAction(st, { type: 'buyDev' });
  assert.equal(st.players[0].dev.length, 1);
  assert.equal(R.canPlayDev(st, 'monopoly'), false, 'recién comprada');
  // pasar turnos
  for (let t = 0; t < 2; t++) {
    st = R.applyAction(st, { type: 'end' });
    st = R.applyAction(st, { type: 'roll' }, rollsOf(...[2, 3])); st.phase = 'main';
  }
  st.players[0].dev = [{ k: 'knight', t: 1 }, { k: 'knight', t: 1 }, { k: 'knight', t: 1 }];
  for (let i = 0; i < 3; i++) {
    st.devPlayed = false;
    st = R.applyAction(st, { type: 'playDev', k: 'knight' });
    assert.equal(st.phase, 'robber');
    st = R.applyAction(st, { type: 'robber', h: R.robberSpots(st)[0] });
    if (st.phase === 'steal') st = R.applyAction(st, { type: 'steal', pl: R.stealTargets(st)[0] });
  }
  assert.equal(st.army?.pl, 0);
});

test('monopolio y buena cosecha', () => {
  let st = autoSetup(R.newGame({ players: P(3), seed: 29 }));
  st = R.applyAction(st, { type: 'roll' }, rollsOf(...[2, 3])); st.phase = 'main'; st.turn = 5;
  st.players[0].dev = [{ k: 'monopoly', t: 1 }, { k: 'plenty', t: 1 }];
  st.players[1].res.trigo = 3; st.players[2].res.trigo = 2; const mine = st.players[0].res.trigo;
  st = R.applyAction(st, { type: 'playDev', k: 'monopoly', r: 'trigo' });
  assert.equal(st.players[0].res.trigo, mine + 5); assert.equal(st.players[1].res.trigo, 0);
  assert.equal(R.canPlayDev(st, 'plenty'), false, 'una sola carta por turno');
});

test('comercio con el banco 4:1 y puerto 3:1; oferta entre jugadores', () => {
  let st = autoSetup(R.newGame({ players: P(2), seed: 31 }));
  st = R.applyAction(st, { type: 'roll' }, rollsOf(...[2, 3])); st.phase = 'main';
  st.players[0].res = { madera: 4, ladrillo: 0, lana: 0, trigo: 0, piedra: 0 };
  st.harbors = [];
  st = R.applyAction(st, { type: 'bank', give: 'madera', get: 'piedra' });
  assert.equal(st.players[0].res.madera, 0); assert.equal(st.players[0].res.piedra, 1);
  // oferta
  st.players[0].res.lana = 2; st.players[1].res.trigo = 1;
  st = R.applyAction(st, { type: 'offer', to: 1, give: { lana: 2 }, get: { trigo: 1 } });
  assert.ok(st.offer);
  assert.equal(R.allowed(st, 1, { type: 'accept' }), true);
  assert.equal(R.allowed(st, 0, { type: 'accept' }), false, 'el que propuso no se acepta a sí mismo');
  st = R.applyAction(st, { type: 'accept', by: 1 });
  assert.equal(st.offer, null); assert.equal(st.players[0].res.trigo, 1); assert.equal(st.players[1].res.lana >= 2, true);
});

test('partidas al azar terminan sin romper nada', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const N = 2 + (seed % 5);
    let st = R.newGame({ players: P(N), seed, target: 8 });
    let rs = seed * 99;
    const pick = a => a[(rs = (rs * 1103515245 + 12345) & 0x7fffffff) % a.length];
    for (let step = 0; step < 30000 && st.phase !== 'over'; step++) {
      const p = st.players[st.cur];
      let a;
      if (st.phase === 'order') a = { type: 'roll' };
      else if (st.phase === 'setup') a = st.setup.need === 'settlement' ? { type: 'settlement', v: pick(R.settlementSpots(st)) } : { type: 'road', e: pick(R.roadSpots(st)) };
      else if (st.phase === 'roll') a = { type: 'roll' };
      else if (st.phase === 'discard') {
        const who = R.actors(st)[0], q = st.players[who], res = {}; let need = st.discard[who];
        for (const r of R.RES) { const k = Math.min(need, q.res[r]); res[r] = k; need -= k; }
        a = { type: 'discard', by: who, res };
      } else if (st.phase === 'robber') a = { type: 'robber', h: pick(R.robberSpots(st)) };
      else if (st.phase === 'steal') a = { type: 'steal', pl: pick(R.stealTargets(st)) };
      else if (st.phase === 'roads') a = { type: 'build', what: 'road', e: pick(R.roadSpots(st)) };
      else {
        const opts = [{ type: 'end' }];
        if (R.canPay(p, R.COST.city) && R.citySpots(st).length) opts.push({ type: 'build', what: 'city', v: pick(R.citySpots(st)) });
        if (R.canPay(p, R.COST.settlement) && R.settlementSpots(st).length) opts.push({ type: 'build', what: 'settlement', v: pick(R.settlementSpots(st)) });
        if (R.canPay(p, R.COST.road) && R.roadSpots(st).length) opts.push({ type: 'build', what: 'road', e: pick(R.roadSpots(st)) });
        if (R.canPay(p, R.COST.dev) && st.devDeck.length) opts.push({ type: 'buyDev' });
        for (const k of ['knight', 'road', 'monopoly']) if (R.canPlayDev(st, k)) opts.push({ type: 'playDev', k, r: 'trigo' });
        const rt = R.ratios(st, st.cur);
        for (const r of R.RES) if (p.res[r] >= rt[r]) opts.push({ type: 'bank', give: r, get: pick(R.RES.filter(x => x !== r)) });
        a = opts.length > 1 ? pick(opts.slice(1)) : opts[0];
        if (rs % 5 === 0) a = { type: 'end' };
      }
      const nx = R.applyAction(st, a);
      if (nx === st && a.type !== 'end') { st = R.applyAction(st, st.phase === 'main' ? { type: 'end' } : a); continue; }
      st = nx;
      // invariantes: el total de cada recurso se conserva
      for (const r of R.RES) assert.equal(st.bank[r] + st.players.reduce((s, q) => s + q.res[r], 0), st.layout === 'base' ? 19 : 24);
    }
    assert.equal(st.phase, 'over', 'seed ' + seed + ' no terminó: ' + st.players.map((_, i) => R.vp(st, i)).join(',') + ' turno ' + st.turn);
    assert.ok(R.vp(st, st.winner) >= 8);
  }
});

test('quién empieza: dos dados cada uno, orden de mayor a menor, los empatados vuelven a tirar', () => {
  let st = R.newGame({ players: P(4), seed: 41, randomColors: false });
  assert.equal(st.phase, 'order');
  for (const d of [[1, 2], [4, 5], [4, 5], [1, 1]]) st = R.applyAction(st, { type: 'roll' }, rollsOf(...d));
  assert.equal(st.phase, 'order'); assert.equal(st.cur, 1, 'desempatan 1 y 2');
  st = R.applyAction(st, { type: 'roll' }, rollsOf(...[2, 2]));
  st = R.applyAction(st, { type: 'roll' }, rollsOf(...[6, 6]));
  assert.equal(st.phase, 'setup'); assert.deepEqual(st.turnOrder, [2, 1, 0, 3]);
  const order = [];
  while (st.phase === 'setup') {
    order.push(st.cur);
    st = R.applyAction(st, { type: 'settlement', v: R.settlementSpots(st)[0] });
    st = R.applyAction(st, { type: 'road', e: R.roadSpots(st)[0] });
  }
  assert.deepEqual(order, [2, 1, 0, 3, 3, 0, 1, 2]);
  assert.equal(st.cur, 2);
  st = R.applyAction(st, { type: 'roll' }, rollsOf(...[2, 3]));
  st = R.applyAction(st, { type: 'end' });
  assert.equal(st.cur, 1, 'se sigue en el orden de los dados');
});

test('modo principiante: mapa fijo, cada uno elige dónde fundar y hay esquinas sugeridas', () => {
  const a = R.newGame({ players: P(4), mode: 'beginner', seed: 1 }), b = R.newGame({ players: P(4), mode: 'beginner', seed: 999 });
  assert.deepEqual(a.hexes, b.hexes); assert.deepEqual(a.harbors, b.harbors);
  let st = skipOrder(a);
  assert.equal(st.phase, 'setup'); assert.equal(Object.keys(st.buildings).length, 0);
  const rec = R.recommendedSpots(st);
  assert.equal(rec.length, 3); assert.ok(rec.every(v => R.settlementSpots(st).includes(v)));
  st = R.applyAction(st, { type: 'settlement', v: rec[0] });
  assert.deepEqual(R.recommendedSpots(st), [], 'al poner el camino no hay sugerencias');
});

test('trueque: contraoferta, y cualquiera de los dos puede rechazar', () => {
  let st = autoSetup(R.newGame({ players: P(3), seed: 51 }));
  st = R.applyAction(st, { type: 'roll' }, rollsOf(...[2, 3])); st.phase = 'main';
  st.players[0].res = { madera: 3, ladrillo: 0, lana: 0, trigo: 0, piedra: 0 };
  st.players[2].res = { madera: 0, ladrillo: 2, lana: 0, trigo: 1, piedra: 0 };
  st = R.applyAction(st, { type: 'offer', to: 2, give: { madera: 1 }, get: { ladrillo: 1 } });
  assert.equal(R.offerResponder(st), 2);
  assert.equal(R.applyAction(st, { type: 'accept', by: 1 }), st, 'un tercero no puede aceptar');
  st = R.applyAction(st, { type: 'counter', by: 2, give: { madera: 2 }, get: { ladrillo: 1 } });
  assert.equal(R.offerResponder(st), 0, 'ahora responde el del turno');
  st = R.applyAction(st, { type: 'accept', by: 0 });
  assert.equal(st.players[0].res.madera, 1); assert.equal(st.players[0].res.ladrillo, 1); assert.equal(st.players[2].res.madera, 2);
  st = R.applyAction(st, { type: 'offer', to: 1, give: { madera: 1 }, get: { trigo: 1 } });
  st = R.applyAction(st, { type: 'reject', by: 1 });
  assert.equal(st.offer, null);
});

test('ampliación 5-6: turno en pareja (el tercero después juega sin tirar ni comerciar con jugadores)', () => {
  let st = autoSetup(R.newGame({ players: P(5), seed: 61 }));
  assert.equal(st.paired, true);
  st = R.applyAction(st, { type: 'roll' }, rollsOf(...[2, 3])); st.phase = 'main';
  st = R.applyAction(st, { type: 'end' });
  assert.equal(st.phase, 'paired'); assert.equal(st.cur, 3);
  st.players[3].res = { madera: 5, ladrillo: 1, lana: 0, trigo: 0, piedra: 0 }; st.harbors = [];
  assert.equal(R.applyAction(st, { type: 'offer', to: 0, give: { madera: 1 }, get: { lana: 1 } }), st, 'no comercia con jugadores');
  assert.equal(R.applyAction(st, { type: 'roll' }), st, 'no tira los dados');
  const s2 = R.applyAction(st, { type: 'bank', give: 'madera', get: 'piedra' });
  assert.equal(s2.players[3].res.piedra, 1, 'con la reserva sí');
  const s3 = R.applyAction(s2, { type: 'build', what: 'road', e: R.roadSpots(s2)[0] });
  assert.equal(s3.players[3].left.road, 12);
  const s4 = R.applyAction(s3, { type: 'end' });
  assert.equal(s4.phase, 'roll'); assert.equal(s4.cur, 1);
});

test('trato: los demás saben que empezó y si hubo acuerdo, pero no qué se cambió', () => {
  let st = autoSetup(R.newGame({ players: P(3), seed: 71 }));
  st = R.applyAction(st, { type: 'roll' }, rollsOf(...[2, 3])); st.phase = 'main';
  st.players[0].res.lana = 2; st.players[1].res.trigo = 2;
  st = R.applyAction(st, { type: 'offer', to: 1, give: { lana: 1 }, get: { trigo: 1 } });
  st = R.applyAction(st, { type: 'counter', by: 1, give: { lana: 2 }, get: { trigo: 1 } });
  st = R.applyAction(st, { type: 'accept', by: 0 });
  st = R.applyAction(st, { type: 'offer', to: 2, give: { trigo: 1 }, get: { lana: 1 } });
  st = R.applyAction(st, { type: 'reject', by: 2 });
  const seen = seat => st.log.map(l => R.logLine(l, seat)).filter(Boolean).join(' / ');
  const third = seen(2), second = seen(1);
  assert.match(third, /J0 inició un trato con J1/); assert.match(third, /J0 y J1 llegaron a un acuerdo/);
  assert.doesNotMatch(third, /contraoferta/, 'la negociación es privada');
  assert.match(second, /contraoferta/);
  assert.match(second, /J0 y J2 no llegaron a un acuerdo/, 'el rechazo se sabe');
  assert.doesNotMatch(second, /J2 rechaza/, 'pero quién rechazó solo lo saben los dos');
});
