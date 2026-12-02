// Si se va el anfitrión, otro toma la sala y la partida sigue, con los bots jugando. Se prueba la clase Net de verdad
// (core/net.js: detectar que se fue, elegir sucesor, registrar la misma sala, volver a conectarse por nombre) sobre un
// PeerJS falso en memoria, con el conductor de bots de verdad (core/ai/driver.js) manejando los asientos de bots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../games/index.js';
import { createRng } from '../core/rng.js';
import { Net } from '../core/net.js';
import { createBotDriver } from '../core/ai/driver.js';
import { createSeatBots } from '../core/ai/ui.js';
import { stateHash } from '../core/hash.js';

globalThis.location ??= { hostname: 'test', protocol: 'https:' };
const isla = GAMES.find(g => g.id === 'isla'), clone = x => JSON.parse(JSON.stringify(x));
const later = (fn, ms = 1) => setTimeout(fn, ms);

/** PeerJS falso: un "servidor de encuentro" en memoria con ids únicos y conexiones de a pares. */
function fakePeerJS() {
  const hub = new Map(); let n = 0;
  class Conn {
    constructor(peer) { this.peer = peer; this.open = false; this.h = {}; }
    on(ev, fn) { (this.h[ev] ||= []).push(fn); return this; }
    emit(ev, ...a) { for (const f of this.h[ev] || []) f(...a); }
    send(m) { if (!this.open) return; const o = this.other, c = clone(m); later(() => o.open && o.emit('data', c)); }
    close() { if (!this.open) return; this.open = false; this.emit('close'); this.other.close(); }
  }
  class Peer {
    constructor(id, opts) {
      if (typeof id !== 'string') id = 'anon-' + ++n;
      Object.assign(this, { id, h: {}, conns: [], destroyed: false, disconnected: false });
      later(() => {
        if (hub.has(id)) return this.emit('error', { type: 'unavailable-id' });
        hub.set(id, this); this.emit('open', id);
      });
    }
    on(ev, fn) { (this.h[ev] ||= []).push(fn); return this; }
    emit(ev, ...a) { for (const f of this.h[ev] || []) f(...a); }
    connect(target) {
      const mine = new Conn(target), theirs = new Conn(this.id); mine.other = theirs; theirs.other = mine;
      later(() => {
        const t = hub.get(target);
        if (!t || t.destroyed || this.destroyed) return this.emit('error', { type: 'peer-unavailable' });
        t.conns.push(theirs); this.conns.push(mine);
        mine.open = theirs.open = true; t.emit('connection', theirs); later(() => { mine.emit('open'); });
      }, 3);
      return mine;
    }
    reconnect() { }
    destroy() { if (this.destroyed) return; this.destroyed = true; if (hub.get(this.id) === this) hub.delete(this.id); for (const c of this.conns) c.close(); }
  }
  return { Peer, hub };
}

/** Lo mínimo de una pantalla de juego: guarda el estado, el anfitrión aplica jugadas y reparte, los bots juegan en el anfitrión. */
function makeApp(net, seed) {
  const rng = createRng(seed), app = { net, state: null, moves: 0, movesAsHost: 0, bySeat: {} };
  const seatBots = createSeatBots({ net, getLocal: () => null, graceMs: 300 });
  const apply = (seat, a) => {
    if (net.mode !== 'host' || !app.state) return false;
    if (!isla.canAct(app.state, seat, { ...a, by: seat })) return false;
    const next = isla.applyAction(app.state, { ...a, by: seat }, rng);
    if (!next || next === app.state) return false;
    app.state = next; app.moves++; app.movesAsHost++; app.bySeat[seat] = (app.bySeat[seat] || 0) + 1;
    net.pushState(next); later(() => { drv.tick(); app.playMine(); });
    return true;
  };
  const drv = createBotDriver({ game: isla, getState: () => app.state, levelOf: seat => seatBots.seatLevel(seat), submit: apply, active: () => net.mode === 'host', delayMs: 0, makeWorker: () => { throw new Error('sin worker'); }, ponder: false });
  net.getState = () => app.state;
  net.onState = ({ state }) => { app.state = state; later(() => app.playMine()); };
  net.onAction = (seat, a) => apply(seat, a);
  // la persona de este asiento juega al azar cuando le toca (sin tratos)
  app.playMine = () => {
    const st = app.state; if (!st || isla.isOver(st) || net.seat < 0 || app.dead) return;
    if (!isla.actors(st).includes(net.seat)) return;
    const L = isla.legalActions(st, net.seat).filter(a => !['offer', 'counter', 'cancelOffer', 'undo'].includes(a.type));
    if (!L.length) return;
    const a = L[rng.int(L.length)];
    if (net.mode === 'host') apply(net.seat, a); else net.sendAction(a);
  };
  app.timer = setInterval(() => { drv.tick(); app.playMine(); }, 150);
  app.stop = () => { clearInterval(app.timer); drv.stop(); net.stopHeartbeat(); };
  return app;
}
const until = async (cond, ms, what) => { const t0 = Date.now(); while (!cond()) { if (Date.now() - t0 > ms) throw new Error('no pasó a tiempo: ' + what); await new Promise(r => setTimeout(r, 50)); } };

