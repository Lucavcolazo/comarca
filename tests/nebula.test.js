// Nébula, etapa 1: mapa, explorar, influir, colonizar, economía, quiebra, rondas y puntaje.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../games/nebula/rules.js';
import * as D from '../games/nebula/data.js';
import { createRng } from '../core/rng.js';
import { players } from './helpers.js';

const game = (n, o = {}) => R.newGame({ players: players(n), ...o }, createRng(7));
const act = (st, a, seed = 1) => R.applyAction(st, a, createRng(seed));

test('armado: Núcleo en el centro, mundos de origen en el anillo II, Guardianes en los que sobran y pilas según jugadores', () => {
  for (let n = 2; n <= 6; n++) {
    const st = game(n);
    assert.equal(st.map['0,0'].t, 1, 'el Núcleo');
    const homes = Object.values(st.map).filter(c => D.SECTOR[c.t].home), guards = Object.values(st.map).filter(c => D.SECTOR[c.t].guardian);
    assert.equal(homes.length, n); assert.equal(guards.length, Math.min(4, 6 - n));
    for (let i = 0; i < n; i++) {
      const [q, r] = D.unkey(st.players[i].home); assert.equal(D.ringOf(q, r), 2);
      assert.deepEqual(st.players[i].k, { metal: 1, ciencia: 1, creditos: 1 }, 'un cubo en cada planeta común del mundo de origen');
      assert.equal(R.discsLeft(st, i), D.START.discs - 1, 'un disco en el mundo de origen');
    }
    for (const ring of [1, 2, 3]) assert.equal(st.piles[ring].length, D.PILES[n][ring]);
  }
  // en 2 jugadores, los mundos de origen quedan enfrentados
  const st = game(2), [a, b] = st.players.map(p => D.unkey(p.home));
  assert.deepEqual([a[0] + b[0], a[1] + b[1]], [0, 0]);
});

test('la economía: producción por cubos en el mapa, mantenimiento creciente por discos afuera', () => {
  const st = game(2);
  assert.deepEqual(R.production(st, 0), { metal: D.TRACK[1], ciencia: D.TRACK[1], creditos: D.TRACK[1] });
  assert.equal(R.upkeep(st, 0), D.UPKEEP[1]);
  for (let k = 1; k < D.UPKEEP.length; k++) assert.ok(D.UPKEEP[k] >= D.UPKEEP[k - 1] && D.UPKEEP[k] - D.UPKEEP[k - 1] >= (D.UPKEEP[k - 1] - (D.UPKEEP[k - 2] ?? 0)) - 0, 'el costo nunca baja');
});

test('explorar: solo por un lado con agujero desde un sector propio; el sector se gira para conectar y se puede tomar o dejar libre', () => {
  let st = game(2);
  const targets = R.exploreTargets(st, 0);
  assert.ok(targets.length > 0);
  const [q, r] = targets[0];
  st = act(st, { type: 'explore', q, r, by: 0 });
  assert.equal(st.pending.kind, 'explore'); assert.equal(st.players[0].onActions, 1, 'la acción usa un disco');
  const t = st.pending.t, rots = R.validRotations(st, 0, t, q, r);
  for (const rot of [0, 1, 2, 3, 4, 5]) if (!rots.includes(rot)) assert.equal(act(st, { type: 'place', rot, inf: false, by: 0 }), st, 'un giro que no conecta no vale');
  if (!rots.length) return;
  const def = !!D.SECTOR[t].def;
  const placed = act(st, { type: 'place', rot: rots[0], inf: !def, by: 0 });
  const c = placed.map[D.key(q, r)];
  assert.equal(c.t, t); assert.equal(c.rot, rots[0]);
  if (!def) assert.equal(c.owner, 0);
  assert.ok(placed.pending?.kind === 'discovery' || placed.cur === 1, 'si no hay descubrimiento, le toca al otro');
  // descartar
  const dis = act(st, { type: 'discardTile', by: 0 });
  assert.equal(dis.map[D.key(q, r)], undefined); assert.deepEqual(dis.discarded, [t]);
});

test('no se puede influir en sectores defendidos ni explorar sin discos', () => {
  const st = game(3);
  for (const [q, r] of R.claimTargets(st, 0)) assert.equal(st.map[D.key(q, r)].def, null);
  const s2 = JSON.parse(JSON.stringify(st)); s2.players[0].onActions = s2.players[0].discs - 1;
  assert.equal(R.discsLeft(s2, 0), 0);
  assert.ok(!R.legalActions(s2, 0).some(a => a.type === 'explore' || a.type === 'influence'));
  assert.ok(R.legalActions(s2, 0).some(a => a.type === 'pass'));
});

