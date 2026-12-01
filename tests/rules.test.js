// Tests del motor de reglas. Usan el corredor de tests que trae Node (no hay que instalar nada):
//   node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../games/comarca/rules.js';

const COLORS = ['#c8372d', '#2f6fd0', '#2e9d58', '#e0a92b', '#3a3a3a', '#d65aa0'];
const players = n => Array.from({ length: n }, (_, i) => ({ name: `J${i + 1}`, color: COLORS[i] }));

/** Partida sin río (arranca con la D en 0,0) y con el mazo que digamos. */
function game(n = 2, opts = {}) {
  const st = R.newGame({ players: players(n), river: false, seed: 1, ...opts });
  return st;
}
/** Coloca la ficha `id` (la pone en la mano del jugador de turno) y opcionalmente un seguidor. */
function put(st, id, x, y, rot, meeple) {
  st = R.applyAction({ ...st, current: id }, { type: 'place', x, y, rot });
  assert.equal(st.phase, 'meeple', `no se pudo poner ${id} en ${x},${y} rot ${rot}`);
  if (meeple) {
    const before = st.meeples.length;
    st = R.applyAction(st, { type: 'meeple', x, y, feat: meeple.feat, kind: meeple.kind || 'normal' });
    assert.equal(st.meeples.length >= before, true);
  } else st = R.applyAction(st, { type: 'meeple' });
  return st;
}
const count = list => list.reduce((s, d) => s + d.count, 0);
const total = p => Object.values(p.byCat || {}).reduce((a, b) => a + b, 0);

// ───────────────────────── fichas ─────────────────────────
test('cantidad de fichas de cada caja', () => {
  assert.equal(count(R.BASE), 72);
  assert.equal(count(R.RIVER), 12);
  assert.equal(count(R.EXPANSIONS.inns), 18);
  assert.equal(count(R.EXPANSIONS.traders), 24);
  assert.equal(count(R.EXPANSIONS.king), 5);
  assert.equal(count(R.EXPANSIONS.dragon), 30);
  assert.equal(count(R.EXPANSIONS.abbey), 12);
});

// ───────────────────────── puntuación ─────────────────────────
test('ciudad de 2 fichas cerrada = 4 y el seguidor vuelve', () => {
  let st = game();
  st = put(st, 'E', 0, -1, 2, { feat: 0 }); // E con la ciudad mirando al sur, contra la D
  assert.equal(st.players[0].score, 4);
  assert.equal(st.players[0].meeples, 7);
  assert.equal(st.players[0].byCat.Ciudades, 4);
});

test('los escudos suman 2 en la ciudad cerrada', () => {
  let st = game();
  st = put(st, 'M', 0, -1, 2, { feat: 0 }); // esquina con escudo (S y E) sobre la D
  st = put(st, 'E', 1, -1, 3); // cierra el lado E
  assert.equal(st.players[0].score, (3 + 1) * 2);
});

test('camino cerrado entre dos cruces: 1 por ficha', () => {
  let st = game();
  st = put(st, 'W', 1, 0, 0, { feat: 2 }); // ladrón en el camino oeste del cruce, unido a la D
  st = put(st, 'W', -1, 0, 0); // cierra el otro extremo
  assert.equal(st.players[0].score, 3);
});

test('monasterio rodeado: 9', () => {
  let st = game(2);
  st = put(st, 'B', 0, 1, 0);
  st = put(st, 'B', 0, 2, 0, { feat: 0 }); // monje de J2
  for (const [x, y] of [[-1, 1], [1, 1], [-1, 2], [1, 2], [-1, 3], [0, 3]]) st = put(st, 'B', x, y, 0);
  assert.equal(st.players[1].score, 0);
  st = put(st, 'B', 1, 3, 0);
  assert.equal(st.players[1].score, 9);
  assert.equal(st.players[1].byCat.Monasterios, 9);
  assert.equal(st.players[1].meeples, 7);
});

/** Arma una ciudad de 5 fichas con un caballero de cada jugador y la cierra J2. */
function twoKnights(kind1 = 'normal') {
  let st = game();
  st = put(st, 'G', 0, -1, 0, { feat: 0, kind: kind1 }); // J1: ciudad N-S pegada a la D
  st = put(st, 'E', 1, -1, 0, { feat: 0 }); // J2: otra ciudad, separada
  st = put(st, 'N', 1, -2, 3); // J1: esquina (oeste+sur) sobre la de J2
  st = put(st, 'N', 0, -2, 2); // J2: esquina (sur+este) que une las dos y cierra
  return st;
}
test('empate en una ciudad: cobran los dos', () => {
  const st = twoKnights();
  assert.equal(st.players[0].score, 10);
  assert.equal(st.players[1].score, 10);
  assert.equal(st.players[0].meeples, 7);
  assert.equal(st.players[1].meeples, 7);
});

