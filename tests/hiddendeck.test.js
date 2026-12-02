// Mazo oculto de cartas de desarrollo (core/crypto/mental.js + hiddendeck.js) en una sala de La Isla con la clase Net de verdad
// y conexiones falsas: nadie ve la carta de otro (ni el anfitrión), las cartas jugadas se comprueban y al final se audita el mazo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../games/index.js';
import { createRng, pick } from '../core/rng.js';
import { Net } from '../core/net.js';
import { SecureRoom } from '../core/crypto/room.js';
import * as R from '../games/isla/rules.js';
import { players } from './helpers.js';

const isla = GAMES.find(g => g.id === 'isla'), clone = x => JSON.parse(JSON.stringify(x));
const NOT_TRADE = ['offer', 'counter', 'cancelOffer', 'undo'];
const settle = (ms = 80) => new Promise(r => setTimeout(r, ms));

/** Sala con `n` personas (el asiento 0 es el anfitrión) y `bots` bots. */
function mesh(n, { bots = 0, tamper = null } = {}) {
  const lobby = Array.from({ length: n + bots }, (_, i) => ({ name: 'J' + i, id: i === 0 ? 'host' : 'p' + i, online: true, ...(i >= n ? { bot: 'medio' } : {}) }));
  const dead = new Set(), nets = [], rooms = [], events = Array.from({ length: n }, () => []);
  const host = new Net({ prefix: 't-' }); Object.assign(host, { mode: 'host', seat: 0, started: true, lobby }); nets.push(host);
  let state = null;
  for (let i = 1; i < n; i++) {
    const c = new Net({ prefix: 't-' }); Object.assign(c, { mode: 'client', seat: i, started: true, lobby, hostSeat: 0 }); nets.push(c);
    const conn = { peer: 'p' + i, open: true, send: m => { if (dead.has(i)) return; const mm = tamper ? tamper(m, i) : m; setTimeout(() => !dead.has(i) && c.clientOnData(clone(mm)), 1); } };
    host.conns.set('p' + i, conn); c.host = { open: true, send: m => { if (dead.has(i)) return; setTimeout(() => !dead.has(i) && host.hostOnData(conn, clone(m)), 1); } };
  }
  nets.forEach((net, i) => rooms.push(new SecureRoom({ net, game: isla, getState: () => state, say: e => events[i].push(e), askMs: 500, setupMs: 6000, regroupMs: 1500, deck: isla.hiddenDeck })));
  const kill = i => { dead.add(i); lobby[i].online = false; };
  return { host, nets, rooms, events, lobby, kill, dead, setState: s => { state = s; }, getState: () => state };
}
/** El estado como lo ve el asiento `seat` con lo que sabe su compu (sus cartas de desarrollo abiertas y sus cartas tapadas a la vista). */
const seen = (st, seat, room) => (!st.mental ? st : { ...st, players: st.players.map((p, i) => (i !== seat ? p : { ...p, res: room.hd.handOf(st, seat).res, tok: (p.tok || []).filter(t => !room.hd.tok[t.id]), dev: p.dev.map(d => (d.k == null && room.hd.known[d.j] != null ? { ...d, k: room.hd.known[d.j] } : d)) })) });
/** Lo que hace la pantalla sola en el modo oculto: tapar la mano si me roban y mostrar lo que pide un monopolio. */
function autoMove(st, seat, room, lie = null) {
  if (st.phase === 'stealWait') { const p = st.players[seat], cards = R.RES.flatMap(r => Array(p.res[r]).fill(r)); if (lie?.seat === seat && !lie.done && cards.length) { cards[0] = cards[0] === 'piedra' ? 'madera' : 'piedra'; lie.done = true; } return { type: 'handCommit', ...room.hd.cover(st, seat, cards) }; }
  if (st.phase === 'monoWait') { const mine = isla.hiddenDeck.tokens(st).filter(t => t.owner === seat); if (mine.some(t => !room.hd.tok[t.id])) return null; return { type: 'monoReveal', reveal: mine.filter(t => room.hd.tok[t.id].r === st.wait.r).map(t => ({ id: t.id, ...room.hd.tok[t.id] })) }; }
  return null;
}

