// Azar compartido, respaldo de Shamir y auditoría sobre la red de la sala (core/crypto/room.js), con la clase Net de verdad
// y conexiones falsas que entregan los mensajes de forma asíncrona.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../games/index.js';
import { createRng, pick } from '../core/rng.js';
import { Net } from '../core/net.js';
import { SecureRoom } from '../core/crypto/room.js';
import { players } from './helpers.js';

const isla = GAMES.find(g => g.id === 'isla'), clone = x => JSON.parse(JSON.stringify(x));
const NOT_TRADE = ['offer', 'counter', 'cancelOffer', 'undo'];

/** Una sala con `n` personas: el asiento 0 es el anfitrión. `dead[i]` corta la conexión del asiento i en ambos sentidos. */
function mesh(n, { bots = 0, tamper = null } = {}) {
  const lobby = Array.from({ length: n + bots }, (_, i) => ({ name: 'J' + i, id: i === 0 ? 'host' : 'p' + i, online: true, ...(i >= n ? { bot: 'medio' } : {}) }));
  const dead = new Set(), nets = [], rooms = [], events = n ? Array.from({ length: n }, () => []) : [];
  const host = new Net({ prefix: 't-' }); Object.assign(host, { mode: 'host', seat: 0, started: true, lobby }); nets.push(host);
  let state = null;
  for (let i = 1; i < n; i++) {
    const c = new Net({ prefix: 't-' }); Object.assign(c, { mode: 'client', seat: i, started: true, lobby }); nets.push(c);
    const conn = { peer: 'p' + i, open: true, send: m => { if (dead.has(i)) return; const mm = tamper ? tamper(m, i) : m; setTimeout(() => !dead.has(i) && c.clientOnData(clone(mm)), 1); } };
    host.conns.set('p' + i, conn); c.host = { open: true, send: m => { if (dead.has(i)) return; setTimeout(() => !dead.has(i) && host.hostOnData(conn, clone(m)), 1); } };
  }
  nets.forEach((net, i) => rooms.push(new SecureRoom({ net, game: isla, getState: () => state, say: e => events[i].push(e), askMs: 400, setupMs: 4000, regroupMs: 1500 })));
  const kill = i => { dead.add(i); lobby[i].online = false; };
  return { host, nets, rooms, events, lobby, kill, setState: s => { state = s; }, getState: () => state };
}

/** Juega la partida entera desde el anfitrión con jugadas al azar. `onTurn(i)` deja intervenir a mitad de camino. */
async function play(m, n, { onTurn = () => { }, seed = 3, maxSteps = 4000 } = {}) {
  const host = m.rooms[0], opts = isla.testOpts, ps = players(n), r = createRng(seed);
  let state = await host.hostStart({ opts, players: ps }, rng => isla.newGame(opts, ps, rng)); m.setState(state);
  for (let i = 0; i < maxSteps && !isla.isOver(state); i++) {
    await onTurn(i);
    const seat = isla.actors(state)[0], L = isla.legalActions(state, seat).filter(a => !NOT_TRADE.includes(a.type));
    const a = { ...pick(r, L), by: seat }, prev = state;
    state = await host.apply(prev, a, rng => isla.applyAction(prev, a, rng)); m.setState(state);
  }
  return state;
}
const lastAudit = ev => ev.filter(e => e.k === 'audit').at(-1);
const settle = () => new Promise(r => setTimeout(r, 60));

test('azar compartido en la sala: 3 personas juegan La Isla entera y cada una audita lo mismo', async () => {
  const m = mesh(3), state = await play(m, 3);
  assert.ok(isla.isOver(state), 'la partida terminó');
  m.rooms[0].finish(); await settle();
  for (const i of [0, 1, 2]) { const a = lastAudit(m.events[i]); assert.ok(a?.ok, `auditoría del asiento ${i}: ${JSON.stringify(a)}`); assert.ok(a.rounds > 10); assert.ok(!a.partial); }
  assert.equal(m.rooms[1].fp, m.rooms[0].fp, 'todos ven la misma huella de claves'); assert.equal(m.rooms[2].fp.length, 16);
  assert.ok(m.events[1].some(e => e.k === 'ready' && e.recovery), 'con 3 personas hay respaldo de Shamir');
  assert.ok(!m.events.flat().some(e => e.k === 'bad'), 'ningún aviso de trampa');
});

