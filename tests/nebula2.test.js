// Nébula, etapas 2 y 3: naves y planos, construir, mejorar, mover, combate, reputación, tecnología y especies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../games/nebula/rules.js';
import * as D from '../games/nebula/data.js';
import { createRng, scripted } from '../core/rng.js';
import { players } from './helpers.js';

const game = (n, o = {}) => R.newGame({ players: players(n), ...o }, createRng(7));
const act = (st, a, rng = createRng(1)) => R.applyAction(st, a, rng);
const cp = x => JSON.parse(JSON.stringify(x));
/** Un sector propio de prueba al lado del mundo de origen de 0, conectado. */
function withSector(st, { owner = 0, npc = [], ships = [], t = 999 } = {}) {
  st = cp(st);
  D.SECTOR[999] = { id: 999, ring: 2, vp: 2, sq: [{ r: 'metal', adv: false }], wh: [true, true, true, true, true, true], disc: true };
  const [q, r] = R.exploreTargets(st, 0)[0];
  st.map[D.key(q, r)] = { t, rot: 0, owner, pop: [null], disc: 0, def: npc.length ? 'ancient' : null, npc, ships, orb: null, mono: null };
  return { st, q, r };
}
/** Todos pasan (y nadie se retira) hasta que termina la fase de acciones. */
const passAll = (st, rng = createRng(1)) => { for (let k = 0; k < 60 && (st.phase === 'actions' || st.phase === 'retreat'); k++) st = act(st, st.phase === 'retreat' ? { type: 'stay', by: st.retreatQ[0].pl } : { type: 'pass', by: st.cur }, rng); return st; };

test('cada uno empieza con su nave en el mundo de origen; las especies cambian recursos, tecnologías y naves', () => {
  const st = R.newGame({ players: players(3), species: ['humanos', 'onix', 'hydria'] }, createRng(3));
  const home = i => st.map[st.players[i].home];
  assert.equal(home(0).ships[0].type, 'interceptor'); assert.equal(home(1).ships[0].type, 'cruiser');
  assert.ok(R.hasTech(st.players[1], 'gauss') && R.hasTech(st.players[1], 'bombs'));
  assert.equal(st.players[2].res.ciencia, D.SPECIES.hydria.res.ciencia);
  assert.equal(R.blueprint(st.players[1], 'cruiser').init, D.SHIPS.cruiser.init + 1 + 1, 'Ónix: +1 de iniciativa (y el motor nuclear +1)');
});

test('planos: la energía no puede quedar negativa y las naves que se mueven necesitan motor', () => {
  const st = game(2), P = st.players[0];
  assert.ok(R.validBlueprint(P, 'interceptor'));
  assert.equal(R.validBlueprint(P, 'interceptor', ['ion', 'ion', 'ion', 'ndrive']), false, 'sin energía suficiente');
  assert.equal(R.validBlueprint(P, 'interceptor', ['ion', 'nsource', 'hull', null]), false, 'sin motor');
  const b = R.blueprint(P, 'cruiser'); assert.equal(b.hull, 1); assert.equal(b.comp, 1); assert.deepEqual(b.guns, ['y']);
  // mejorar: solo piezas disponibles y que dejen el plano válido
  const ups = R.upgradeOptions(st, 0);
  assert.ok(ups.length > 0 && ups.every(u => R.validBlueprint(P, u.ship, Object.assign(P.bp[u.ship].slice(), { [u.slot]: u.part }))));
  assert.ok(!ups.some(u => u.part === 'plasma'), 'el plasma necesita su tecnología');
});

test('construir con metal en sectores propios, respetando el máximo de cada nave', () => {
  let st = cp(game(2)); st.players[0].res.metal = 20;
  st = act(st, { type: 'action', what: 'build', by: 0 });
  const [q, r] = D.unkey(st.players[0].home);
  st = act(st, { type: 'build', q, r, what: 'cruiser', by: 0 });
  assert.equal(st.players[0].res.metal, 20 - D.SHIPS.cruiser.cost);
  assert.equal(R.shipCount(st, 0, 'cruiser'), 1);
  assert.ok(!R.buildOptions(st, 0).some(b => b.what === 'starbase'), 'la base estelar necesita tecnología');
  st = act(st, { type: 'build', q, r, what: 'interceptor', by: 0 });
  assert.equal(st.pending.left, 0); st = act(st, { type: 'done', by: 0 }); assert.equal(st.cur, 1);
});