/** Juega con jugadas al azar, prefiriendo comprar y jugar cartas de desarrollo (para que el mazo se use mucho). */
async function play(m, n, { onTurn = () => { }, seed = 3, maxSteps = 3000, nTotal = n, lie = null } = {}) {
  const host = m.rooms[0], opts = isla.testOpts, ps = players(nTotal), r = createRng(seed);
  let state = await host.hostStart({ opts, players: ps }, (rng, extra = {}) => isla.newGame({ ...opts, ...extra }, ps, rng)); m.setState(state);
  const stats = { buys: 0, plays: 0, rejected: 0 };
  for (let i = 0; i < maxSteps && !isla.isOver(state); i++) {
    await onTurn(i, stats); state = m.getState(); // (onTurn puede cambiar el estado: por ejemplo, dejar el mazo oculto)
    if (process.env.DEBUG_HD && i % 50 === 0) console.log(i, state.phase, stats, [...isla.hiddenDeck.owners(state)].map(([j, s]) => j + '@' + s + (m.rooms[s]?.hd.known[j] ?? '?')).join(' '));
    const seat = isla.actors(state)[0], mine = seat < n && !m.dead.has(seat) ? m.rooms[seat] : host; // los bots (y los que se fueron) los maneja el anfitrión
    for (const rm of m.rooms) if (!m.dead.has(m.rooms.indexOf(rm))) rm.hd.syncTokens(state);
    let a;
    if (state.mental && (state.phase === 'stealWait' || state.phase === 'monoWait')) {
      a = autoMove(state, seat, mine, lie); if (!a) { await settle(30); continue; }
      if (a.type === 'handCommit') stats.covers = (stats.covers || 0) + 1; else stats.monos = (stats.monos || 0) + 1;
    } else {
      const S = seen(state, seat, mine), L = isla.legalActions(S, seat).filter(x => !NOT_TRADE.includes(x.type));
      a = L.find(x => x.type === 'playDev' && x.k !== 'vp' && r.int(2)) || L.find(x => x.type === 'buyDev') || L.find(x => x.type === 'robber' && r.int(3)) || pick(r, L);
      if (a.type === 'playDev' && state.mental) { const x = mine.hd.attach(seat, a, state); if (!x) { a = L.find(y => y.type === 'end') || pick(r, L.filter(y => y.type !== 'playDev')); } else a = x; }
      // si paga con cartas tapadas, las destapa
      const cost = state.mental && isla.hiddenDeck.costOf(state, seat, a);
      if (cost) { const rv = mine.hd.revealFor(state, seat, cost); if (rv == null) { await settle(30); continue; } if (rv.length) { a = { ...a, reveal: rv }; stats.reveals = (stats.reveals || 0) + rv.length; } }
    }
    a = { ...a, by: seat };
    const prev = state;
    state = await host.apply(prev, a, rng => isla.applyAction(prev, a, rng)); m.setState(state);
    if (m.fb && state.mental) { state = R.unmental(state, m.fb, createRng(1)); m.setState(state); } // (lo que hace la pantalla cuando se cae el mazo oculto)
    if (state === prev) stats.rejected++;
    else { if (a.type === 'buyDev') stats.buys++; if (a.type === 'playDev') stats.plays++; }
    host.hd.sync(state);
    await settle(5);
  }
  return { state, stats };
}

