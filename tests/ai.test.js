// Fase 3 · IA: los bots no hacen trampa, juegan legal, terminan las partidas y la búsqueda encuentra lo obvio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../games/index.js';
import { Session } from '../core/session.js';
import { createRng } from '../core/rng.js';
import { chooseMove, LEVELS } from '../core/ai/bot.js';
import { search, budgetFor, createSearch } from '../core/ai/mcts.js';
import { createBotDriver } from '../core/ai/driver.js';
import { playMatch } from '../core/ai/arena.js';
import { players } from './helpers.js';

const G = id => GAMES.find(g => g.id === id);
const botsOf = async id => G(id).bots();
const sum = o => Object.values(o).reduce((a, b) => a + b, 0);

/** Una partida a medias, jugada por bots rápidos, para probar sobre estados de verdad. */
async function midGame(id, n, steps, seed = 3) {
  const game = G(id), bots = await botsOf(id), rng = createRng(seed), s = new Session(game, { rng });
  s.start(game.testOpts || {}, players(n));
  for (let i = 0; i < steps && !s.isOver(); i++) { const seat = s.actors()[0]; s.submit(seat, chooseMove({ game, bots, state: s.state, seat, level: 'facil', rng })); }
  return { game, bots, s };
}

test('el presupuesto de tiempo se adapta: una sola jugada no se piensa y el tope se respeta', () => {
  assert.equal(budgetFor(1), 0); assert.ok(budgetFor(3) < budgetFor(30)); assert.equal(budgetFor(500, 5000), 5000); assert.ok(budgetFor(500) <= 8000);
});

test('la búsqueda (ultra) gana si puede y bloquea la jugada ganadora del rival en el ta-te-ti', async () => {
  const game = G('tictactoe'), bots = await botsOf('tictactoe');
  const st = (board, cur) => ({ ...game.newGame({}, players(2), createRng(1)), board, cur });
  let r = search({ game, bots, view: st([0, 0, null, 1, 1, null, null, null, null], 0), seat: 0, iterations: 400, rng: createRng(5) });
  assert.equal(r.action.cell, 2, 'gana si puede');
  // el 0 amenaza con 0-1-2; al 1 le toca y tiene que bloquear en la 2
  r = search({ game, bots, view: st([0, 0, null, 1, null, null, null, null, null], 1), seat: 1, iterations: 600, rng: createRng(5) });
  assert.equal(r.action.cell, 2, 'bloquea');
});

test('el ultra no pierde contra un bot al azar en el ta-te-ti', async () => {
  const game = G('tictactoe'), bots = await botsOf('tictactoe');
  for (let seed = 1; seed <= 10; seed++) {
    const lv = seed % 2 ? ['ultra', 'facil'] : ['facil', 'ultra'];
    const r = playMatch(game, bots, lv, { seed, ultraIterations: 250 });
    assert.ok(r.over);
    assert.ok(r.winners.length === 2 || r.winners.includes(lv.indexOf('ultra')), `el ultra perdió (semilla ${seed}): ${JSON.stringify(r)}`);
  }
});

for (const id of ['comarca', 'isla']) {
  test(`[${id}] sin trampas: la jugada depende solo de la vista (cambiar lo oculto no la cambia)`, async () => {
    const { game, bots, s } = await midGame(id, 3, id === 'isla' ? 90 : 30);
    const seat = s.actors()[0], st = s.state;
    // otra mesa posible con lo mismo a la vista: se cambia el mazo
    const alt = JSON.parse(JSON.stringify(st));
    if (id === 'isla') alt.devDeck = alt.devDeck.slice().reverse(); else alt.deck = alt.deck.slice().reverse();
    assert.deepEqual(game.view(alt, seat), game.view(st, seat), 'las dos mesas se ven igual');
    for (const level of LEVELS) {
      const a1 = chooseMove({ game, bots, state: st, seat, level, rng: createRng(9), iterations: 25, maxMs: 400 });
      const a2 = chooseMove({ game, bots, state: alt, seat, level, rng: createRng(9), iterations: 25, maxMs: 400 });
      assert.deepEqual(a1, a2, `${level} decidió distinto con la misma vista`);
    }
  });

  test(`[${id}] determinize arma una mesa posible: se ve igual que la real y conserva los recursos`, async () => {
    const { game, bots, s } = await midGame(id, 3, id === 'isla' ? 120 : 40, 5);
    const seat = s.actors()[0], v = game.view(s.state, seat), d = bots.determinize(v, seat, createRng(2));
    // (para pensar se tira el historial: el registro y los eventos no cuentan)
    const noHist = x => { const { log, events, noUndo, ...r } = x; return r; };
    assert.deepEqual(noHist(game.view(d, seat)), noHist(v));
    if (id === 'isla') {
      for (const r of ['madera', 'ladrillo', 'lana', 'trigo', 'piedra']) assert.equal(d.players.reduce((a, p) => a + p.res[r], 0) + d.bank[r], s.state.players.reduce((a, p) => a + p.res[r], 0) + s.state.bank[r], 'los recursos se conservan');
      d.players.forEach((p, i) => assert.equal(sum(p.res), sum(s.state.players[i].res), 'cada uno tiene tantas cartas como tiene de verdad'));
    }
  });

  test(`[${id}] los tres niveles juegan legal y terminan partidas`, async () => {
    const game = G(id), bots = await botsOf(id);
    for (const levels of [['facil', 'medio', 'ultra'], ['ultra', 'ultra']]) {
      const r = playMatch(game, bots, levels, { seed: 11, ultraIterations: 10, maxActions: 6000 });
      assert.ok(r.over, `${id} ${levels} no terminó en ${r.moves} jugadas`);
    }
  });
}