test('mover: por agujeros de gusano, hasta el movimiento del motor, frenando donde hay enemigos', () => {
  const { st, q, r } = withSector(game(2), { owner: null, npc: [{ type: 'ancient', dmg: 0 }] });
  const [hq, hr] = D.unkey(st.players[0].home);
  const t = R.moveTargets(st, 0, hq, hr, 'interceptor');
  assert.ok(t.some(([a, b]) => a === q && b === r), 'llega al sector vecino');
  assert.ok(t.length <= 6, 'con motor nuclear, un paso');
  let s2 = act(st, { type: 'action', what: 'move', by: 0 });
  s2 = act(s2, { type: 'move', q: hq, r: hr, ship: 'interceptor', to: [q, r], by: 0 });
  assert.equal(s2.map[D.key(q, r)].ships.length, 1);
  // trabado: con un Antiguo y una sola nave no puede salir
  assert.equal(R.moveTargets(s2, 0, q, r, 'interceptor').length, 0);
});

test('combate: contra los Antiguos con dados fijos; el que gana toma el sector, saca reputación y gana el descubrimiento', () => {
  let { st, q, r } = withSector(game(2), { owner: null, npc: [{ type: 'ancient', dmg: 0 }] });
  // una flota fuerte de 0 en el sector
  st.map[D.key(q, r)].ships = [{ id: 90, pl: 0, type: 'dreadnought', dmg: 0 }, { id: 91, pl: 0, type: 'dreadnought', dmg: 0 }];
  st = passAll(st);
  const c = st.map[D.key(q, r)];
  assert.equal(c.npc.length, 0, 'el Antiguo fue destruido');
  assert.equal(c.owner, 0, 'toma el sector');
  assert.equal(st.players[0].rep.length, 1, 'se quedó una ficha de reputación');
  assert.equal(c.def, null);
  // el descubrimiento queda para elegir al empezar su turno
  if (st.cur === 0) assert.equal(st.pending?.kind, 'discovery'); else assert.deepEqual(st.players[0].queue, [D.key(q, r)]);
});