test('mazo oculto: 3 personas y un bot; cada carta la ve solo su dueño (el anfitrión no), las jugadas se comprueban y el mazo se audita', { timeout: 120000 }, async () => {
  let m, state, stats;
  for (let seed = 11; seed < 40; seed++) { // el azar sale de las cadenas (distinto cada vez): se juega hasta que se usen bastante cartas
    m = mesh(3, { bots: 1 }); ({ state, stats } = await play(m, 3, { nTotal: 4, seed }));
    if (stats.buys >= 5 && stats.plays >= 1 && stats.covers >= 2 && isla.hiddenDeck.tokens(state).some(t => t.owner > 0 && t.owner < 3 && t.mk !== 0)) break;
  }
  assert.ok(isla.isOver(state), 'la partida terminó');
  assert.ok(state.mental, 'la partida usó el mazo oculto');
  assert.ok(stats.buys >= 5, `se compraron ${stats.buys} cartas`);
  assert.ok(stats.plays >= 1, `se jugaron ${stats.plays} cartas`);
  await settle(300);
  // nadie sabe las cartas de otra persona; los bots: el anfitrión
  for (const [j, owner] of isla.hiddenDeck.owners(state)) {
    const d = state.players[owner].dev.find(x => x.j === j);
    if (d.shown) continue;
    for (let i = 0; i < 3; i++) {
      const knows = m.rooms[i].hd.known[j] != null;
      if (i === owner) assert.ok(knows, `el asiento ${owner} sabe su carta ${j}`);
      else if (owner === 3 && i === 0) assert.ok(knows, 'el anfitrión sabe las cartas del bot');
      else assert.equal(knows, false, `el asiento ${i} NO sabe la carta ${j} de ${owner}`);
    }
  }
  assert.equal(state.players.flatMap(p => p.dev).filter(d => !d.shown && d.k != null).length, 0, 'el estado público no tiene ninguna carta en mano');
  // robos con cartas tapadas: el anfitrión no sabe qué cartas tapadas tienen las otras personas (salvo las que tapó él o tiene un bot)
  if (process.env.DEBUG_HD) console.log(stats, isla.hiddenDeck.tokens(state).map(t => t.id + '@' + t.owner + '/mk' + t.mk + (m.rooms[0].hd.tok[t.id] ? '=host-sabe' : '')).join(' '));
  assert.ok(stats.covers >= 1, `hubo ${stats.covers} robos con la mano tapada`);
  for (const t of isla.hiddenDeck.tokens(state)) {
    if (t.owner === 0 || t.owner === 3 || t.mk === 0) continue;
    assert.equal(m.rooms[0].hd.tok[t.id], undefined, `el anfitrión no sabe la carta tapada ${t.id} de ${t.owner}`);
    assert.ok(m.rooms[t.owner].hd.tok[t.id], `su dueño (${t.owner}) sabe la carta tapada ${t.id}`);
  }
  m.rooms[0].finish(); await settle(2500);
  for (const i of [0, 1, 2]) {
    const a = m.events[i].filter(e => e.k === 'deckaudit').at(-1);
    assert.ok(a?.ok, `auditoría del mazo del asiento ${i}: ${JSON.stringify(a)}`);
  }
  assert.ok(!m.events.flat().some(e => e.k === 'bad'), 'ningún aviso de trampa: ' + JSON.stringify(m.events.flat().filter(e => e.k === 'bad')));
});

test('mazo oculto: una carta jugada con llaves falsas o que no es la suya se rechaza', { timeout: 60000 }, async () => {
  const m = mesh(3);
  let found = null;
  for (let seed = 1; seed < 40 && !found; seed++) {
    const mm = seed === 1 ? m : mesh(3);
    await play(mm, 3, { seed, maxSteps: 1500, onTurn: () => { if (!found) { const st = mm.getState(); for (const [j, owner] of isla.hiddenDeck.owners(st)) if (owner > 0 && mm.rooms[owner].hd.known[j]) { found = { j, k: mm.rooms[owner].hd.known[j], owner, mm }; break; } } } });
  }
  assert.ok(found, 'alguna persona que no es el anfitrión recibió una carta');
  const hd0 = found.mm.rooms[0].hd, hd1 = found.mm.rooms[found.owner].hd, keys = found.mm.rooms[0].order.map(s => hd1.keys[found.j][s]);
  const other = R.devTypes('base').find(k => k !== found.k && k !== 'vp');
  assert.equal(hd0.verify({ type: 'playDev', k: found.k, j: found.j, keys }), null, 'con las llaves verdaderas se comprueba');
  assert.match(hd0.verify({ type: 'playDev', k: other, j: found.j, keys }), /no abren/, 'decir que es otra carta');
  const bad = keys.slice(); bad[2] = bad[1];
  assert.ok(hd0.verify({ type: 'playDev', k: found.k, j: found.j, keys: bad }), 'una llave falsa');
});

