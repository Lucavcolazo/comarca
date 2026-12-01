// Fase 1 · contrato de juego: la misma suite corre sobre TODO juego registrado en games/index.js.
// Si un juego cumple el contrato, la sesión, la red, los bots, las estadísticas y la cripto lo pueden usar sin conocerlo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GAMES } from '../games/index.js';
import { Session } from '../core/session.js';
import { createRng, pick } from '../core/rng.js';
import { stateHash } from '../core/hash.js';
import { players } from './helpers.js';

const FN = ['newGame', 'legalActions', 'applyAction', 'actors', 'canAct', 'isOver', 'view', 'result'];
const FORBIDDEN = ['seed', 'rng'];
const keysIn = (x, out = new Set()) => { if (x && typeof x === 'object') for (const k of Object.keys(x)) { out.add(k); keysIn(x[k], out); } return out; };

/** Juega una partida completa a través de la sesión (como lo haría la interfaz, un bot o la red). */
function playThrough(game, n, seed, probe = () => { }) {
  const rng = createRng(seed), r = createRng(seed ^ 0xabc), session = new Session(game, { rng });
  session.start(game.testOpts || {}, players(n));
  for (let i = 0; i < 20000 && !session.isOver(); i++) {
    probe(session, r);
    const actors = session.actors(); assert.ok(actors.length > 0, 'una partida en curso tiene a alguien que juega');
    const seat = pick(r, actors);
    let L = game.legalActions(session.state, seat).filter(a => a.type !== 'undo');
    if (!L.length) L = game.legalActions(session.state, seat);
    assert.ok(L.length > 0, `el asiento ${seat} está en actors() pero no tiene jugadas legales`);
    // se evitan las ofertas de trato (hacen más lento el juego sin cambiar lo que se prueba)
    const better = L.filter(a => !['offer', 'counter', 'cancelOffer'].includes(a.type));
    const pool = better.length ? better : L;
    const res = session.submit(seat, pool[r.int(pool.length)]);
    assert.ok(res.ok, `la sesión rechazó una jugada legal: ${res.error}`);
  }
  return session;
}

