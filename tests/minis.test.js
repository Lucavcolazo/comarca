// Tests de las 7 mini-expansiones de la Big Box.   node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../games/comarca/rules.js';

const players = n => Array.from({ length: n }, (_, i) => ({ name: `J${i + 1}`, color: ['#c8372d', '#2f6fd0', '#2e9d58'][i] }));
const game = exp => R.newGame({ players: players(2), river: false, exp, seed: 1 });
/** Pone la ficha `id` en la mano de quien juega y la coloca (sin resolver fases especiales). */
const place = (st, id, x, y, rot) => R.applyAction({ ...st, current: id }, { type: 'place', x, y, rot });
const meeple = (st, x, y, feat, kind = 'normal') => R.applyAction(st, { type: 'meeple', x, y, feat, kind });
const pass = st => R.applyAction(st, { type: 'meeple' });
const rootOf = (st, x, y, li) => R.find(st, st.board[R.key(x, y)].base + li);

test('cantidad de fichas de cada mini', () => {
  const n = k => R.EXPANSIONS[k].reduce((s, d) => s + d.count, 0);
  assert.deepEqual(['flier', 'ferries', 'gold', 'magic', 'robbers', 'crop'].map(n), [8, 8, 8, 8, 8, 6]);
  assert.equal(R.EXPANSIONS.messages.length, 0); // Mensajes no trae fichas
  assert.equal(Object.keys(R.MESSAGES).length, 8);
});

test('mago: +1 por ficha al cerrar; después vuelve a la caja', () => {
  let st = game(['magic']);
  st.mage = { x: 0, y: 0, li: 0 }; // sobre la ciudad de la ficha inicial
  st = place(st, 'E', 0, -1, 2);
  st = meeple(st, 0, -1, 0);
  assert.equal(st.players[0].score, 4 + 2);
  assert.equal(st.mage, null);
});

test('bruja: la ciudad vale la mitad (para arriba)', () => {
  let st = game(['magic']);
  st.witch = { x: 0, y: 0, li: 0 };
  st = place(st, 'E', 0, -1, 2);
  st = meeple(st, 0, -1, 0);
  assert.equal(st.players[0].score, 2);
});

test('mago y bruja: al poner una ficha con magia hay que mover una figura', () => {
  let st = game(['magic']);
  st = place(st, 'MF', 0, -1, 2); // magia; su ciudad queda abierta
  assert.equal(st.phase, 'magic');
  const o = R.magicTargets(st, 'mage')[0];
  st = R.applyAction(st, { type: 'magic', fig: 'mage', ...o });
  assert.deepEqual(st.mage, o);
  assert.equal(st.phase, 'meeple');
});

test('oro: dos lingotes al poner la ficha; los cobra quien gana la construcción; al final según la tabla', () => {
  let st = game(['gold']);
  st = place(st, 'OA', 1, 0, 0); // camino que sigue al de la ficha inicial
  assert.equal(st.phase, 'gold');
  st = R.applyAction(st, { type: 'gold', x: 0, y: 0 }); // el segundo lingote, en la ficha inicial
  assert.equal(st.gold['1,0'], 1); assert.equal(st.gold['0,0'], 1);
  st = pass(st);
  st.deck = [];
  st = place(st, 'E', 0, -1, 2); // J2 cierra la ciudad de la ficha inicial con un caballero
  st = meeple(st, 0, -1, 0);
  assert.equal(st.players[1].goldBars, 1);
  assert.equal(st.gold['0,0'], undefined);
  assert.equal(st.phase, 'over');
  assert.equal(st.players[1].byCat.Oro, 1);
  assert.equal(R.goldValue(4), 8); assert.equal(R.goldValue(10), 40);
});

test('ladrones: tu ladrón sobre otro se lleva la mitad de lo que cobra y vuelve', () => {
  let st = game(['robbers']);
  st = place(st, 'LA', 0, 1, 1); // ficha con bolsa
  assert.equal(st.bagTile, true);
  st = R.applyAction(st, { type: 'robber', target: 1 });
  assert.equal(st.players[0].robTarget, 1);
  st = pass(st);
  st = place(st, 'E', 0, -1, 2); // J2 cierra una ciudad de 2: +4
  st = meeple(st, 0, -1, 0);
  assert.equal(st.players[1].score, 4);
  assert.equal(st.players[0].score, 2);
  assert.equal(st.players[0].robTarget, -1);
  assert.equal(st.players[0].byCat.Ladrones, 2);
});

test('ladrones: si sigue en el marcador al final, +3', () => {
  let st = game(['robbers']);
  st = place(st, 'LA', 0, 1, 1);
  st = R.applyAction(st, { type: 'robber', target: 1 });
  st.deck = [];
  st = pass(st);
  assert.equal(st.phase, 'over');
  assert.equal(st.players[0].score, 3);
});

test('mensajes: caer en un múltiplo de 5 en tu turno saca un mensaje (o 2 puntos)', () => {
  let st = game(['messages']);
  st.players[0].track = [1, 0];
  st = place(st, 'E', 0, -1, 2);
  st = meeple(st, 0, -1, 0); // +4 → la figura llega a 5
  assert.equal(st.phase, 'message');
  assert.ok(R.MESSAGES[st.message]);
  st = R.applyAction(st, { type: 'message', take: false });
  assert.equal(st.players[0].score, 6);
  assert.equal(st.phase, 'place');
  assert.equal(st.cur, 1);
});