test('si una persona se va a mitad de partida, las demás recuperan su cadena con Shamir y la mesa sigue con azar verificable', async () => {
  const m = mesh(3);
  const state = await play(m, 3, { onTurn: i => { if (i === 40) m.kill(2); } });
  assert.ok(isla.isOver(state));
  m.rooms[0].finish(); await settle();
  assert.ok(m.events[0].some(e => e.k === 'recovered' && e.seat === 2), 'el anfitrión recuperó la cadena de la que se fue');
  assert.ok(m.events[1].some(e => e.k === 'recovered' && e.seat === 2), 'y el otro jugador verificó que la recuperación encaja con el ancla');
  for (const i of [0, 1]) { const a = lastAudit(m.events[i]); assert.ok(a?.ok && !a.partial, `auditoría del asiento ${i}: ${JSON.stringify(a)}`); }
  assert.ok(!m.events.flat().some(e => e.k === 'degraded'));
});

test('con 2 personas no hay respaldo: si una se va, la otra sigue y la partida queda verificada solo hasta ahí', async () => {
  const m = mesh(2);
  const state = await play(m, 2, { onTurn: i => { if (i === 30) m.kill(1); } });
  assert.ok(isla.isOver(state));
  m.rooms[0].finish(); await settle();
  assert.ok(m.events[0].some(e => e.k === 'degraded'), 'se avisó que el azar compartido terminó');
  const a = lastAudit(m.events[0]); assert.ok(a.ok && a.partial, JSON.stringify(a));
});

test('un anfitrión que cambia una tirada en el camino es descubierto por el que la recibe', async () => {
  let flipped = false;
  const m = mesh(3, { tamper: (msg, i) => { if (i === 1 && msg.t === 'sr-move' && msg.d && msg.a && !flipped) { flipped = true; const t = clone(msg); t.d.vs[0] = (t.d.vs[0] + 1) % t.d.ns[0]; return t; } return msg; } });
  await play(m, 3, { maxSteps: 120 });
  await settle();
  assert.ok(flipped);
  assert.ok(m.events[1].some(e => e.k === 'bad' && /tirada/.test(e.why)), 'el cliente 1 avisó de la tirada falsa: ' + JSON.stringify(m.events[1].filter(e => e.k === 'bad')));
  assert.ok(!m.events[2].some(e => e.k === 'bad'), 'el otro, que recibió lo verdadero, no se queja');
});

test('un anfitrión que arma el registro con otro dado falla la auditoría final', async () => {
  const m = mesh(3), state = await play(m, 3);
  // el anfitrión cambia, en el registro que les muestra a todos, un dado de una jugada que usó azar
  const mv = m.rooms[1].log.moves.find(x => x.r.length); mv.r[0] = (mv.r[0] + 1) % 6;
  m.rooms[0].finish(); await settle();
  const a = lastAudit(m.events[1]); assert.equal(a.ok, false, JSON.stringify(a)); assert.match(a.why, /no usó los números|tirada/);
  assert.ok(isla.isOver(state));
});

test('el anfitrión no puede pedir por adelantado las tiradas que vienen (para saber qué dados salen)', async () => {
  const m = mesh(3), host = m.rooms[0], opts = isla.testOpts, ps = players(3);
  await host.hostStart({ opts, players: ps }, rng => isla.newGame(opts, ps, rng));
  await settle();
  const before = m.rooms[1].shared.cursor; assert.equal(before, 2, 'la tirada 1 (el armado) ya se gastó');
  host.net.sendToSeats({ t: 'sr-ask', k: before + 5 }, [1, 2]); await settle(); await settle();
  assert.equal([...host.revs.keys()].filter(k => k.endsWith(':' + (before + 5))).length, 0, 'ni respondieron a una tirada futura');
});
