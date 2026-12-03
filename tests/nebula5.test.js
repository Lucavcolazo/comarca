// Nébula con mazo oculto (salas online): los descubrimientos y la reputación son posiciones de dos mazos cifrados; qué es cada una lo
// sabe solo quien la tiene. Acá se prueban las reglas con una "verdad" inventada (qué hay en cada posición), como la sabría cada compu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../games/nebula/rules.js';
import * as D from '../games/nebula/data.js';
import nebula from '../games/nebula/index.js';
import { createRng } from '../core/rng.js';
import { players } from './helpers.js';

const act = (st, a, rng = createRng(1)) => R.applyAction(st, a, rng);
const cp = x => JSON.parse(JSON.stringify(x));
const game = (n, o = {}) => R.newGame({ players: players(n), mental: true, ...o }, createRng(7));
// la verdad del mazo (en la sala la sabe solo el dueño de cada posición): la posición j es la carta j
const discOf = j => D.DISC_TYPES[j], repOf = j => D.REP_BAG_MENTAL[j];
const cell = (t, extra = {}) => ({ t, rot: 0, owner: null, pop: D.SECTOR[t].sq.map(() => null), disc: null, def: null, npc: [], ships: [], orb: null, mono: null, ...extra });

test('con mazo oculto, los descubrimientos y la reputación son posiciones (nada dice qué son)', () => {
  const st = game(3);
  assert.ok(st.mental); assert.equal(st.discDeck.length + Object.values(st.map).filter(c => c.disc).length, D.DISC_TYPES.length);
  assert.equal(st.repDeck.length, D.REP_BAG_MENTAL.length);
  for (const c of Object.values(st.map)) if (c.disc != null) assert.deepEqual(Object.keys(c.disc), ['j'], 'en el mapa va solo la posición');
  assert.ok(!JSON.stringify(st).includes('"discs":[0'), 'no hay lista de descubrimientos a la vista');
  assert.ok(!R.newGame({ players: players(2) }, createRng(7)).mental, 'sin pedirlo, sigue como siempre');
});

test('descubrimiento: el que lo toma lo usa mostrando qué era (posición correcta) o lo guarda sin mostrarlo', () => {
  const st0 = cp(game(2)), [q, r] = R.exploreTargets(st0, 0)[0];
  const withDisc = j => { const s = cp(st0); s.map[D.key(q, r)] = cell(301, { owner: 0, disc: { j } }); s.pending = { kind: 'discovery', q, r, after: null }; return s; };
  // de quién es: del que tiene que elegir
  assert.equal(R.mentalOwners(withDisc(5), 'disc').get(5), 0);
  // usarlo: dice cuál era (la sala ya comprobó las llaves) y se aplica su efecto
  const j = D.DISC_TYPES.indexOf(D.DISCOVERIES.findIndex(d => d.k === 'creditos'));
  const c0 = st0.players[0].res.creditos;
  let st = act(withDisc(j), { type: 'discovery', use: true, j, k: discOf(j), by: 0 });
  assert.equal(st.players[0].res.creditos, c0 + 8); assert.deepEqual(st.players[0].used, [discOf(j)]);
  // otra posición: no vale
  const bad = withDisc(j); assert.equal(act(bad, { type: 'discovery', use: true, j: j + 1, k: discOf(j), by: 0 }), bad);
  // guardarlo: queda la posición (vale 2 sin saberse qué era)
  st = act(withDisc(3), { type: 'discovery', use: false, by: 0 });
  assert.deepEqual(st.players[0].kept, [{ j: 3 }]); assert.equal(R.breakdown(st, 0).Descubrimientos, D.DISC_VP);
  assert.equal(R.mentalOwners(st, 'disc').get(3), 0);
});