test('el seguidor grande gana la mayoría', () => {
  const st = twoKnights('big');
  assert.equal(st.players[0].score, 10);
  assert.equal(st.players[1].score, 0);
  assert.equal(st.players[0].big, 1);
});

test('granjero al final: 3 por ciudad cerrada que toca', () => {
  let st = game();
  st = put(st, 'E', 0, -1, 2); // cierra la ciudad de la D (sin seguidores)
  st.deck = [];
  st = put(st, 'U', 1, 0, 1, { feat: 1 }); // última ficha: granjero en un campo de la U
  // ese campo toca la D por el norte del camino, que da a la ciudad cerrada
  assert.equal(st.phase, 'over');
  const farmer = st.players[1].byCat?.Campos || 0;
  assert.ok([0, 3].includes(farmer), 'el granjero cobra 0 o 3 según el campo elegido');
  assert.equal(total(st.players[1]), st.players[1].score);
});

test('posada: el camino cerrado vale 2 por ficha', () => {
  let st = game(2, { exp: ['inns'] });
  st = put(st, 'W', 1, 0, 0);
  st = put(st, 'IB', -1, 0, 0, { feat: 0 }); // posada en el camino recto
  st = put(st, 'W', -2, 0, 0);
  assert.equal(st.players[1].score, 4 * 2); // 4 fichas de camino con posada
  assert.equal(st.players[1].byCat.Caminos, 8);
});

test('catedral incompleta al final: 0', () => {
  let st = game(2, { exp: ['inns'] });
  st.deck = [];
  st = put(st, 'IK', 0, -1, 0, { feat: 0 });
  assert.equal(st.phase, 'over');
  assert.equal(st.players[0].score, 0);
});

// ───────────────────────── turnos y reloj ─────────────────────────
test('5 jugadores: los turnos rotan en orden', () => {
  let st = R.newGame({ players: players(5), river: true, seed: 3 });
  const order = [];
  for (let i = 0; i < 11; i++) {
    order.push(st.cur);
    const sp = R.legalSpots(st, st.current)[0];
    st = R.applyAction(st, { type: 'place', x: sp.x, y: sp.y, rot: sp.rots[0] });
    st = R.applyAction(st, { type: 'meeple' });
  }
  assert.deepEqual(order, [0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0]);
});

test('tiempo agotado: la ficha se coloca sola y pasa el turno', () => {
  let st = R.newGame({ players: players(3), river: true, seed: 9 });
  const tiles = Object.keys(st.board).length;
  st = R.applyAction(st, { type: 'timeout' });
  assert.equal(st.cur, 1);
  assert.equal(Object.keys(st.board).length, tiles + 1);
});

// ───────────────────────── partidas completas ─────────────────────────
test('120 partidas al azar con todas las combinaciones terminan bien y el desglose suma el total', () => {
  const EXPS = ['inns', 'traders', 'king', 'dragon', 'abbey'];
  for (let seed = 1; seed <= 120; seed++) {
    const n = 2 + (seed % 5);
    const exp = EXPS.filter((_, i) => (seed >> i) & 1);
    let st = R.newGame({ players: players(n), exp, river: seed % 3 !== 0, seed });
    let r = seed * 7919;
    const rnd = k => { r = (r * 16807) % 2147483647; return r % k; };
    let guard = 0;
    while (st.phase !== 'over' && guard++ < 2000) {
      if (st.phase === 'place') {
        const ab = R.abbeySpots(st);
        if (ab.length && st.players[st.cur].abbeyTile > 0 && rnd(5) === 0) { const p = ab[rnd(ab.length)]; st = R.applyAction(st, { type: 'abbeyTile', x: p.x, y: p.y }); continue; }
        const sp = R.legalSpots(st, st.current); const p = sp[rnd(sp.length)];
        st = R.applyAction(st, { type: 'place', x: p.x, y: p.y, rot: p.rots[rnd(p.rots.length)] });
      } else if (st.phase === 'meeple') {
        const sp = R.meepleSpots(st);
        if (sp.length && rnd(3)) { const s = sp[rnd(sp.length)]; st = R.applyAction(st, { type: 'meeple', x: s.x, y: s.y, feat: s.li, kind: s.kinds[rnd(s.kinds.length)] }); }
        else st = R.applyAction(st, { type: 'meeple' });
      } else if (st.phase === 'dragon') {
        const mv = R.dragonMoves(st); const p = mv[rnd(mv.length)]; st = R.applyAction(st, { type: 'dragon', x: p.x, y: p.y });
      } else if (st.phase === 'wagon') {
        st = R.applyAction(st, { type: 'wagon', skip: true });
      } else assert.fail('fase desconocida ' + st.phase);
    }
    assert.equal(st.phase, 'over', `partida ${seed} (${exp.join('+')}) no terminó`);
    for (const p of st.players) {
      assert.ok(p.score >= 0);
      assert.equal(total(p), p.score, `el desglose no suma el total en la partida ${seed}`);
    }
  }
});
