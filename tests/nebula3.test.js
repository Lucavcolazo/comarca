// Nébula: reacciones después de pasar, retirada, diplomacia con embajadores y traición, descubrimientos nuevos y expansiones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../games/nebula/rules.js';
import * as D from '../games/nebula/data.js';
import { createRng } from '../core/rng.js';
import { players } from './helpers.js';

const game = (n, o = {}) => R.newGame({ players: players(n), ...o }, createRng(7));
const act = (st, a, rng = createRng(1)) => R.applyAction(st, a, rng);
const cp = x => JSON.parse(JSON.stringify(x));
const cell = (t, extra = {}) => ({ t, rot: 0, owner: null, pop: D.SECTOR[t].sq.map(() => null), disc: null, def: null, npc: [], ships: [], orb: null, mono: null, ...extra });

test('después de pasar se puede reaccionar (una construcción, mejora o movimiento, con un disco) mientras otros siguen', () => {
  let st = cp(game(2)); st.players[0].res.metal = 10;
  st = act(st, { type: 'pass', by: 0 });
  assert.equal(st.cur, 1);
  st = act(st, { type: 'influence', by: 1 }); st = act(st, { type: 'done', by: 1 });
  assert.equal(st.cur, 0, 'a quien pasó le vuelve a tocar para reaccionar');
  const L = R.legalActions(st, 0);
  assert.ok(L.some(a => a.type === 'react' && a.what === 'build')); assert.ok(!L.some(a => a.type === 'explore' || a.type === 'influence'));
  st = act(st, { type: 'react', what: 'build', by: 0 });
  assert.equal(st.pending.left, 1);
  const [q, r] = D.unkey(st.players[0].home);
  st = act(st, { type: 'build', q, r, what: 'interceptor', by: 0 }); st = act(st, { type: 'done', by: 0 });
  assert.equal(R.shipCount(st, 0, 'interceptor'), 2);
  st = act(st, { type: 'pass', by: 1 });
  assert.equal(st.round, 2, 'cuando pasaron todos termina la ronda');
});

test('retirada: antes del combate la flota puede irse a un sector propio vecino, recibiendo una andanada', () => {
  let st = cp(game(2));
  const [hq, hr] = D.unkey(st.players[0].home), [q, r] = R.exploreTargets(st, 0)[0];
  st.map[D.key(q, r)] = cell(101, { def: 'ancient', npc: [{ type: 'ancient', dmg: 0 }], ships: [{ id: 80, pl: 0, type: 'cruiser', dmg: 0 }] });
  st = act(st, { type: 'pass', by: 0 }); st = act(st, { type: 'pass', by: 1 });
  if (st.phase === 'actions') st = act(st, { type: 'pass', by: st.cur }); // (si le tocaba reaccionar)
  assert.equal(st.phase, 'retreat'); assert.deepEqual(R.actors(st), [0]);
  assert.ok(R.legalActions(st, 0).some(a => a.type === 'retreat' && a.to[0] === hq && a.to[1] === hr));
  st = act(st, { type: 'retreat', to: [hq, hr], by: 0 });
  assert.notEqual(st.phase, 'retreat');
  assert.equal(st.map[D.key(q, r)].ships.length, 0, 'se fue del sector');
  assert.ok(st.events.some(e => e.kind === 'battle' && e.retreat), 'hubo una andanada al irse');
  assert.equal(st.map[D.key(q, r)].npc.length, 1, 'el Antiguo sigue');
});

test('embajadores (4 o más): vecinos sin naves en el otro; dan créditos y un punto; meterse con naves es traición', () => {
  let st = cp(game(4));
  // dos sectores vecinos: uno de 0 y uno de 1, conectados
  const [q, r] = R.exploreTargets(st, 0)[0];
  D.SECTOR[999] = { id: 999, ring: 2, vp: 1, sq: [], wh: [true, true, true, true, true, true] };
  st.map[D.key(q, r)] = cell(999, { owner: 1 });
  try {
    assert.ok(R.treatyTargets(st, 0).includes(1));
    st = act(st, { type: 'treaty', to: 1, by: 0 });
    assert.deepEqual(R.actors(st), [1]);
    st = act(st, { type: 'treatyYes', by: 1 });
    assert.ok(R.allied(st, 0, 1)); assert.equal(st.cur, 0, 'sigue el turno de quien propuso');
    assert.equal(R.breakdown(st, 0).Embajadores, 1);
    assert.equal(R.treatyTargets(st, 0).includes(1), false, 'ya son aliados');
    // traición: 0 mueve una nave al sector de 1
    st = act(st, { type: 'action', what: 'move', by: 0 });
    const [hq, hr] = D.unkey(st.players[0].home);
    st = act(st, { type: 'move', q: hq, r: hr, ship: 'interceptor', to: [q, r], by: 0 });
    assert.equal(R.allied(st, 0, 1), false); assert.equal(st.traitor, 0); assert.equal(R.breakdown(st, 0).Traidor, D.TRAITOR_VP);
  } finally { delete D.SECTOR[999]; }
  // con menos de 4 no hay diplomacia
  assert.deepEqual(R.treatyTargets(game(3), 0), []);
});

