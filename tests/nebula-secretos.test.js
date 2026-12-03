// Nébula online con los dos mazos ocultos (descubrimientos y reputación) en una sala con la clase Net de verdad y conexiones falsas:
// nadie ve lo de otro (ni el anfitrión), lo que se usa o se muestra se comprueba con las llaves y al final se auditan los dos mazos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import nebula from '../games/nebula/index.js';
import * as R from '../games/nebula/rules.js';
import * as D from '../games/nebula/data.js';
import { createRng } from '../core/rng.js';
import { Net } from '../core/net.js';
import { SecureRoom } from '../core/crypto/room.js';
import { players } from './helpers.js';

const clone = x => JSON.parse(JSON.stringify(x));
const settle = (ms = 20) => new Promise(r => setTimeout(r, ms));

/** Sala con `n` personas (el asiento 0 es el anfitrión) y `bots` bots, con los mazos ocultos de Nébula. */
function mesh(n, bots = 0) {
  const lobby = Array.from({ length: n + bots }, (_, i) => ({ name: 'J' + i, id: i === 0 ? 'host' : 'p' + i, online: true, ...(i >= n ? { bot: 'medio' } : {}) }));
  const nets = [], rooms = [], events = Array.from({ length: n }, () => []);
  const host = new Net({ prefix: 't-' }); Object.assign(host, { mode: 'host', seat: 0, started: true, lobby }); nets.push(host);
  let state = null;
  for (let i = 1; i < n; i++) {
    const c = new Net({ prefix: 't-' }); Object.assign(c, { mode: 'client', seat: i, started: true, lobby, hostSeat: 0 }); nets.push(c);
    const conn = { peer: 'p' + i, open: true, send: m => setTimeout(() => c.clientOnData(clone(m)), 1) };
    host.conns.set('p' + i, conn); c.host = { open: true, send: m => setTimeout(() => host.hostOnData(conn, clone(m)), 1) };
  }
  nets.forEach((net, i) => rooms.push(new SecureRoom({ net, game: nebula, getState: () => state, say: e => events[i].push(e), askMs: 3000, setupMs: 20000, regroupMs: 3000, decks: nebula.hiddenDecks })));
  return { rooms, events, setState: s => { state = s; }, getState: () => state };
}

