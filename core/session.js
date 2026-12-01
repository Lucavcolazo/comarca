// core/session.js — por acá pasa toda jugada, venga de la interfaz, de un bot o de la red.
//
// La sesión tiene la partida (un juego del registro), valida quién puede jugar, aplica la jugada con las reglas,
// la anota en el registro y avisa a los que escuchan. Las reglas nunca tocan el DOM ni la red, así que lo mismo
// corre en el navegador, en un Worker (los bots) y en Node (los tests y la arena).
//
// Un juego es un objeto con este contrato (ver games/index.js):
//   newGame(opts, players, rng) · legalActions(st, seat) · applyAction(st, action, rng) · actors(st) · isOver(st)
//   result(st) · view(st, seat) · canAct(st, seat, action)
import { createRng, defaultRng, randomSeed } from './rng.js';
import { startRecord, recordMove, replay, isNoop } from './replay.js';
import { stateHash } from './hash.js';

export class Session {
  /**
   * @param game   objeto del contrato
   * @param rng    de dónde sale el azar (por defecto el de siempre; en la Fase 4 es el azar compartido)
   */
  constructor(game, { rng = defaultRng() } = {}) {
    this.game = game; this.rng = rng;
    this.state = null; this.log = null; this.listeners = new Set(); this.seats = []; // seats: { name, color, bot }
  }
  // el registro guarda { opts, players } juntos para poder reconstruir la partida
  get adapter() { const g = this.game; return { newGame: (o, rng) => g.newGame(o.opts, o.players, rng), applyAction: (st, a, rng) => g.applyAction(st, a, rng) }; }

  /** Arma una partida nueva (anotando el azar). */
  start(opts, players) {
    const { st, log } = startRecord(this.adapter, { opts, players }, this.rng);
    this.state = st; this.log = log; this.seats = players.map(p => ({ ...p }));
    this.#emit({ kind: 'start', state: st, prev: null, action: null, seat: null });
    return st;
  }
  /** Adopta un estado que viene de afuera (un cliente que recibe el estado del anfitrión, o una partida guardada). */
  adopt(state, log = null) {
    const prev = this.state; this.state = state; this.log = log ?? this.log;
    this.#emit({ kind: prev ? 'sync' : 'start', state, prev, action: null, seat: null });
  }
  /**
   * Intenta una jugada de `seat`. Devuelve { ok: true, state } o { ok: false, error }.
   * La identidad la pone la sesión (`by = seat`): una jugada no puede hacerse pasar por otro jugador.
   */
  submit(seat, action) {
    const st = this.state;
    if (!st) return { ok: false, error: 'no hay partida' };
    if (this.game.isOver(st)) return { ok: false, error: 'la partida terminó' };
    if (!Number.isInteger(seat) || seat < 0 || seat >= this.seats.length) return { ok: false, error: 'asiento inválido' };
    const a = { ...action, by: seat };
    if (!this.game.canAct(st, seat, a)) return { ok: false, error: 'no te toca' };
    const next = this.log ? recordMove(this.adapter, st, a, this.rng, this.log) : (r => (isNoop(st, r) ? null : r))(this.game.applyAction(st, a, this.rng));
    if (!next) return { ok: false, error: 'jugada inválida' };
    this.state = next;
    this.#emit({ kind: 'move', state: next, prev: st, action: a, seat });
    return { ok: true, state: next };
  }
  /**
   * Jugadas que declara el sistema y no un jugador: fin de tiempo, pasar el turno de quien se fue, un bot que reemplaza
   * a alguien. Solo las llama quien lleva la partida (el anfitrión), nunca llegan por la red.
   */
  system(action) {
    const st = this.state;
    if (!st || this.game.isOver(st)) return { ok: false, error: 'la partida terminó' };
    const next = this.log ? recordMove(this.adapter, st, action, this.rng, this.log) : (r => (isNoop(st, r) ? null : r))(this.game.applyAction(st, action, this.rng));
    if (!next) return { ok: false, error: 'jugada inválida' };
    this.state = next;
    this.#emit({ kind: 'system', state: next, prev: st, action, seat: null });
    return { ok: true, state: next };
  }
  legal(seat) { return this.game.legalActions(this.state, seat); }
  view(seat) { return this.game.view(this.state, seat); }
  actors() { return this.game.actors(this.state); }
  isOver() { return !!this.state && this.game.isOver(this.state); }
  result() { return this.game.result(this.state); }
  hash() { return stateHash(this.state); }
  /** Reconstruye la partida desde el registro (para auditar o para replays). */
  replayState() { return replay(this.adapter, this.log); }

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  #emit(ev) { for (const fn of [...this.listeners]) fn(ev); }
}

/** Sesión sembrada y repetible, para tests y arenas. */
export function testSession(game, seed = 1) { return new Session(game, { rng: createRng(seed) }); }
export { randomSeed };