test('reputación: sacar fichas las deja para elegir; elegir se hace en cualquier momento, el resto se descarta; con 4, se suelta una', () => {
  let st = cp(game(2));
  st.players[1].repDraw = [10, 11, 12];
  assert.ok(R.allowed(st, 1, { type: 'repKeep' }), 'aunque no sea su turno');
  assert.deepEqual([...R.mentalOwners(st, 'rep')].filter(([, s]) => s === 1).map(([j]) => j).sort(), [10, 11, 12]);
  st = act(st, { type: 'repKeep', keep: 11, by: 1 });
  assert.deepEqual(st.players[1].rep, [{ j: 11 }]); assert.deepEqual(st.players[1].repDraw, []);
  // con 4 guardadas: se queda la nueva y suelta una, o descarta la nueva
  st.players[1].rep = [{ j: 1 }, { j: 2 }, { j: 3 }, { j: 4 }]; st.players[1].repDraw = [20, 21];
  assert.equal(act(st, { type: 'repKeep', keep: 20, drop: 99, by: 1 }), st, 'tiene que soltar una que tiene');
  const s2 = act(st, { type: 'repKeep', keep: 20, drop: 2, by: 1 });
  assert.deepEqual(s2.players[1].rep.map(x => x.j).sort((a, b) => a - b), [1, 3, 4, 20]);
  const s3 = act(st, { type: 'repKeep', keep: 21, drop: 21, by: 1 });
  assert.deepEqual(s3.players[1].rep.map(x => x.j), [1, 2, 3, 4], 'descartó la nueva');
});

test('después de una batalla la reputación queda para elegir (no se elige sola ni vuelve a la bolsa)', () => {
  let st = cp(game(2)); const [q, r] = R.exploreTargets(st, 0)[0];
  st.map[D.key(q, r)] = cell(101, { def: 'ancient', npc: [{ type: 'ancient', dmg: 0 }], ships: [{ id: 90, pl: 0, type: 'dreadnought', dmg: 0 }, { id: 91, pl: 0, type: 'dreadnought', dmg: 0 }] });
  const left = st.repDeck.length;
  for (let k = 0; k < 40 && st.round === 1; k++) st = act(st, st.phase === 'retreat' ? { type: 'stay', by: st.retreatQ[0].pl } : { type: 'pass', by: st.cur });
  assert.ok(st.players[0].repDraw.length >= 1); assert.equal(st.repDeck.length, left - st.players[0].repDraw.length);
  assert.deepEqual(st.players[0].rep, []);
});

test('al final se muestra la reputación (cada uno la suya) y recién ahí se cuentan los puntos', () => {
  let st = cp(game(2));
  st.players[0].rep = [{ j: 40 }, { j: 41 }]; st.players[1].rep = [{ j: 0 }]; st.players[1].repDraw = [5];
  st.round = st.rounds;
  for (let k = 0; k < 40 && st.phase !== 'reveal' && st.phase !== 'over'; k++) st = act(st, st.phase === 'retreat' ? { type: 'stay', by: st.retreatQ[0].pl } : { type: 'pass', by: st.cur });
  assert.equal(st.phase, 'reveal'); assert.deepEqual(R.actors(st), [0, 1]);
  assert.ok(nebula.waits(st), 'los bots no juegan esta fase: la hace sola la compu de cada uno');
  st = act(st, { type: 'repShow', j: 40, k: repOf(40), by: 0 });
  st = act(st, { type: 'repShow', j: 41, k: repOf(41), by: 0 });
  st = act(st, { type: 'repKeep', keep: 5, by: 1 });
  st = act(st, { type: 'repShow', j: 0, k: repOf(0), by: 1 });
  assert.equal(st.phase, 'reveal', 'falta mostrar la que eligió');
  st = act(st, { type: 'repShow', j: 5, k: repOf(5), by: 1 });
  assert.equal(st.phase, 'over');
  assert.equal(R.breakdown(st, 0).Reputación, repOf(40) + repOf(41));
  assert.equal(R.breakdown(st, 1).Reputación, repOf(0) + repOf(5));
  assert.ok(st.winners.length >= 1);
});

