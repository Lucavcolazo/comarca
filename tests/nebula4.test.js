// Nébula: el resto de las expansiones (desarrollos, evolución, alianzas, mundos antiguos, anomalías, distorsión temporal,
// supernova, especies extra y mapa grande) y la vista de cada jugador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../games/nebula/rules.js';
import * as D from '../games/nebula/data.js';
import nebula from '../games/nebula/index.js';
import { createRng } from '../core/rng.js';
import { players } from './helpers.js';

const game = (n, o = {}) => R.newGame({ players: players(n), ...o }, createRng(7));
const act = (st, a, rng = createRng(1)) => R.applyAction(st, a, rng);
const cp = x => JSON.parse(JSON.stringify(x));
const cell = (t, extra = {}) => ({ t, rot: 0, owner: null, pop: D.SECTOR[t].sq.map(() => null), disc: null, def: null, npc: [], ships: [], orb: null, mono: null, ...extra });
const passAll = (st, rng = createRng(1)) => { const r0 = st.round; for (let k = 0; k < 80 && st.round === r0 && (st.phase === 'actions' || st.phase === 'retreat'); k++) st = act(st, st.phase === 'retreat' ? { type: 'stay', by: st.retreatQ[0].pl } : { type: 'pass', by: st.cur }, rng); return st; };

test('desarrollos: 4 a la vista, se compran al investigar con varios recursos y se repone el mercado', () => {
  let st = cp(game(2, { exp: ['desarrollos'] }));
  assert.equal(st.devMarket.length, D.DEV_MARKET); assert.equal(st.devPile.length, Object.keys(D.DEVELOPMENTS).length - D.DEV_MARKET);
  st.devMarket = ['elevador', 'astillero', 'arca', 'museo']; st.devPile = ['diplo'];
  Object.assign(st.players[0].res, { metal: 20, ciencia: 0, creditos: 20 });
  assert.ok(R.legalActions(st, 0).some(a => a.type === 'action' && a.what === 'research'), 'sin ciencia igual se puede investigar para comprar un desarrollo');
  st = act(st, { type: 'action', what: 'research', by: 0 });
  assert.ok(R.legalActions(st, 0).some(a => a.type === 'develop' && a.id === 'elevador'));
  const vp0 = R.vp(st, 0);
  st = act(st, { type: 'develop', id: 'elevador', by: 0 });
  assert.equal(R.vp(st, 0), vp0 + 3); assert.equal(st.players[0].res.metal, 14); assert.equal(st.players[0].res.creditos, 16);
  assert.ok(st.devMarket.includes('diplo') && !st.devMarket.includes('elevador'), 'se repone de la pila');
  const P = cp(st.players[0]); P.devs.push('astillero');
  assert.equal(R.buildCost(P, 'cruiser'), D.SHIPS.cruiser.cost - 1);
  // la vista no muestra la pila
  const v = R.view(st, 1); assert.equal(v.devPile, undefined); assert.equal(v.devPileCount, 0);
  assert.ok(!game(2).devMarket.length, 'sin la expansión no hay');
});

test('evolución: mejoras de especie una vez cada una (casco, iniciativa, discos)', () => {
  let st = cp(game(2, { exp: ['evolucion'] })); Object.assign(st.players[0].res, { metal: 10, ciencia: 20 });
  const b0 = R.blueprint(st.players[0], 'interceptor'), d0 = st.players[0].discs;
  st = act(st, { type: 'action', what: 'research', by: 0 });
  st = act(st, { type: 'evolve', id: 'coraza', by: 0 });
  assert.equal(R.blueprint(st.players[0], 'interceptor').hull, b0.hull + 1);
  assert.ok(!R.evolveOptions(st, 0).includes('coraza'), 'una sola vez');
  const P = cp(st.players[0]); P.evos.push('reflejos', 'colmena');
  assert.equal(R.blueprint(P, 'interceptor').init, b0.init + 1);
  st.players[0].res.ciencia = 20; st = act(st, { type: 'done', by: 0 }); st = act(st, { type: 'pass', by: 1 });
  st = act(st, { type: 'action', what: 'research', by: 0 }); st = act(st, { type: 'evolve', id: 'colmena', by: 0 });
  assert.equal(st.players[0].discs, d0 + 1);
});