test('mazo oculto: si alguien se va, los demás recuperan su secreto; sus cartas las toma el anfitrión y la partida sigue', { timeout: 120000 }, async () => {
  let m, killed = null, hadCards = [], state;
  for (let seed = 21; seed < 60 && killed == null; seed++) {
    m = mesh(3);
    ({ state } = await play(m, 3, {
      seed, onTurn: async () => {
        if (killed != null) return;
        const st = m.getState();
        for (const who of [1, 2]) { hadCards = [...isla.hiddenDeck.owners(st)].filter(([j, s]) => s === who && m.rooms[who].hd.known[j]).map(([j]) => j); if (hadCards.length) { killed = who; m.kill(who); break; } }
      },
    }));
  }
  assert.ok(killed != null, 'alguien (no el anfitrión) se fue con cartas en la mano');
  assert.ok(isla.isOver(state), 'la partida terminó');
  assert.ok(m.events[0].some(e => e.k === 'recovered' && e.seat === killed), 'el anfitrión recuperó el secreto del que se fue');
  await settle(500);
  for (const j of hadCards) if (isla.hiddenDeck.owners(state).get(j) === killed) assert.ok(m.rooms[0].hd.known[j] != null, `el anfitrión abrió la carta ${j} del que se fue`);
  assert.ok(!m.events.flat().some(e => e.k === 'bad'), JSON.stringify(m.events.flat().filter(e => e.k === 'bad')));
});

test('mazo oculto con 2 personas: si una se va no hay respaldo y la partida sigue con el mazo de siempre', { timeout: 60000 }, async () => {
  let m, left = false, state;
  for (let seed = 8; seed < 40 && !left; seed++) { // el azar sale de las cadenas: se juega hasta que se compren cartas antes de que se vaya
    m = mesh(2, { bots: 1 });
    m.rooms[0].onDeckFallback = known => { m.fb = known; };
    ({ state } = await play(m, 2, { nTotal: 3, seed, onTurn: async (i, stats) => { if (!left && stats.buys >= 2) { left = true; m.kill(1); } } }));
  }
  assert.ok(left);
  assert.ok(m.events[0].some(e => e.k === 'degraded'), 'avisa que se perdió el respaldo');
  assert.ok(!state.mental, 'sigue con el mazo de siempre');
  assert.ok(state.players.flatMap(p => p.dev).every(d => d.k != null), 'todas las cartas tienen nombre');
  assert.ok(isla.isOver(state));
});

test('cartas tapadas: si alguien tapa una mano que no es la suya (para que le roben otra cosa), la auditoría lo descubre', { timeout: 200000 }, async () => {
  let m, lie;
  for (let seed = 50; seed < 90; seed++) {
    m = mesh(3); lie = { seat: 2 };
    await play(m, 3, { seed, lie });
    if (lie.done) break;
  }
  assert.ok(lie.done, 'el asiento 2 tapó una mano falsa');
  m.rooms[0].finish(); await settle(2500);
  const a = m.events[0].filter(e => e.k === 'deckaudit').at(-1);
  assert.equal(a?.ok, false); assert.match(a.why, /tapó una mano que no era la suya/);
});