test('si se cae el mazo oculto, la partida sigue como siempre con lo que cada uno sabía (y lo demás al azar)', () => {
  let st = cp(game(3)); const [q, r] = R.exploreTargets(st, 0)[0];
  st.map[D.key(q, r)] = cell(301, { disc: { j: 7 } });
  st.players[0].kept = [{ j: 2 }]; st.players[1].rep = [{ j: 30, v: repOf(30) }, { j: 31 }]; st.players[2].repDraw = [44, 45];
  const u = R.unmental(st, { disc: { 2: discOf(2) }, rep: { 31: repOf(31), 44: repOf(44), 45: repOf(45) } }, createRng(3));
  assert.ok(!u.mental && !u.discDeck && !u.repDeck);
  assert.equal(u.players[0].kept[0], discOf(2)); assert.equal(typeof u.map[D.key(q, r)].disc, 'number');
  assert.deepEqual(u.players[1].rep.slice().sort(), [repOf(30), repOf(31)].sort());
  assert.deepEqual(u.players[2].rep, [Math.max(repOf(44), repOf(45))]);
  assert.ok(u.discs.length > 0 && u.repBag.length > 0);
});

test('partidas completas con mazo oculto: bots que eligen con lo que saben; terminan y el puntaje cierra', async () => {
  const bots = await import('../games/nebula/bots.js');
  for (let seed = 1; seed <= 2; seed++) {
    let st = R.newGame({ players: players(4), short: true, mental: true, exp: ['raras', 'desarrollos'], species: ['aureo', 'misticos', 'humanos', 'onix'] }, createRng(seed)); const rng = createRng(seed * 5);
    // lo que cada compu completa en la vista de su bot: sus fichas abiertas (en la sala, `known` de su mazo)
    const seen = (s, seat) => { const v = R.view(s, seat); v.players[seat].rep = v.players[seat].rep.map(x => (typeof x === 'object' ? x.v ?? repOf(x.j) : x)); if (s.pending?.kind === 'discovery' && s.cur === seat) { const c = v.map[D.key(s.pending.q, s.pending.r)]; if (c.disc && typeof c.disc === 'object') c.disc = discOf(c.disc.j); } return v; };
    let steps = 0;
    for (; steps < 8000 && st.phase !== 'over'; steps++) {
      // lo que hace sola cada compu: elegir la mejor ficha y, al final, mostrar las suyas
      const keep = st.players.findIndex(P => P.repDraw?.length);
      if (keep >= 0) { const P = st.players[keep], best = P.repDraw.reduce((a, b) => (repOf(b) > repOf(a) ? b : a)); const low = P.rep.length >= D.REP_SLOTS ? P.rep.reduce((a, b) => (repOf(b.j) < repOf(a.j) ? b : a)) : null; st = act(st, { type: 'repKeep', keep: best, drop: low ? (repOf(low.j) < repOf(best) ? low.j : best) : undefined, by: keep }, rng); continue; }
      if (st.phase === 'reveal') { const seat = R.actors(st)[0], x = st.players[seat].rep.find(y => y.v == null); st = act(st, { type: 'repShow', j: x.j, k: repOf(x.j), by: seat }, rng); continue; }
      const seat = R.actors(st)[0]; let a = bots.policy(bots.determinize(seen(st, seat), seat, rng), seat, steps % 3 ? 'medio' : 'facil', rng);
      if (a.type === 'discovery' && a.use) { const c = st.map[D.key(st.pending.q, st.pending.r)]; a = { ...a, j: c.disc.j, k: discOf(c.disc.j) }; }
      const n = R.applyAction(st, { ...a, by: seat }, rng); assert.notEqual(n, st, `jugada rechazada: ${JSON.stringify(a)} en ${st.phase}`); st = n;
    }
    assert.equal(st.phase, 'over', `terminó (en ${steps} jugadas)`);
    for (let i = 0; i < 4; i++) assert.equal(R.breakdown(st, i).Reputación, st.players[i].rep.reduce((a, x) => a + repOf(x.j), 0));
  }
});