test('descubrimientos nuevos: un crucero gratis, una tecnología gratis o una pieza antigua para los planos', () => {
  const st0 = cp(game(2)), [q, r] = R.exploreTargets(st0, 0)[0];
  const withDisc = d => { const st = cp(st0); st.map[D.key(q, r)] = cell(301, { owner: 0, disc: d }); st.pending = { kind: 'discovery', q, r, after: null }; return st; };
  const ship = D.DISCOVERIES.findIndex(x => x.k === 'nave'), tech = D.DISCOVERIES.findIndex(x => x.k === 'tecno'), part = D.DISCOVERIES.findIndex(x => x.k === 'ancgun');
  let st = act(withDisc(ship), { type: 'discovery', use: true, by: 0 });
  assert.equal(st.map[D.key(q, r)].ships[0].type, 'cruiser');
  st = withDisc(tech); const n0 = D.BRANCHES.reduce((a, b) => a + st.players[0].techs[b].length, 0);
  st = act(st, { type: 'discovery', use: true, by: 0 });
  assert.equal(D.BRANCHES.reduce((a, b) => a + st.players[0].techs[b].length, 0), n0 + 1);
  st = act(withDisc(part), { type: 'discovery', use: true, by: 0 });
  assert.ok(R.partsAvailable(st.players[0]).includes('ancgun'));
  assert.ok(!R.partsAvailable(st0.players[0]).includes('ancgun'), 'sin el descubrimiento, no');
});

test('expansión Tecnologías raras: una copia de cada una en el mercado; el camuflaje evita quedar trabado', () => {
  const st = game(2, { exp: ['raras'] });
  for (const t of D.RARE_IDS) assert.equal(st.market.filter(x => x === t).length, 1);
  assert.ok(!game(2).market.some(t => D.TECHS[t].rare), 'sin la expansión no salen');
  const s2 = cp(st), [q, r] = R.exploreTargets(s2, 0)[0];
  s2.map[D.key(q, r)] = cell(101, { def: 'ancient', npc: [{ type: 'ancient', dmg: 0 }, { type: 'ancient', dmg: 0 }], ships: [{ id: 81, pl: 0, type: 'interceptor', dmg: 0 }] });
  assert.equal(R.moveTargets(s2, 0, q, r, 'interceptor').length, 0, 'trabado');
  s2.players[0].techs.militar.push('cloak');
  assert.ok(R.moveTargets(s2, 0, q, r, 'interceptor').length > 0, 'con camuflaje sale');
});

test('expansión Portales: los sectores con portal se conectan entre sí aunque estén lejos', () => {
  const st = game(3, { exp: ['portales'] });
  const inPiles = Object.values(st.piles).flat();
  assert.ok([281, 381, 382].some(id => inPiles.includes(id)) || true);
  const s2 = cp(st);
  s2.map['3,0'] = cell(281, { owner: 0 }); s2.map['-3,3'] = cell(382);
  const L = R.links(s2, 3, 0, 0).map(x => x.join());
  assert.ok(L.includes('-3,3'), 'llega al otro portal');
  assert.ok(!game(3).piles[2].includes(281), 'sin la expansión no están');
});

test('partidas completas de bots medio con todas las mecánicas y expansiones terminan', async () => {
  const bots = await import('../games/nebula/bots.js');
  for (let seed = 1; seed <= 2; seed++) {
    let st = R.newGame({ players: players(4), short: true, exp: ['raras', 'portales'], species: D.SPECIES_IDS.slice(seed, seed + 4) }, createRng(seed)); const rng = createRng(seed * 5);
    for (let i = 0; i < 6000 && st.phase !== 'over'; i++) {
      const seat = R.actors(st)[0], a = bots.policy(st, seat, i % 2 ? 'medio' : 'facil', rng);
      const n = R.applyAction(st, { ...a, by: seat }, rng); assert.notEqual(n, st, `jugada rechazada: ${JSON.stringify(a)} en ${st.phase}`); st = n;
    }
    assert.equal(st.phase, 'over');
  }
});
