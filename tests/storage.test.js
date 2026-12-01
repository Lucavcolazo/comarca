// Fase 2 · estadísticas por nombre
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../games/index.js';
import { Session } from '../core/session.js';
import { createRng, pick } from '../core/rng.js';
import { players } from './helpers.js';
import { normName, buildRecord, openStats, memoryBackend, profile, vsAI, ranking, history, saveFinished, validRecord, MIN_RANKING } from '../core/storage.js';

const ttt = GAMES.find(g => g.id === 'tictactoe');
function play(seed, names = ['Ana', 'Beto']) {
  const r = createRng(seed), s = new Session(ttt, { rng: createRng(seed) });
  s.start({}, names.map((name, i) => ({ name, color: ['#f00', '#00f'][i] })));
  while (!s.isOver()) { const seat = s.actors()[0]; s.submit(seat, pick(r, ttt.legalActions(s.state, seat))); }
  return s;
}

test('el nombre se normaliza: sin espacios, mayúsculas ni tildes', () => {
  assert.equal(normName('  Pató  Ñu '), 'patonu'); assert.equal(normName('PATO'), normName('pato')); assert.equal(normName(null), '');
});

test('un registro tiene los campos del plan y el mismo id en todas las compus', () => {
  const s = play(3), a = buildRecord(ttt, s.state, { log: s.log, durationS: 41.6, date: 1 }), b = buildRecord(ttt, s.state, { log: s.log, durationS: 44, date: 999 });
  assert.equal(a.juego, 'tictactoe'); assert.equal(a.duracion_s, 42); assert.match(a.id, /^[0-9a-f]{64}$/);
  assert.equal(a.id, b.id, 'el id sale del registro, no de la hora ni de la duración medida en cada compu');
  assert.deepEqual(Object.keys(a.jugadores[0]).sort(), ['desglose', 'gano', 'nombre', 'puntos']);
  assert.ok(validRecord(a));
  assert.notEqual(buildRecord(ttt, play(4).state, { log: play(4).log }).id, a.id);
});

test('sin registro el id sale del estado final y no cambia con los relojes locales', () => {
  const s = play(5), st1 = { ...s.state, endedAt: 10 }, st2 = { ...s.state, endedAt: 99, startedAt: 3 };
  assert.equal(buildRecord(ttt, st1).id, buildRecord(ttt, st2).id);
});

test('no cuenta dos veces la misma partida', async () => {
  const db = openStats(memoryBackend()), s = play(1);
  assert.equal((await saveFinished(db, ttt, s.state, { log: s.log })).added, true);
  assert.equal((await saveFinished(db, ttt, s.state, { log: s.log })).added, false);
  assert.equal((await db.all()).length, 1);
  assert.equal(await saveFinished(db, ttt, new Session(ttt, { rng: createRng(1) }).start({}, players(2)) && ttt.newGame({}, players(2), createRng(1))), null, 'una partida sin terminar no se guarda');
});

const rec = (id, juego, fecha, js) => ({ id: String(id).padStart(64, '0'), juego, fecha, duracion_s: 60, opciones: {}, jugadores: js });
const J = (nombre, puntos, gano, extra = {}) => ({ nombre, puntos, gano, desglose: { Pueblos: puntos }, ...extra });

test('perfil: victorias, promedio, mejor, rachas y desglose; "Pato", "pato " y "PATÓ" son la misma persona', () => {
  const list = [
    rec(1, 'g', 1, [J('Pato', 10, true), J('Ana', 5, false)]), rec(2, 'g', 2, [J('pato ', 12, true), J('Ana', 5, false)]),
    rec(3, 'g', 3, [J('PATÓ', 4, false), J('Ana', 8, true)]), rec(4, 'otro', 4, [J('Pato', 99, true)]),
  ];
  const p = profile(list, 'pato', 'g');
  assert.equal(p.partidas, 3); assert.equal(p.victorias, 2); assert.ok(Math.abs(p.porcentaje - 2 / 3) < 1e-9);
  assert.equal(p.promedio, 26 / 3); assert.equal(p.mejor, 12); assert.equal(p.mejorRacha, 2); assert.equal(p.rachaActual, 0);
  assert.ok(Math.abs(p.desglose.Pueblos - 26 / 3) < 1e-9);
  assert.equal(profile(list, 'nadie', 'g').partidas, 0);
});