for (const game of GAMES) {
  const [min, max] = game.jugadores;

  test(`[${game.id}] el contrato está completo`, () => {
    assert.match(game.id, /^[a-z]+$/); assert.ok(game.nombre); assert.ok(min >= 1 && max >= min);
    for (const f of FN) assert.equal(typeof game[f], 'function', `falta ${f}`);
    assert.equal(typeof game.scene, 'function', 'falta scene()');
    const st = game.newGame(game.testOpts || {}, players(min), createRng(1));
    assert.equal(st.v, 3, 'el estado es de la versión 3');
    for (const k of FORBIDDEN) assert.ok(!(k in st), `el estado no guarda ${k}`);
    assert.equal(game.isOver(st), false);
    assert.deepEqual(game.result(st).winners, [], 'sin ganadores antes de terminar');
  });

  test(`[${game.id}] partidas completas por la sesión, de ${min} a ${Math.min(max, min + 2)} jugadores: terminan, dan resultado y se reproducen`, () => {
    for (let n = min; n <= Math.min(max, min + 2); n++) for (let seed = 1; seed <= 3; seed++) {
      const session = playThrough(game, n, seed * 31 + n);
      assert.ok(session.isOver(), `${game.id} con ${n} jugadores no terminó`);
      const r = session.result();
      assert.equal(r.over, true); assert.equal(r.ranking.length, n);
      assert.ok(r.ranking.every(x => Number.isFinite(x.points) && typeof x.name === 'string'));
      assert.ok(r.winners.length >= 1 && r.winners.every(s => s >= 0 && s < n));
      assert.deepEqual(r.ranking.map(x => x.points), [...r.ranking.map(x => x.points)].sort((a, b) => b - a), 'el ranking va de mayor a menor');
      assert.equal(stateHash(session.replayState()), session.hash(), 'el registro reproduce la partida exacta');
      assert.deepEqual(game.actors(session.state), [], 'terminada: no juega nadie');
      assert.equal(session.submit(0, { type: 'end' }).ok, false, 'no se acepta nada después del final');
    }
  });

  test(`[${game.id}] quién puede jugar es coherente con las jugadas legales y la vista no filtra el azar`, () => {
    let checked = 0;
    playThrough(game, min, 7, (session, r) => {
      const st = session.state;
      if (r.int(4)) return;
      for (const seat of game.actors(st)) for (const a of game.legalActions(st, seat).slice(0, 5)) {
        assert.ok(game.canAct(st, seat, { ...a, by: seat }), `canAct rechaza una jugada legal (${JSON.stringify(a)})`); checked++;
      }
      for (let seat = 0; seat < min; seat++) {
        const v = game.view(st, seat), j = JSON.parse(JSON.stringify(v));
        for (const k of FORBIDDEN) assert.ok(!keysIn(j).has(k), `la vista filtra "${k}"`);
        assert.equal(JSON.stringify(game.view(st, seat)), JSON.stringify(v), 'la vista es determinista');
      }
      // quien no tiene que jugar no tiene jugadas que cambien el juego (salvo responder un trato o descartar)
      const others = [...Array(min).keys()].filter(s => !game.actors(st).includes(s));
      for (const s of others) assert.equal(game.legalActions(st, s).filter(a => !['accept', 'reject', 'counter', 'discard'].includes(a.type)).length, 0);
    });
    assert.ok(checked >= 3, `solo se pudieron comprobar ${checked} jugadas`);
  });

  test(`[${game.id}] la sesión pone la identidad, rechaza lo inválido y avisa a los que escuchan`, () => {
    const session = new Session(game, { rng: createRng(5) }), seen = [];
    session.subscribe(ev => seen.push(ev.kind));
    assert.equal(session.submit(0, { type: 'x' }).ok, false, 'sin partida no se acepta nada');
    session.start(game.testOpts || {}, players(min));
    assert.deepEqual(seen, ['start']);
    assert.equal(session.submit(99, { type: 'x' }).ok, false, 'asiento inválido');
    assert.equal(session.submit(0, { type: 'esto-no-existe' }).ok, false, 'jugada inventada');
    const actor = game.actors(session.state)[0], other = (actor + 1) % min;
    const legal = game.legalActions(session.state, actor)[0];
    // quien no tiene el turno no puede hacer la jugada de otro, ni siquiera diciendo que es el otro
    if (!game.actors(session.state).includes(other)) assert.equal(session.submit(other, { ...legal, by: actor }).ok, false);
    const before = session.hash();
    assert.equal(session.submit(actor, { ...legal, by: other }).ok, true, 'la sesión ignora el by que traiga la jugada y usa el asiento real');
    assert.notEqual(session.hash(), before);
    assert.equal(seen.at(-1), 'move'); assert.equal(session.log.moves.length, 1);
    assert.equal(session.log.moves[0].a.by, actor, 'en el registro queda quien de verdad jugó');
  });
}

test('el registro de juegos no repite ids y tiene al menos dos juegos de verdad y uno de prueba', () => {
  const ids = GAMES.map(g => g.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(GAMES.filter(g => !g.hidden).length >= 2); assert.ok(GAMES.some(g => g.hidden));
});

test('el catálogo de las pantallas de inicio coincide con el registro de juegos', async () => {
  const { CATALOG } = await import('../games/catalog.js');
  assert.deepEqual(CATALOG.map(c => c.id), GAMES.map(g => g.id));
  for (const c of CATALOG) { const g = GAMES.find(x => x.id === c.id); assert.equal(c.nombre, g.nombre); assert.equal(!!c.hidden, !!g.hidden); if (g.page) assert.equal(c.page, g.page); }
});

test('un juego nuevo se suma sin tocar core/: el ta-te-ti son menos de 200 líneas', () => {
  let lines = 0;
  for (const f of ['rules.js', 'index.js', 'scene.js']) lines += readFileSync(new URL(`../games/tictactoe/${f}`, import.meta.url), 'utf8').split('\n').length;
  assert.ok(lines < 200, `el ta-te-ti tiene ${lines} líneas`);
});