test('colonizar: cada planeta acepta su color (los grises, cualquiera; los avanzados todavía no) y gasta una nave colonia', () => {
  let st = game(2);
  // el mundo de origen tiene libre solo el lugar gris avanzado: no se puede colonizar todavía
  assert.equal(R.colonySpots(st, 0).length, 0);
  // un sector propio con un planeta gris común
  const k = R.exploreTargets(st, 0)[0];
  st = JSON.parse(JSON.stringify(st));
  st.map[D.key(...k)] = { t: 999, rot: 0, owner: 0, pop: [null, null], disc: null, def: null, npc: [], ships: [], orb: null, mono: null };
  D.SECTOR[999] = { id: 999, ring: 2, vp: 1, sq: [{ r: 'gris', adv: false }, { r: 'metal', adv: true }], wh: [true, true, true, true, true, true] };
  try {
    const spots = R.colonySpots(st, 0);
    assert.deepEqual(spots.map(s => s.res).sort(), ['ciencia', 'creditos', 'metal'], 'el gris acepta cualquiera; el avanzado, ninguno');
    const after = act(st, { type: 'colonize', ...spots.find(s => s.res === 'creditos'), by: 0 });
    assert.equal(after.players[0].k.creditos, 2); assert.equal(after.players[0].colonyUsed, 1);
    assert.equal(R.production(after, 0).creditos, D.TRACK[2]);
  } finally { delete D.SECTOR[999]; }
});

test('influir: hasta 2 veces tomar sectores libres conectados o soltar uno propio; endereza naves colonia', () => {
  let st = game(2);
  // un sector libre conectado al mundo de origen
  const [q, r] = R.exploreTargets(st, 0).find(([a, b]) => D.ringOf(a, b) === 3) || R.exploreTargets(st, 0)[0];
  st = JSON.parse(JSON.stringify(st));
  st.map[D.key(q, r)] = { t: 301, rot: 0, owner: null, pop: D.SECTOR[301].sq.map(() => null), disc: null, def: null, npc: [], ships: [], orb: null, mono: null };
  st.players[0].colonyUsed = 3;
  const connected = R.claimTargets(st, 0).some(([a, b]) => a === q && b === r);
  st = act(st, { type: 'influence', by: 0 });
  assert.equal(st.players[0].colonyUsed, 1, 'se enderezan 2 naves colonia');
  assert.equal(st.pending.left, 2);
  if (connected) {
    st = act(st, { type: 'claim', q, r, by: 0 });
    assert.equal(st.map[D.key(q, r)].owner, 0);
    assert.equal(st.pending.left, 1);
  }
  st = act(st, { type: 'done', by: 0 });
  assert.equal(st.pending, null); assert.equal(st.cur, 1);
});

test('rondas: el primero que pasa cobra y empieza la próxima; mantenimiento y producción; termina después de la última', () => {
  let st = game(2, { rounds: 2 });
  const cred0 = st.players[1].res.creditos;
  st = act(st, { type: 'pass', by: 0 });
  assert.equal(st.players[0].res.creditos, D.START.creditos + D.PASS_BONUS);
  st = act(st, { type: 'pass', by: 1 });
  assert.equal(st.round, 2); assert.equal(st.cur, 0);
  assert.equal(st.players[1].res.creditos, cred0 + D.TRACK[1] - D.UPKEEP[1]);
  assert.equal(st.players[1].res.ciencia, D.START.ciencia + D.TRACK[1]);
  st = act(st, { type: 'pass', by: 0 }); st = act(st, { type: 'pass', by: 1 });
  assert.equal(st.phase, 'over'); assert.ok(st.winners.length >= 1);
  assert.equal(R.vp(st, 0), D.SECTOR[221].vp);
});

test('quiebra: si los créditos no alcanzan, se cambian recursos o se abandonan sectores hasta pagar (el mundo de origen no se pierde)', () => {
  let st = game(2, { rounds: 3 });
  st = JSON.parse(JSON.stringify(st));
  st.players[0].res = { metal: 6, ciencia: 0, creditos: 0 };
  st.players[0].onActions = 8; // muchos discos afuera: mantenimiento alto
  st = act(st, { type: 'pass', by: 0 }); st = act(st, { type: 'pass', by: 1 });
  assert.equal(st.phase, 'bankrupt'); assert.deepEqual(R.actors(st), [0]);
  assert.ok(st.players[0].res.creditos < 0);
  assert.ok(R.legalActions(st, 1).length === 0, 'el otro espera');
  // cambia metal por créditos mientras pueda
  while (st.phase === 'bankrupt' && R.legalActions(st, 0).some(a => a.type === 'trade')) st = act(st, { type: 'trade', give: 'metal', get: 'creditos', by: 0 });
  for (let i = 0; i < 20 && st.phase === 'bankrupt'; i++) { const L = R.legalActions(st, 0); st = act(st, { ...(L.find(a => a.type === 'abandon') || L[0]), by: 0 }, 3); }
  assert.equal(st.phase, 'actions'); assert.ok(st.players[0].res.creditos >= 0);
});

test('la vista no muestra qué sectores quedan en las pilas ni los descubrimientos boca abajo', () => {
  const st = game(4), v = R.view(st, 1);
  assert.equal(v.piles, undefined); assert.deepEqual(v.pileCount, { 1: st.piles[1].length, 2: st.piles[2].length, 3: st.piles[3].length });
  for (const c of Object.values(v.map)) assert.ok(c.disc == null || c.disc === -1);
  assert.equal(v.discs, undefined);
});

test('los sectores impresos son siempre los mismos y tienen al menos 2 agujeros', () => {
  const ids = D.SECTORS.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of D.SECTORS) assert.ok(s.wh.filter(Boolean).length >= 2, `sector ${s.id}`);
  for (const ring of [1, 2, 3]) assert.ok(D.sectorsOfRing(ring).length >= Math.max(...Object.values(D.PILES).map(p => p[ring])));
});