test('el conductor hace jugar a los bots por el mismo camino que una persona y no juega por ella', async () => {
  const game = G('isla'), s = new Session(game, { rng: createRng(4) });
  s.start(game.testOpts, players(3));
  const levels = ['medio', null, 'facil'], moved = [];
  const drv = createBotDriver({ game, getState: () => s.state, levelOf: seat => levels[seat], submit: (seat, a) => { const r = s.submit(seat, a); if (r.ok) moved.push(seat); return r.ok; }, delayMs: 1 });
  s.subscribe(() => drv.tick()); drv.tick();
  const deadline = Date.now() + 30000;
  while (!s.isOver() && Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 5));
    if (s.actors().length && s.actors().every(x => !levels[x])) { const L = game.legalActions(s.state, 1); s.submit(1, L.find(x => ['roll', 'end'].includes(x.type)) || L[0]); }
  }
  assert.ok(moved.includes(0) && moved.includes(2), 'los bots jugaron');
  assert.ok(!moved.includes(1), 'no juega por la persona');
  drv.stop();
});

test('el conductor descarta una jugada pensada si mientras tanto el estado cambió', async () => {
  const game = G('tictactoe'), s = new Session(game, { rng: createRng(2) });
  s.start({}, players(2));
  const first = s.actors()[0], submitted = [];
  const drv = createBotDriver({ game, getState: () => s.state, levelOf: seat => (seat === first ? 'medio' : null), submit: (seat, a) => { submitted.push(seat); return s.submit(seat, a).ok; }, delayMs: 30 });
  drv.tick();
  s.submit(first, game.legalActions(s.state, first)[0]); // la persona juega por el bot antes de que termine de pensar
  await new Promise(r => setTimeout(r, 120));
  assert.equal(submitted.filter(seat => seat === first).length, 0, 'no pisa la jugada que ya se hizo');
  drv.stop();
});

test('la búsqueda se sigue de a pedazos: al jugarse una jugada se queda con esa rama, con menos peso', async () => {
  const game = G('tictactoe'), bots = await botsOf('tictactoe'), rng = createRng(4), s0 = new Session(game, { rng });
  s0.start({}, players(2));
  const me = s0.actors()[0], other = 1 - me, view = game.view(s0.state, me);
  const s = createSearch({ game, bots, view, seat: me, rng });
  s.step({ iterations: 1500, timeMs: 1e9 });
  const first = s.result().stats[0], spent = s.spent;
  assert.ok(first.n > 100, 'la mejor jugada tiene muchas visitas');
  const s1 = new Session(game, { rng }); s1.start({}, players(2)); s1.submit(me, first.action);
  assert.ok(s.advance({ ...first.action, by: me }, game.view(s1.state, me)), 'la jugada estaba en el árbol');
  assert.ok(s.result().stats.length > 0, 'la raíz nueva ya tiene las respuestas del rival pensadas');
  assert.ok(s.spent <= spent * 0.5 + 1, 'el tiempo heredado pesa menos');
  assert.equal(s0.actors().includes(other), false);
  // una jugada que nunca se exploró empieza de cero sin romperse
  assert.equal(s.advance({ type: 'place', cell: 99 }, game.view(s1.state, me)), false);
  assert.equal(s.result().stats.length, 0); s.step({ iterations: 50, timeMs: 1e9 }); assert.ok(s.result().stats.length > 0);
});

test('los bots ultra piensan mientras juegan los demás y retoman lo pensado cuando les toca', async () => {
  const sent = [];
  globalThis.self = { postMessage: m => queueMicrotask(() => fake.onmessage?.({ data: m })) };
  const fake = { onmessage: null, postMessage: m => { sent.push(m.type); setTimeout(() => globalThis.self.onmessage({ data: m }), 0); }, terminate() { } };
  const wk = await import('../core/ai/worker.js');
  const { game, s } = await midGame('isla', 3, 60);
  const actors = s.actors(), human = actors[0], bot = [0, 1, 2].find(i => !actors.includes(i)), level = seat => (seat === bot ? 'ultra' : null);
  const drv = createBotDriver({ game, getState: () => s.state, levelOf: level, submit: (seat, a) => s.submit(seat, a).ok, delayMs: 1, maxMs: 1500, makeWorker: () => fake });
  drv.tick();
  const t0 = Date.now(); while (!(wk.trees.get(bot)?.s.iterations > 30) && Date.now() - t0 < 5000) await new Promise(r => setTimeout(r, 20));
  assert.ok(wk.trees.get(bot)?.s.iterations > 30, 'el bot que no tenía el turno ya estaba pensando'); assert.ok(drv.pondering);
  // la persona juega: el bot sigue por esa rama en vez de empezar de cero
  const L = game.legalActions(s.state, human).filter(a => !['offer', 'counter', 'cancelOffer', 'undo'].includes(a.type)), a = L.find(x => x.type !== 'end') || L[0];
  assert.ok(s.submit(human, a).ok); drv.observe({ ...a, by: human });
  await new Promise(r => setTimeout(r, 100));
  assert.equal(wk.trees.get(bot)?.seq, 1, 'el árbol avanzó una jugada'); assert.ok(sent.includes('advance'));
  drv.reset(); await new Promise(r => setTimeout(r, 30)); assert.equal(wk.trees.size, 0, 'partida nueva: se olvida todo'); assert.ok(!drv.pondering);
  drv.stop();
});