test('se va el anfitrión a mitad de partida: otro toma la sala, la gente vuelve sola y los bots terminan la partida', { timeout: 90000 }, async () => {
  const { Peer, hub } = fakePeerJS();
  const H = new Net({ prefix: 't-', Peer }), A = new Net({ prefix: 't-', Peer }), B = new Net({ prefix: 't-', Peer });
  const apps = [makeApp(H, 1), makeApp(A, 2), makeApp(B, 3)];
  try {
    H.createRoom('Host'); await until(() => hub.has('t-' + H.code), 2000, 'sala creada');
    A.joinRoom('Ana', H.code); B.joinRoom('Beto', H.code);
    await until(() => H.lobby.length === 3 && A.lobby.length === 3 && B.lobby.length === 3, 3000, 'todos en la sala');
    H.addBot('medio', 'Bot'); H.addBot('facil', 'Bot');
    await until(() => B.lobby.length === 5, 2000, 'bots en la sala');
    // empieza: el anfitrión arma la partida y la reparte
    const ps = H.lobby.map(p => ({ name: p.name, color: p.color }));
    apps[0].state = isla.newGame(isla.testOpts, ps, createRng(7)); H.markStarted(); H.pushState(apps[0].state, true);
    await until(() => apps[0].state.turn >= 4 && apps[1].state && apps[2].state, 20000, 'unas rondas jugadas');
    const before = apps[0].moves;
    // el anfitrión cierra la pestaña
    apps[0].dead = true; apps[0].stop(); H.peer.destroy();
    await until(() => A.mode === 'host' || B.mode === 'host', 15000, 'alguien tomó la sala');
    const [newHost, other] = A.mode === 'host' ? [apps[1], apps[2]] : [apps[2], apps[1]];
    assert.equal(newHost.net, A, 'toma la sala el primero conectado en orden de asiento (Ana)');
    assert.equal(A.code, H.code, 'la misma sala, con el mismo código');
    await until(() => other.net.host?.open && other.net.started, 15000, 'Beto volvió a conectarse');
    assert.equal(A.lobby[other.net.seat].online, true, 'Beto figura conectado en la sala nueva');
    // la partida sigue hasta el final con los bots (y la persona que se fue, reemplazada por un bot medio)
    await until(() => isla.isOver(newHost.state) && other.state && isla.isOver(other.state), 60000, 'la partida terminó');
    assert.ok(newHost.movesAsHost > 20, `después de la migración se jugaron ${newHost.movesAsHost} jugadas`);
    assert.ok(newHost.bySeat[3] > 0 && newHost.bySeat[4] > 0, 'los bots siguieron jugando con el anfitrión nuevo');
    assert.ok(newHost.bySeat[0] > 0, 'el asiento del que se fue lo tomó un bot');
    assert.ok(newHost.bySeat[other.net.seat] > 0, 'Beto siguió jugando');
    assert.equal(stateHash(other.state), stateHash(newHost.state), 'Beto y Ana terminan con el mismo estado');
    assert.ok(before > 0);
    if (process.env.DEBUG_MIG) console.log({ before, after: newHost.movesAsHost, bySeat: newHost.bySeat, winner: newHost.state.winner, turn: newHost.state.turn });
  } finally { for (const a of apps) a.stop(); for (const n of [H, A, B]) try { n.peer?.destroy(); } catch { } }
});