test('récord contra cada nivel de IA, y un bot no cuenta como persona', () => {
  const list = [
    rec(1, 'g', 1, [J('Pato', 9, true), J('Bot', 3, false, { bot: { nivel: 'facil' } })]),
    rec(2, 'g', 2, [J('Pato', 4, false), J('Bot', 7, true, { bot: { nivel: 'ultra' } })]),
    rec(3, 'g', 3, [J('Pato', 8, true), J('Bot', 7, false, { bot: { nivel: 'ultra' } }), J('Bot2', 1, false, { bot: { nivel: 'medio' } })]),
    rec(4, 'g', 4, [J('Pato', 5, false), J('Ana', 9, true)]),
  ];
  const v = vsAI(list, 'pato', 'g');
  assert.deepEqual(v.facil, { partidas: 1, victorias: 1 }); assert.deepEqual(v.ultra, { partidas: 2, victorias: 1 }); assert.deepEqual(v.medio, { partidas: 1, victorias: 1 });
  assert.equal(profile(list, 'bot', 'g').partidas, 0, 'el bot no tiene perfil de persona');
  assert.equal(ranking(list, 'g', 1).some(x => x.nombre.startsWith('Bot')), false);
});

test('ranking: solo con 5 partidas o más, ordenado por % de victorias', () => {
  const list = []; let id = 1;
  const add = (n, w) => list.push(rec(id++, 'g', id, [J(n, w ? 9 : 1, w), J('Otro' + id, 2, !w)]));
  for (let i = 0; i < 5; i++) add('Ana', i < 4); // 80 %
  for (let i = 0; i < 5; i++) add('Beto', i < 2); // 40 %
  for (let i = 0; i < 4; i++) add('Cami', true); // 100 % pero solo 4
  const r = ranking(list, 'g');
  assert.deepEqual(r.map(x => x.nombre), ['Ana', 'Beto']); assert.equal(MIN_RANKING, 5);
  assert.deepEqual(ranking(list, 'g', 4).map(x => x.nombre)[0], 'Cami');
});

test('historial: lo más nuevo primero, con rivales', () => {
  const list = [rec(1, 'g', 1, [J('Pato', 9, true), J('Ana', 3, false)]), rec(2, 'g', 5, [J('Pato', 2, false), J('Bot', 6, true, { bot: { nivel: 'medio' } })])];
  const h = history(list, 'pato', 'g');
  assert.deepEqual(h.map(x => x.fecha), [5, 1]); assert.deepEqual(h[0].rivales, [{ nombre: 'Bot', puntos: 6, bot: 'medio' }]);
});

test('exportar e importar: mezcla sin duplicar y rechaza basura', async () => {
  const a = openStats(memoryBackend()), b = openStats(memoryBackend());
  for (let i = 1; i <= 3; i++) { const s = play(i); await saveFinished(a, ttt, s.state, { log: s.log }); }
  await saveFinished(b, ttt, play(2).state, { log: play(2).log });
  const file = await a.exportJSON();
  assert.deepEqual(await b.importJSON(file), { nuevas: 2, repetidas: 1, invalidas: 0 });
  assert.deepEqual(await b.importJSON(file), { nuevas: 0, repetidas: 3, invalidas: 0 }, 'importar dos veces no suma nada');
  assert.equal((await b.all()).length, 3);
  await assert.rejects(b.importJSON('esto no es json'));
  await assert.rejects(b.importJSON('{"formato":"otra-cosa"}'));
  const bad = JSON.parse(file); bad.partidas.push({ id: 'x', juego: 'g' }, { ...bad.partidas[0], id: 'f'.repeat(64), jugadores: [{ nombre: 5 }] });
  assert.deepEqual(await openStats(memoryBackend()).importJSON(JSON.stringify(bad)), { nuevas: 3, repetidas: 0, invalidas: 2 });
});

test('un juego de verdad (Comarca) también arma su registro con desglose', async () => {
  const g = GAMES.find(x => x.id === 'comarca'), r = createRng(8), s = new Session(g, { rng: createRng(8) });
  s.start(g.testOpts, players(3));
  for (let i = 0; i < 5000 && !s.isOver(); i++) { const seat = s.actors()[0]; const L = g.legalActions(s.state, seat); s.submit(seat, pick(r, L)); }
  assert.ok(s.isOver());
  const rc = buildRecord(g, s.state, { log: s.log, bots: { 1: 'medio' } });
  assert.equal(rc.jugadores.length, 3); assert.ok(rc.jugadores.some(j => j.gano)); assert.equal(rc.jugadores.find(j => j.bot).bot.nivel, 'medio');
  assert.ok(rc.jugadores.every(j => typeof j.desglose === 'object'));
});