test('círculo en el trigo: "agregar" suma un caballero donde ya tenés uno', () => {
  let st = game(['crop']);
  st = place(st, 'CE', 0, -1, 0); // círculo del escudo: ciudades al norte y al sur
  st = meeple(st, 0, -1, 0); // caballero en la ciudad norte (abierta)
  assert.equal(st.phase, 'crop');
  st = R.applyAction(st, { type: 'crop', mode: 'add' });
  const r = rootOf(st, 0, -1, 0);
  assert.equal(st.meeples.filter(m => R.find(st, m.fid) === r).length, 2);
  assert.equal(st.players[0].meeples, 5);
});

test('círculo en el trigo: "sacar" devuelve un caballero a la mano', () => {
  let st = game(['crop']);
  st = place(st, 'CE', 0, -1, 0);
  st = meeple(st, 0, -1, 0);
  st = R.applyAction(st, { type: 'crop', mode: 'remove' });
  assert.equal(st.meeples.length, 0);
  assert.equal(st.players[0].meeples, 7);
});

test('transbordadores: la balsa une dos caminos del lago', () => {
  let st = game(['ferries']);
  st = place(st, 'BB', 1, 0, 0); // muelles al N, O y S; el O sigue el camino de la ficha inicial
  assert.equal(st.phase, 'ferry');
  assert.equal(R.ferryPairs(st).length, 3);
  st = R.applyAction(st, { type: 'ferry', a: 1, b: 0 }); // une O con N
  assert.equal(rootOf(st, 1, 0, 1), rootOf(st, 1, 0, 0));
  assert.notEqual(rootOf(st, 1, 0, 2), rootOf(st, 1, 0, 0));
  assert.equal(st.phase, 'meeple');
});

test('máquina voladora: el seguidor vuela 1 a 3 fichas en la dirección del aparato', () => {
  let st = game(['flier']);
  for (let x = 0; x >= -2; x--) st = pass(place(st, 'B', x, 1, 0)); // monasterios hacia el oeste, debajo de la ficha inicial
  st = place(st, 'FG', 1, 1, 0); // aparato apuntando al oeste
  assert.equal(R.canFly(st), true);
  const me = st.cur;
  st = R.applyAction(st, { type: 'fly' });
  assert.equal(st.phase, 'flier');
  assert.ok(st.fly.roll >= 1 && st.fly.roll <= 3);
  assert.equal(st.fly.x, 1 - st.fly.roll); assert.equal(st.fly.y, 1);
  const o = R.flySpots(st)[0];
  st = R.applyAction(st, { type: 'land', li: o.li });
  assert.equal(st.meeples.length, 1);
  assert.equal(st.meeples[0].pl, me);
  assert.ok(st.meeples[0].x <= 0 && st.meeples[0].x >= -2); // aterrizó en un monasterio al oeste
  assert.equal(st.players[me].meeples, 6);
});

test('partidas al azar con las 7 mini y las grandes terminan bien', () => {
  const ALL = ['flier', 'messages', 'ferries', 'gold', 'magic', 'robbers', 'crop', 'inns', 'traders', 'king', 'dragon', 'abbey'];
  for (let seed = 1; seed <= 40; seed++) {
    const n = 2 + (seed % 4);
    let st = R.newGame({ players: players(3).concat(players(3)).slice(0, n).map((p, i) => ({ ...p, name: 'J' + i })), exp: ALL.filter((_, i) => ((seed * 13) >> i) & 1 || i < 7), river: seed % 2 === 0, seed });
    let r = seed * 7919; const rnd = k => { r = (r * 16807) % 2147483647; return r % k; };
    let guard = 0;
    while (st.phase !== 'over' && guard++ < 3000) {
      const ph = st.phase;
      if (ph === 'place') { const sp = R.legalSpots(st, st.current); const p = sp[rnd(sp.length)]; st = R.applyAction(st, { type: 'place', x: p.x, y: p.y, rot: p.rots[rnd(p.rots.length)] }); }
      else if (ph === 'meeple') {
        if (st.bagTile && rnd(2)) { st = R.applyAction(st, { type: 'robber', target: (st.cur + 1) % n }); continue; }
        if (R.canFly(st) && rnd(3) === 0) { st = R.applyAction(st, { type: 'fly' }); continue; }
        const sp = R.meepleSpots(st);
        st = sp.length && rnd(3) ? (s => R.applyAction(st, { type: 'meeple', x: s.x, y: s.y, feat: s.li, kind: s.kinds[0] }))(sp[rnd(sp.length)]) : R.applyAction(st, { type: 'meeple' });
      } else st = R.applyAction(st, { type: 'timeout' });
    }
    assert.equal(st.phase, 'over', `partida ${seed} no terminó`);
    for (const p of st.players) assert.equal(Object.values(p.byCat || {}).reduce((a, b) => a + b, 0), p.score);
  }
});