test('Nébula online: descubrimientos y reputación ocultos; cada uno ve solo lo suyo, se comprueba lo que se muestra y se auditan los dos mazos', { timeout: 240000 }, async () => {
  const bots = await import('../games/nebula/bots.js');
  const N = 3, m = mesh(N, 1), host = m.rooms[0], ps = players(4), opts = { short: true, rounds: 4, species: ['misticos', 'aureo', 'humanos', 'onix'], exp: ['especies'] };
  let state = await host.hostStart({ opts, players: ps }, (rng, extra = {}) => nebula.newGame({ ...opts, ...extra }, ps, rng)); m.setState(state);
  assert.ok(state.mental, 'se armaron los dos mazos ocultos');
  for (const r of m.rooms) assert.ok(r.mental, 'todas las compus tienen los dos mazos');
  const roomOf = seat => (seat < N ? m.rooms[seat] : host); // los bots los maneja el anfitrión
  const disc = r => r.deckOf('disc'), rep = r => r.deckOf('rep');
  const rng = createRng(5), stats = { used: 0, kept: 0, keeps: 0, shows: 0 };
  const apply = async a => { const prev = state; state = await host.apply(prev, a, r => R.applyAction(prev, a, r)); m.setState(state); for (const hd of host.hds) hd.sync(state); return state !== prev; };
  for (const hd of host.hds) hd.sync(state);
  let waits = 0, snap = null;
  for (let i = 0; i < 6000 && state.phase !== 'over'; i++) {
    await settle(2);
    if (!snap && state.phase === 'reveal') snap = { owners: { disc: [...R.mentalOwners(state, 'disc')], rep: [...R.mentalOwners(state, 'rep')] }, known: m.rooms.map(r => ({ disc: { ...disc(r).known }, rep: { ...rep(r).known } })) };
    // lo que hace sola cada compu: elegir la ficha de reputación y, al final, mostrar las suyas
    let did = false;
    for (let seat = 0; seat < 4 && !did; seat++) {
      const P = state.players[seat], hd = rep(roomOf(seat));
      if (P.repDraw?.length) {
        if (!P.repDraw.every(j => hd.known[j] != null)) continue;
        const best = P.repDraw.reduce((x, y) => (hd.known[y] > hd.known[x] ? y : x)), full = P.rep.length >= D.REP_SLOTS;
        const low = full ? P.rep.reduce((x, y) => (hd.known[y.j] < hd.known[x.j] ? y : x)) : null;
        did = await apply({ type: 'repKeep', keep: best, drop: full ? (hd.known[low.j] < hd.known[best] ? low.j : best) : undefined, by: seat }); stats.keeps++;
      } else if (state.phase === 'reveal') {
        const x = P.rep.find(y => y.v == null && hd.known[y.j] != null); if (!x) continue;
        const a = hd.attach(seat, { type: 'repShow', j: x.j, k: hd.known[x.j] }, state); if (!a) continue;
        did = await apply({ ...a, by: seat }); stats.shows++;
      }
    }
    if (did || state.phase === 'reveal') { if (!did && ++waits > 3000) break; continue; }
    const seat = R.actors(state)[0], mine = roomOf(seat);
    // la vista del que juega, con lo que abrió su compu
    const v = R.view(state, seat); v.players[seat].rep = v.players[seat].rep.map(x => (typeof x === 'object' ? x.v ?? rep(mine).known[x.j] ?? x : x));
    let a = bots.policy(bots.determinize(v, seat, rng), seat, 'medio', rng);
    if (a.type === 'discovery') {
      const c = state.map[D.key(state.pending.q, state.pending.r)], k = disc(mine).known[c.disc.j];
      if (k == null) { if (++waits > 3000) break; continue; } // todavía no le llegaron las llaves
      if (a.use) { a = disc(mine).attach(seat, { ...a, j: c.disc.j, k }, state); assert.ok(a, 'se pueden juntar las llaves para mostrarlo'); stats.used++; } else stats.kept++;
    }
    const ok = await apply({ ...a, by: seat });
    assert.ok(ok, `jugada rechazada: ${JSON.stringify(a).slice(0, 120)} en ${state.phase}`);
  }
  assert.equal(state.phase, 'over', 'la partida terminó');
  assert.ok(stats.keeps > 0 && stats.shows > 0, JSON.stringify(stats));

  // nadie vio lo de otro: lo que abrió cada compu antes de que se mostrara nada (foto al llegar a la fase final)
  assert.ok(snap, 'se llegó a la fase final con reputación para mostrar');
  for (let s = 0; s < N; s++) {
    const mineOrBot = seat => seat === s || (s === 0 && seat >= N); // el anfitrión maneja al bot
    for (const [deck, owners] of Object.entries(snap.owners)) for (const [j, o] of owners) if (!mineOrBot(o)) assert.equal(snap.known[s][deck][j], undefined, `la compu ${s} abrió la ficha ${deck}:${j} de ${o}`);
  }
  // y lo suyo sí lo abrió cada uno (si no, el chequeo de arriba no probaría nada)
  let ownOpened = 0;
  for (const [j, o] of snap.owners.rep) if (o < N) { assert.notEqual(snap.known[o].rep[j], undefined, `la compu ${o} no abrió su ficha ${j}`); ownOpened++; }
  assert.ok(ownOpened >= 1, `fichas propias abiertas: ${ownOpened}`);
  // y lo que se guardó boca abajo nunca se mostró: sigue sin saberlo nadie más al final
  for (let s = 0; s < N; s++) for (const [j, o] of R.mentalOwners({ ...state, mental: true }, 'disc')) if (o !== s && !(s === 0 && o >= N)) assert.equal(disc(m.rooms[s]).known[j], undefined, `la compu ${s} sabe el descubrimiento guardado ${j} de ${o}`);

  // auditoría al final: azar compartido y los dos mazos
  host.finish();
  for (let k = 0; k < 400 && !m.events.every(ev => ev.filter(e => e.k === 'deckaudit').length >= 2); k++) await settle(20);
  for (let i = 0; i < N; i++) {
    const audits = m.events[i].filter(e => e.k === 'deckaudit');
    assert.equal(audits.length, 2, `la compu ${i} auditó los dos mazos`);
    for (const a of audits) assert.ok(a.ok, `mazo ${a.deck}: ${a.why}`);
    assert.ok(!m.events[i].some(e => e.k === 'bad'), JSON.stringify(m.events[i].filter(e => e.k === 'bad')));
  }
});

test('las claves de los dos mazos son distintas: la llave de una posición de un mazo no abre la misma posición del otro', async () => {
  const { lockOpener } = await import('../core/crypto/mental.js');
  const m = mesh(2), r = m.rooms[0];
  r.chain = { x: { 2048: new Uint8Array(32).fill(7) } }; r.len = 2048;
  assert.notEqual(lockOpener(r.deckOf('disc').kseed(0), 3), lockOpener(r.deckOf('rep').kseed(0), 3));
});