test('alianzas: dos con embajadores se alían, suman el promedio y ganan juntos; traicionar la rompe', () => {
  let st = cp(game(4, { exp: ['alianzas'] }));
  const [q, r] = R.exploreTargets(st, 0)[0];
  D.SECTOR[999] = { id: 999, ring: 2, vp: 1, sq: [], wh: [true, true, true, true, true, true] };
  st.map[D.key(q, r)] = cell(999, { owner: 1 });
  try {
    assert.deepEqual(R.allianceTargets(st, 0), [], 'sin embajadores no');
    st.treaties = [[0, 1]];
    assert.deepEqual(R.allianceTargets(st, 0), [1]);
    st = act(st, { type: 'alliance', to: 1, by: 0 });
    assert.deepEqual(R.actors(st), [1]);
    st = act(st, { type: 'treatyYes', by: 1 });
    assert.deepEqual(st.alliances, [[0, 1]]);
    const avg = Math.floor((R.vp(st, 0) + R.vp(st, 1)) / 2);
    assert.equal(R.finalScore(st, 0), avg); assert.equal(R.finalScore(st, 1), avg);
    const res = nebula.result(st); assert.equal(res.ranking.find(x => x.seat === 0).points, avg);
    // traición
    st = act(st, { type: 'action', what: 'move', by: 0 });
    const [hq, hr] = D.unkey(st.players[0].home);
    st = act(st, { type: 'move', q: hq, r: hr, ship: 'interceptor', to: [q, r], by: 0 });
    assert.deepEqual(st.alliances, []); assert.equal(st.traitor, 0);
  } finally { delete D.SECTOR[999]; }
});

test('mundos antiguos: solo con la expansión; los defiende una nave madre con escolta', () => {
  const inPiles = st => Object.values(st.piles).flat();
  const st = game(4, { exp: ['mundos'] });
  assert.ok(D.sectorsOfRing(2, ['mundos']).some(s => s.ancientWorld));
  assert.ok(!D.sectorsOfRing(2, []).some(s => s.ancientWorld) && !inPiles(game(4)).some(id => D.SECTOR[id].ancientWorld));
  assert.ok(inPiles(st).every(id => D.SECTOR[id]));
  const s2 = cp(st), [q, r] = R.exploreTargets(s2, 0)[0];
  s2.pending = { kind: 'explore', t: 291, q, r, left: 0 };
  const rots = R.validRotations(s2, 0, 291, q, r);
  if (rots.length) {
    const s3 = act(s2, { type: 'place', rot: rots[0], inf: false, by: 0 });
    assert.deepEqual(s3.map[D.key(q, r)].npc.map(n => n.type), ['ancientHome', 'ancient']);
  }
});

test('anomalías: aparece al empezar la ronda 2 y después se mueve a un sector vecino', () => {
  let st = cp(game(2, { exp: ['anomalias'] }));
  assert.equal(st.anomaly, null);
  // dos sectores explorados (sin sectores explorados no tiene dónde aparecer)
  for (const [q, r] of R.exploreTargets(st, 0).slice(0, 2)) st.map[D.key(q, r)] = cell(301);
  st = passAll(st);
  assert.equal(st.round, 2);
  const k = st.anomaly; assert.ok(k, 'apareció');
  assert.ok(st.map[k].npc.some(n => n.type === 'anomaly'));
  st = passAll(st);
  if (st.anomaly) { assert.ok(st.map[st.anomaly].npc.some(n => n.type === 'anomaly')); assert.equal(Object.values(st.map).filter(c => c.npc.some(n => n.type === 'anomaly')).length, 1, 'hay una sola'); }
});

test('distorsión temporal: el dueño del sector gana más batallas (iniciativa y repetir los dados que fallan)', () => {
  const base = cp(game(2, { exp: ['distorsion'] }));
  assert.equal(base.warp.length, D.WARP_SECTORS);
  const [q, r] = R.exploreTargets(base, 0)[0];
  const t = base.warp[0];
  const wins = warp => {
    let n = 0;
    for (let seed = 1; seed <= 60; seed++) {
      let st = cp(base); if (!warp) st.warp = [];
      st.map[D.key(q, r)] = cell(t, { owner: 0, pop: D.SECTOR[t].sq.map(() => null), npc: [{ type: 'guardian', dmg: 0 }], ships: [{ id: 50, pl: 0, type: 'cruiser', dmg: 0 }, { id: 51, pl: 0, type: 'interceptor', dmg: 0 }] });
      st = passAll(st, createRng(seed));
      if (!st.map[D.key(q, r)].npc.length) n++;
    }
    return n;
  };
  const a = wins(true), b = wins(false);
  assert.ok(a > b, `con distorsión ${a} y sin ${b}`);
});