test('combate: un 6 siempre pega, un 1 siempre falla, y el daño destruye cuando supera el casco', () => {
  // 0 ataca a la nave de 1 con dados fijos: 6 (pega aunque haya escudo), 1 (falla)
  let { st, q, r } = withSector(game(2), { owner: 1 });
  st.players[1].bp.interceptor = ['ion', 'ndrive', 'nsource', 'gauss']; st.players[1].techs.militar.push('gauss');
  st.map[D.key(q, r)].ships = [{ id: 1, pl: 1, type: 'interceptor', dmg: 0 }, { id: 2, pl: 0, type: 'interceptor', dmg: 0 }];
  for (const k of Object.keys(st.map)) if (D.key(q, r) !== k) st.map[k].npc = [];
  // misiles: no hay; ronda 1: iniciativa igual (2+1): defiende 1 → tira primero. Valores: 1 falla; 0 tira 6 → pega (1 de daño > casco 0)
  const rng = scripted([0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  st = passAll(st, rng);
  const ships = st.map[D.key(q, r)].ships;
  assert.deepEqual(ships.map(s => s.pl), [0], 'la nave de 1 fue destruida y la de 0 quedó');
});

test('bombardeo: con naves solas en un sector enemigo sin defensa se destruye su población y pierde el control', () => {
  let { st, q, r } = withSector(game(2, { species: ['onix', 'humanos'] }), { owner: 1 });
  st.players[0] = { ...st.players[0] }; st.players[0].species = 'onix'; if (!R.hasTech(st.players[0], 'bombs')) st.players[0].techs.militar.push('bombs');
  const c = st.map[D.key(q, r)]; c.pop = [{ pl: 1, r: 'metal' }]; st.players[1].k.metal++;
  c.ships = [{ id: 5, pl: 0, type: 'interceptor', dmg: 0 }];
  st = passAll(st);
  const c2 = st.map[D.key(q, r)];
  assert.deepEqual(c2.pop, [null]); assert.equal(c2.owner, 0, 'sin población, el sector pasa a quien tiene las naves');
});

test('investigar: se paga con ciencia, cada tecnología de la rama descuenta 1 (sin bajar del mínimo) y suma puntos por rama', () => {
  let st = cp(game(2)); const P = st.players[0];
  st.market = ['gauss', 'plasma', 'hull2']; P.res.ciencia = 30;
  assert.equal(R.techCost(P, 'plasma'), D.TECHS.plasma.cost);
  st = act(st, { type: 'action', what: 'research', by: 0 });
  st = act(st, { type: 'research', tech: 'gauss', by: 0 });
  assert.ok(R.hasTech(st.players[0], 'gauss')); assert.equal(st.players[0].res.ciencia, 30 - D.TECHS.gauss.cost);
  assert.equal(R.techCost(st.players[0], 'plasma'), D.TECHS.plasma.cost - 1, 'descuento por la rama');
  assert.ok(!st.market.includes('gauss'));
  const s2 = cp(st); s2.players[0].techs.militar = ['gauss', 'plasma', 'missile', 'starbase'];
  assert.equal(R.breakdown(s2, 0).Tecnología, 1, '4 en una rama: 1 punto');
  assert.ok(R.upgradeOptions(s2, 0).some(u => u.part === 'plasma'), 'ya se puede poner el cañón de plasma');
});

test('población avanzada y estructuras: hacen falta sus tecnologías', () => {
  let st = cp(game(2)); const P = st.players[0];
  assert.equal(R.colonySpots(st, 0).length, 0, 'el lugar gris avanzado del mundo de origen necesita Metasíntesis');
  P.techs.nano.push('metasyn');
  assert.ok(R.colonySpots(st, 0).length >= 1);
  P.techs.red.push('orbital'); P.res.metal = 20;
  assert.ok(R.buildOptions(st, 0).some(b => b.what === 'orbital'));
  st = act(st, { type: 'action', what: 'build', by: 0 });
  const [q, r] = D.unkey(P.home);
  st = act(st, { type: 'build', q, r, what: 'orbital', by: 0 });
  assert.ok(R.colonySpots(st, 0).some(s => s.i === -1), 'el orbital es un lugar más');
});

test('Vigías de Draco: no pelean con los Antiguos y pueden tomar sus sectores', () => {
  const st0 = R.newGame({ players: players(2), species: ['draco', 'humanos'] }, createRng(5));
  let { st, q, r } = withSector(st0, { owner: null, npc: [{ type: 'ancient', dmg: 0 }] });
  assert.ok(R.claimTargets(st, 0).some(([a, b]) => a === q && b === r));
  st.map[D.key(q, r)].ships = [{ id: 7, pl: 0, type: 'interceptor', dmg: 0 }];
  st = passAll(st);
  assert.equal(st.map[D.key(q, r)].npc.length, 1, 'el Antiguo sigue ahí');
  assert.ok(R.breakdown(st, 0).Especie >= 1, 'suma por los Antiguos que quedan');
});

test('partidas completas de bots fácil con todas las especies terminan', async () => {
  const bots = await import('../games/nebula/bots.js');
  for (let seed = 1; seed <= 4; seed++) {
    const sp = D.SPECIES_IDS.slice(seed % 3, seed % 3 + 4);
    let st = R.newGame({ players: players(4), species: sp, short: true }, createRng(seed)); const rng = createRng(seed * 9);
    for (let i = 0; i < 4000 && st.phase !== 'over'; i++) {
      const seat = R.actors(st)[0], a = bots.policy(st, seat, 'facil', rng);
      const n = R.applyAction(st, { ...a, by: seat }, rng); assert.notEqual(n, st, `jugada rechazada: ${JSON.stringify(a)}`); st = n;
    }
    assert.equal(st.phase, 'over');
  }
});