test('supernova: en su ronda un sector desaparece con todo y queda un remanente', () => {
  let st = cp(game(3, { exp: ['supernova'] }));
  assert.equal(st.nova.round, undefined, 'la ronda no queda escrita: se tira en cada ronda');
  // en partidas completas explota siempre una vez, entre la ronda 3 y la anteúltima
  for (let seed = 1; seed <= 12; seed++) {
    let s = R.newGame({ players: players(2), exp: ['supernova'] }, createRng(seed)), when = null;
    for (let k = 0; k < 400 && s.phase !== 'over'; k++) { s = act(s, s.phase === 'retreat' ? { type: 'stay', by: s.retreatQ[0].pl } : s.phase === 'bankrupt' ? { type: 'settle', by: s.broke[0] } : { type: 'pass', by: s.cur }, createRng(seed * 31 + k)); if (when == null && s.nova.done) when = s.round; }
    assert.ok(when != null && when >= 3 && when < s.rounds, `explotó en la ronda ${when}`);
  }
  // un sector explorado con naves de 1
  const [q, r] = R.exploreTargets(st, 0)[0];
  st.map[D.key(q, r)] = cell(301, { ships: [{ id: 70, pl: 1, type: 'interceptor', dmg: 0 }] });
  st.nova.round = 2;
  // que solo pueda explotar ese (los demás son mundos de origen, Guardianes o el Núcleo)
  st = passAll(st);
  assert.equal(st.round, 2);
  const nova = Object.entries(st.map).find(([, c]) => c.t === 900);
  assert.ok(nova, 'hay un remanente'); assert.equal(nova[1].ships.length, 0);
  assert.ok(st.events.some(e => e.kind === 'supernova')); assert.ok(st.nova.done);
});

test('especies extra: solo con la expansión; nómadas más rápidos, mercaderes cobran más, místicos con descubrimiento', () => {
  assert.ok(!D.SPECIES_IDS.includes('nomadas') && D.speciesFor(['especies']).includes('nomadas'));
  const st = R.newGame({ players: players(4), species: ['nomadas', 'mercaderes', 'misticos', 'exiliados'], exp: ['especies'] }, createRng(3));
  const hum = R.newGame({ players: players(2) }, createRng(3));
  assert.equal(R.blueprint(st.players[0], 'interceptor').move, R.blueprint(hum.players[0], 'interceptor').move + 1);
  assert.equal(st.players[2].kept.length, 1); assert.equal(R.breakdown(st, 2).Especie, 1);
  assert.equal(st.map[st.players[3].home].ships[0].type, 'dreadnought');
  const c0 = st.players[1].res.creditos, s2 = passAll(st);
  assert.ok(s2.players[1].res.creditos >= c0 + R.production(st, 1).creditos - R.upkeep(st, 1) + 2);
});

test('mapa grande: anillo IV con su pila', () => {
  const st = game(5, { exp: ['grande'] });
  assert.equal(st.maxRing, 4); assert.ok(st.piles[4].length > 0 && st.piles[4].every(id => D.SECTOR[id].ring === 4));
  assert.equal(game(5).piles[4], undefined);
});

test('la vista muestra el descubrimiento propio que hay que elegir, y no los ajenos', () => {
  const st0 = cp(game(2)), [q, r] = R.exploreTargets(st0, 0)[0];
  st0.map[D.key(q, r)] = cell(301, { owner: 0, disc: 4 }); st0.pending = { kind: 'discovery', q, r, after: null };
  assert.equal(R.view(st0, 0).map[D.key(q, r)].disc, 4);
  assert.equal(R.view(st0, 1).map[D.key(q, r)].disc, -1);
});

test('partidas completas de bots con todas las expansiones terminan', async () => {
  const bots = await import('../games/nebula/bots.js');
  const all = Object.keys(D.EXPANSIONS);
  for (let seed = 1; seed <= 2; seed++) {
    let st = R.newGame({ players: players(5), short: true, exp: all, species: D.speciesFor(all).slice(seed * 2, seed * 2 + 5) }, createRng(seed)); const rng = createRng(seed * 7);
    for (let i = 0; i < 8000 && st.phase !== 'over'; i++) {
      const seat = R.actors(st)[0], a = bots.policy(bots.determinize(R.view(st, seat), seat, rng), seat, i % 3 ? 'medio' : 'facil', rng);
      const n = R.applyAction(st, { ...a, by: seat }, rng); assert.notEqual(n, st, `jugada rechazada: ${JSON.stringify(a)} en ${st.phase}`); st = n;
    }
    assert.equal(st.phase, 'over');
  }
});

test('alianzas: si la alianza gana, ganan los dos (aunque uno tenga menos recursos)', () => {
  let st = cp(game(4, { exp: ['alianzas'] }));
  st.alliances = [[1, 3]]; st.players[1].res.creditos = 50; st.players[3].res.creditos = 0;
  for (const P of st.players) P.rep = [];
  st.players[1].rep = [4, 4, 4, 4]; st.players[3].rep = [4, 4, 4, 4];
  st.round = st.rounds; st = passAll(st);
  assert.equal(st.phase, 'over');
  assert.deepEqual(st.winners, [1, 3]);
});
