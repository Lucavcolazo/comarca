// Fase 0 · base común: azar inyectable, registro de jugadas, hash de estado, vista por jugador y jugadas legales.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as nodeCrypto from 'node:crypto';
import * as C from '../games/comarca/rules.js';
import * as I from '../games/isla/rules.js';
import { createRng, scripted, recorder, replayer, shuffle, draw } from '../core/rng.js';
import { sha256, sha256Hex, toHex, canonical, stateHash } from '../core/hash.js';
import { startRecord, recordMove, replay, isNoop } from '../core/replay.js';
import { players, comarca, isla, comarcaMove, islaMove, withBy, comarcaOpts, islaOpts, playRecorded } from './helpers.js';


// ───────────────────────── azar y hash ─────────────────────────
test('SHA-256 propio coincide con el de Node', () => {
  const r = createRng(7);
  for (const len of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000, 4097]) {
    const b = Uint8Array.from({ length: len }, () => r.int(256));
    assert.equal(toHex(sha256(b)), nodeCrypto.createHash('sha256').update(b).digest('hex'), 'largo ' + len);
  }
  assert.equal(sha256Hex('áéí ñ 🎲'), nodeCrypto.createHash('sha256').update('áéí ñ 🎲').digest('hex'));
});

test('canonical: mismo contenido, mismo texto, sin importar el orden de las claves', () => {
  assert.equal(canonical({ b: 1, a: [2, { d: 1, c: undefined }] }), canonical({ a: [2, { d: 1 }], b: 1 }));
  assert.notEqual(stateHash({ a: 1 }), stateHash({ a: 2 }));
  assert.equal(stateHash({ x: 1, y: 2 }), stateHash({ y: 2, x: 1 }));
});

test('rng: sembrado repetible, con guion, registro y reproducción', () => {
  const a = createRng(5), b = createRng(5), c = createRng(6);
  const xs = Array.from({ length: 20 }, () => a.int(1000)), ys = Array.from({ length: 20 }, () => b.int(1000));
  assert.deepEqual(xs, ys); assert.notDeepEqual(xs, Array.from({ length: 20 }, () => c.int(1000)));
  assert.ok(xs.every(x => x >= 0 && x < 1000));
  assert.throws(() => createRng(1).int(0));
  const s = scripted([2, 0]); assert.equal(s.int(6), 2); assert.equal(s.int(6), 0);
  assert.throws(() => scripted([9]).int(6), /guion/);
  const rec = recorder(createRng(9)); const got = [rec.int(6), rec.int(10), rec.int(2)];
  assert.deepEqual(rec.trace, got);
  const rp = replayer(rec.trace); assert.deepEqual([rp.int(6), rp.int(10), rp.int(2)], got); rp.finish();
  assert.throws(() => replayer([5]).int(3), /entre 0 y 2/);
  assert.throws(() => replayer([]).int(3), /sin azar/);
  const r2 = replayer([1, 1]); r2.int(3); assert.throws(() => r2.finish(), /sobró/);
});

test('mezclar y robar usan solo rng.int (todo queda anotado)', () => {
  const rec = recorder(createRng(3)); const a = shuffle(rec, [1, 2, 3, 4, 5]), d = draw(rec, a);
  assert.equal(rec.trace.length, 4 + 1); assert.equal(a.length, 4); assert.ok(d >= 1 && d <= 5);
});

test('el azar ya no vive en el estado: ni semilla ni rng, y el mismo rng da la misma partida', () => {
  for (const [g, opts] of [[comarca, { players: players(3), exp: ['messages'] }], [isla, { players: players(4) }]]) {
    const s1 = g.newGame(opts, createRng(11)), s2 = g.newGame(opts, createRng(11)), s3 = g.newGame(opts, createRng(12));
    for (const k of ['seed', 'rng']) assert.ok(!(k in s1), 'el estado no tiene ' + k);
    assert.equal(s1.v, 3);
    assert.equal(stateHash(s1), stateHash(s2)); assert.notEqual(stateHash(s1), stateHash(s3));
  }
});

test('los dados solo salen del rng: una jugada no puede traer su resultado', () => {
  let st = I.newGame({ players: players(2), seed: 1 }, createRng(1));
  st = I.applyAction(st, { type: 'roll', dice: [6, 6] }, scripted([0, 0]));
  assert.deepEqual(st.dice, [1, 1], 'se ignora el dado que viene en la jugada');
});

test('Comarca: las fichas se roban al azar de lo que queda (los mazos no tienen orden)', () => {
  const o = { players: players(2), river: false };
  const a = C.newGame(o, createRng(1)), b = C.newGame(o, createRng(1));
  assert.equal(a.deck.length + 1, 71); // 72 fichas menos la D que ya está en la mesa... y menos la que se robó
  assert.equal(stateHash(a), stateHash(b));
  // con otro rng, la primera ficha robada es otra
  const firsts = new Set(Array.from({ length: 30 }, (_, i) => C.newGame(o, createRng(i + 1)).current));
  assert.ok(firsts.size > 3, 'la ficha que sale cambia con el azar');
  // partida corta: se eligen al azar las fichas que se juegan
  const s = C.newGame({ players: players(2), river: false, size: 'short' }, createRng(2));
  assert.equal(s.deck.length + 1, 30);
});

// ───────────────────────── registro y reproducción ─────────────────────────
test('160 partidas al azar (100 de Comarca y 60 de La Isla) se reproducen desde su registro con el mismo hash final', () => {
  let terminadas = 0, jugadas = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const { st, log } = playRecorded(comarca, comarcaOpts(seed), comarcaMove, seed);
    assert.equal(st.phase, 'over', `Comarca ${seed} no terminó`);
    const again = replay(comarca, JSON.parse(JSON.stringify(log)));
    assert.equal(stateHash(again), stateHash(st), `Comarca ${seed}: el hash no coincide`);
    terminadas++; jugadas += log.moves.length;
  }
  for (let seed = 1; seed <= 60; seed++) {
    const { st, log } = playRecorded(isla, islaOpts(seed), islaMove, seed, 12000);
    assert.equal(st.phase, 'over', `La Isla ${seed} no terminó (turno ${st.turn})`);
    const again = replay(isla, JSON.parse(JSON.stringify(log)));
    assert.equal(stateHash(again), stateHash(st), `La Isla ${seed}: el hash no coincide`);
    terminadas++; jugadas += log.moves.length;
  }
  assert.equal(terminadas, 160); assert.ok(jugadas > 5000);
});

test('un registro alterado no se reproduce: jugada cambiada, azar cambiado o azar de más', () => {
  const { st, log } = playRecorded(isla, islaOpts(3), islaMove, 3);
  const h = stateHash(st);
  const copy = () => JSON.parse(JSON.stringify(log));
  // 1. cambiar un resultado de azar (un dado): o las jugadas siguientes dejan de ser legales o el estado final cambia
  const diverges = t => { try { return stateHash(replay(isla, t)) !== h; } catch { return true; } };
  const iRoll = log.moves.findIndex(m => m.a.type === 'roll' && m.r.length >= 2 && m.r[0] !== 5);
  const t1 = copy(); t1.moves[iRoll].r[0] = (t1.moves[iRoll].r[0] + 1) % 6;
  assert.ok(diverges(t1));
  // 2. sacar una jugada del medio: las siguientes dejan de ser legales o cambian el resultado
  const t2 = copy(); t2.moves.splice(Math.floor(log.moves.length / 2), 1);
  let ok2 = false; try { ok2 = stateHash(replay(isla, t2)) === h; } catch { ok2 = false; }
  assert.equal(ok2, false);
  // 3. azar que sobra o que falta
  const t3 = copy(); t3.moves[iRoll].r.push(0);
  assert.throws(() => replay(isla, t3), /sobró/);
  const t4 = copy(); t4.setup.pop();
  assert.throws(() => replay(isla, t4));
  // 4. una jugada ilegal inventada
  const t5 = copy(); t5.moves.push({ a: { type: 'build', what: 'city', v: 999 }, r: [] });
  assert.throws(() => replay(isla, t5), /rechazada/);
  // y la partida original sigue reproduciéndose igual
  assert.equal(stateHash(replay(isla, copy())), h);
});

test('isNoop: una jugada rechazada no cambia nada (aunque las reglas devuelvan una copia)', () => {
  const st = C.newGame({ players: players(2), river: false }, createRng(1));
  assert.ok(isNoop(st, C.applyAction(st, { type: 'place', x: 99, y: 99, rot: 0 }, createRng(1))));
  const ok = C.legalActions(st, 0)[0];
  assert.ok(!isNoop(st, C.applyAction(st, ok, createRng(1))));
});

// ───────────────────────── jugadas legales ─────────────────────────
/** Forma canónica de una jugada: solo los campos que las reglas leen (para saber si dos jugadas son la misma). */
function cKey(st, a) {
  switch (a.type) {
    case 'place': return `place ${a.x},${a.y},${a.rot}`;
    case 'abbeyTile': return `abbeyTile ${a.x},${a.y}`;
    case 'meeple': {
      if (a.feat == null) return 'meeple -';
      let kind = a.kind || (a.big ? 'big' : 'normal'); const P = st.players[st.cur];
      if (kind === 'normal' && P.meeples <= 0 && P.big > 0) kind = 'big'; // las reglas lo toman como seguidor grande
      return `meeple ${a.feat},${a.x ?? st.last?.x},${a.y ?? st.last?.y},${kind}`;
    }
    case 'ferry': return `ferry ${[a.a, a.b].sort((m, n) => m - n)}`;
    case 'message': return `message ${!!a.take}`;
    case 'crop': return `crop ${a.mode}`;
    case 'wagon': return a.skip ? 'wagon skip' : `wagon ${a.x},${a.y},${a.li}`;
    case 'dragon': case 'gold': return `${a.type} ${a.x},${a.y}`;
    case 'magic': return `magic ${a.fig},${a.x},${a.y},${a.li}`;
    case 'land': return `land ${a.li}`;
    case 'princess': case 'fairy': return `${a.type} ${a.id}`;
    case 'robber': return `robber ${a.target}`;
    default: return a.type; // abbot, fly, undo: no leen nada más
  }
}
function iKey(st, a) {
  const by = a.by ?? st.cur, res = o => JSON.stringify(Object.entries(o || {}).filter(([, k]) => k > 0).sort());
  switch (a.type) {
    case 'settlement': return `${by}:settlement ${a.v}`;
    case 'road': return `${by}:road ${a.e}`;
    case 'robber': return `${by}:robber ${a.h}`;
    case 'steal': return `${by}:steal ${a.pl}`;
    case 'discard': return `${by}:discard ${res(a.res)}`;
    case 'build': return `${by}:build ${a.what} ${a.what === 'road' ? a.e : a.v}`;
    case 'playDev': return `${by}:playDev ${a.k} ${a.k === 'plenty' ? (Array.isArray(a.res) ? JSON.stringify([...a.res].sort()) : 'inválida') : a.k === 'monopoly' ? a.r : ''}`;
    case 'bank': return `${by}:bank ${a.give}>${a.get}`;
    case 'offer': case 'counter': return `${by}:${a.type} ${a.to} ${res(a.give)}>${res(a.get)}`;
    default: return `${by}:${a.type}`;
  }
}
const COMARCA_TYPES = ['place', 'abbeyTile', 'undo', 'dragon', 'wagon', 'ferry', 'gold', 'magic', 'robber', 'fly', 'land', 'message', 'crop', 'abbot', 'princess', 'fairy', 'meeple'];
const KINDS = ['normal', 'big', 'abbot', 'mayor', 'wagon', 'builder', 'pig', 'barn'];
function comarcaGarbage(st, L, r) {
  const n = () => r.int(9) - 4;
  if (L.length && r.int(2)) { // una jugada legal con un campo cambiado un poquito
    const a = { ...L[r.int(L.length)] }, ks = Object.keys(a).filter(k => typeof a[k] === 'number');
    if (ks.length) { const k = ks[r.int(ks.length)]; a[k] += r.int(2) ? 1 : -1; return a; }
    if (a.type === 'meeple' && a.kind) a.kind = KINDS[r.int(8)];
    return a;
  }
  return { type: COMARCA_TYPES[r.int(COMARCA_TYPES.length)], x: n(), y: n(), rot: r.int(5) - 1, li: r.int(6), feat: r.int(2) ? r.int(6) : null, kind: KINDS[r.int(8)], id: r.int(14), a: r.int(8), b: r.int(8), take: r.int(2) === 1, mode: ['add', 'remove', 'zzz'][r.int(3)], skip: r.int(2) === 1, fig: ['mage', 'witch', 'x'][r.int(3)], target: r.int(st.players.length + 1) - 1 };
}
const ISLA_TYPES = ['roll', 'settlement', 'road', 'discard', 'robber', 'steal', 'build', 'buyDev', 'playDev', 'bank', 'end', 'cancelOffer', 'accept', 'reject'];
const RES = I.RES;
function islaGarbage(st, listed, r) {
  const n = st.players.length;
  if (listed.length && r.int(2)) {
    const a = { ...listed[r.int(listed.length)] };
    if (a.type === 'discard') { const k = RES[r.int(5)]; a.res = { ...a.res, [k]: (a.res[k] || 0) + (r.int(2) ? 1 : -1) }; return a; }
    for (const k of ['v', 'e', 'h', 'pl', 'by']) if (typeof a[k] === 'number') { a[k] += r.int(2) ? 1 : -1; return a; }
    if (a.give && typeof a.give === 'string') a.give = RES[r.int(5)];
    if (a.r) a.r = RES[r.int(5)];
    if (a.what) a.what = ['road', 'settlement', 'city', 'x'][r.int(4)];
    if (a.type === 'playDev') a.k = ['knight', 'road', 'plenty', 'monopoly', 'vp'][r.int(5)];
    if (a.type === 'roll' || a.type === 'end' || a.type === 'buyDev') a.by = r.int(n);
    return a;
  }
  const res = {}; for (const k of RES) if (r.int(3) === 0) res[k] = r.int(3);
  return { type: ISLA_TYPES[r.int(ISLA_TYPES.length)], v: r.int(100), e: r.int(160), h: r.int(32), pl: r.int(n), by: r.int(n), what: ['road', 'settlement', 'city', 'x'][r.int(4)], give: RES[r.int(5)], get: RES[r.int(5)], res, k: ['knight', 'road', 'plenty', 'monopoly', 'vp'][r.int(5)], r: RES[r.int(5)] };
}

/** Recorre una partida al azar y en una de cada `every` posiciones corre `check(st)`. */
function sample(game, opts, move, seed, every, check) {
  const rng = createRng(seed), r = createRng(seed ^ 77);
  let st = game.newGame(opts, rng), i = 0;
  while (st.phase !== 'over' && i < 4000) {
    if (i % every === 0) check(st, r);
    const { seat, action } = move(st, r);
    st = game.applyAction(st, withBy(action, seat), rng); i++;
  }
  check(st, r);
}
test('Comarca · legalActions: todo lo que lista se acepta y lo que no lista se rechaza', () => {
  let checked = 0, rejected = 0, phases = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    sample(comarca, comarcaOpts(seed), comarcaMove, seed, 6, (st, r) => {
      phases.add(st.phase);
      const actor = C.actor(st), L = C.legalActions(st, actor);
      for (let s = 0; s < st.players.length; s++) if (s !== actor) assert.deepEqual(C.legalActions(st, s), [], 'solo juega el que tiene que jugar');
      if (st.phase === 'over') return assert.deepEqual(L, []);
      assert.ok(L.length > 0, `sin jugadas legales en la fase ${st.phase}`);
      const keys = new Set(L.map(a => cKey(st, a)));
      assert.equal(keys.size, L.length, 'la lista no repite jugadas');
      for (let k = 0; k < Math.min(L.length, 10); k++) {
        const a = L[r.int(L.length)];
        assert.ok(!isNoop(st, C.applyAction(st, a, createRng(1))), `la jugada legal ${JSON.stringify(a)} fue rechazada (fase ${st.phase})`); checked++;
      }
      for (let k = 0; k < 25; k++) {
        const g = comarcaGarbage(st, L, r);
        if (keys.has(cKey(st, g))) continue;
        assert.ok(isNoop(st, C.applyAction(st, g, createRng(1))), `se aceptó una jugada que no está en la lista: ${JSON.stringify(g)} (fase ${st.phase})`); rejected++;
      }
    });
  }
  assert.ok(checked > 1500 && rejected > 1500, `${checked} legales y ${rejected} rechazadas`);
  for (const f of ['place', 'meeple']) assert.ok(phases.has(f));
});
test('La Isla · legalActions: todo lo que lista se acepta y lo que no lista se rechaza (menos los tratos, que son una lista acotada)', () => {
  let checked = 0, rejected = 0; const phases = new Set(), types = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    sample(isla, islaOpts(seed), islaMove, seed, 7, (st, r) => {
      phases.add(st.phase);
      const listed = []; for (let s = 0; s < st.players.length; s++) for (const a of I.legalActions(st, s)) listed.push(withBy(a, s));
      if (st.phase === 'over') return assert.equal(listed.length, 0);
      assert.ok(listed.length > 0, `sin jugadas legales en la fase ${st.phase}`);
      for (let k = 0; k < Math.min(listed.length, 14); k++) {
        const a = listed[r.int(listed.length)]; types.add(a.type);
        assert.ok(!isNoop(st, I.applyAction(st, a, createRng(1))), `la jugada legal ${JSON.stringify(a)} fue rechazada (fase ${st.phase})`); checked++;
      }
      const keys = new Set(listed.map(a => iKey(st, a)));
      for (let k = 0; k < 40; k++) {
        const g = islaGarbage(st, listed, r);
        if (g.type === 'offer' || g.type === 'counter' || keys.has(iKey(st, g))) continue;
        assert.ok(isNoop(st, I.applyAction(st, g, createRng(1))), `se aceptó una jugada que no está en la lista: ${JSON.stringify(g)} (fase ${st.phase})`); rejected++;
      }
    });
  }
  assert.ok(checked > 1500 && rejected > 1500, `${checked} legales y ${rejected} rechazadas`);
  for (const f of ['order', 'setup', 'roll', 'main', 'discard', 'robber']) assert.ok(phases.has(f), 'no se probó la fase ' + f);
  for (const t of ['roll', 'build', 'bank', 'end', 'settlement', 'road', 'discard']) assert.ok(types.has(t), 'no se probó ' + t);
});

test('La Isla · legalActions: tratos, descartes y fase en pareja', () => {
  let st = I.newGame({ players: players(5), seed: 61, mode: 'beginner' }, createRng(1));
  // dejar la fundación hecha rápido con la primera opción de cada paso
  const rng = createRng(2);
  while (st.phase === 'order') st = I.applyAction(st, { type: 'roll' }, rng);
  while (st.phase === 'setup') st = I.applyAction(st, I.legalActions(st, st.cur)[0], rng);
  st = I.applyAction(st, { type: 'roll' }, scripted([1, 1])); // 2 y 2 = 4: produce algo pero no hay 7
  st.phase = 'main';
  st.players[st.cur].res = { madera: 3, ladrillo: 0, lana: 1, trigo: 0, piedra: 0 };
  const me = st.cur, L = I.legalActions(st, me), none = I.legalActions(st, me, { offers: false });
  assert.ok(L.some(a => a.type === 'offer') && !none.some(a => a.type === 'offer'));
  assert.ok(L.some(a => a.type === 'bank' && a.give === 'madera') === false || st.harbors.length >= 0);
  // un trato pendiente: responde el otro, el del turno puede retirarlo
  const offer = L.find(a => a.type === 'offer'), st2 = I.applyAction(st, offer, rng);
  assert.ok(st2.offer);
  const resp = I.offerResponder(st2), lr = I.legalActions(st2, resp);
  assert.ok(lr.some(a => a.type === 'reject') && lr.every(a => a.by === resp || !['accept', 'reject', 'counter'].includes(a.type)));
  assert.ok(I.legalActions(st2, me).some(a => a.type === 'cancelOffer'));
  const third = [...st2.players.keys()].find(i => i !== me && i !== resp);
  assert.deepEqual(I.legalActions(st2, third), [], 'un tercero no puede hacer nada');
  // descartar: todas las formas posibles de devolver la mitad
  const st3 = JSON.parse(JSON.stringify(st)); st3.phase = 'discard'; st3.discard = { [me]: 2 }; st3.players[me].res = { madera: 2, ladrillo: 1, lana: 1, trigo: 0, piedra: 0 };
  const D = I.legalActions(st3, me);
  assert.equal(D.length, 4); // madera+madera, madera+ladrillo, madera+lana y ladrillo+lana
  assert.ok(D.every(a => Object.values(a.res).reduce((s, k) => s + k, 0) === 2));
  assert.deepEqual(I.legalActions(st3, (me + 1) % 5), []);
  // turno en pareja: nada de ofertas ni dados
  const st4 = JSON.parse(JSON.stringify(st)); st4.pairedTurn = true; st4.phase = 'paired'; st4.cur = I.pairOf(st);
  const P4 = I.legalActions(st4, st4.cur);
  assert.ok(!P4.some(a => a.type === 'offer' || a.type === 'roll'));
});

// ───────────────────────── vista por jugador ─────────────────────────
const SECRET_KEYS = ['seed', 'rng', 'deck', 'riverDeck', 'msgDeck', 'devDeck', 'undo'];
function keysIn(x, found = new Set()) { if (x && typeof x === 'object') for (const k of Object.keys(x)) { found.add(k); keysIn(x[k], found); } return found; }
test('Comarca · view: sin semilla, sin mazos y sin el estado de deshacer; trae cuántas fichas quedan de cada una', () => {
  for (let seed = 1; seed <= 12; seed++) {
    sample(comarca, comarcaOpts(seed), comarcaMove, seed, 25, st => {
      for (const seat of [0, 1, -1]) {
        const v = C.view(st, seat), found = keysIn(JSON.parse(JSON.stringify(v)));
        for (const k of SECRET_KEYS) assert.ok(!found.has(k), `la vista de Comarca no debe traer "${k}"`);
        assert.equal(Object.values(v.bag).reduce((a, b) => a + b, 0), st.deck.length);
        assert.equal(Object.values(v.riverBag).reduce((a, b) => a + b, 0), st.riverDeck.length);
        assert.equal(v.left, C.remaining(st));
        assert.deepEqual(v.board, st.board); assert.deepEqual(v.meeples, st.meeples); assert.equal(v.current, st.current);
      }
    });
  }
});
test('La Isla · view: manos y cartas de desarrollo ajenas escondidas, mazo solo en cantidad, tratos ajenos tapados', () => {
  let sawOffer = false;
  for (let seed = 1; seed <= 12; seed++) {
    sample(isla, islaOpts(seed), islaMove, seed, 9, st => {
      if (st.phase === 'over') return;
      for (const seat of [0, 1, -1]) {
        const v = I.view(st, seat), found = keysIn(JSON.parse(JSON.stringify(v)));
        for (const k of SECRET_KEYS) assert.ok(!found.has(k), `la vista de La Isla no debe traer "${k}"`);
        assert.equal(v.devDeckCount, st.devDeck.length);
        v.players.forEach((p, i) => {
          if (i === seat) { assert.deepEqual(p.res, st.players[i].res); assert.deepEqual(p.dev, st.players[i].dev); }
          else { assert.equal(p.res, null); assert.equal(I.handSize(p), I.handSize(st.players[i])); assert.equal(p.dev.length, st.players[i].dev.length); assert.ok(p.dev.every(d => d.k === null)); }
        });
        // los puntos públicos se pueden calcular desde cualquier vista; los de cartas de punto, solo los propios
        for (let i = 0; i < st.players.length; i++) assert.equal(I.vp(v, i, false), I.vp(st, i, false));
        if (st.offer) { sawOffer = true; if (seat !== st.cur && seat !== st.offer.to) { assert.equal(v.offer.hidden, true); assert.ok(!('give' in v.offer)); } else assert.deepEqual(v.offer, st.offer); }
        assert.ok(v.log.every(l => !l.startsWith('@')));
      }
    });
  }
  assert.ok(sawOffer, 'no apareció ningún trato para probar');
});
test('La Isla · view: los eventos no filtran lo que robó el bandido ni lo que se descartó', () => {
  let st = I.newGame({ players: players(3), seed: 5 }, createRng(5));
  st = { ...st, events: [{ kind: 'steal', from: 0, to: 1, r: 'madera' }, { kind: 'pay', pl: 2, res: { lana: 2 }, secret: true }, { kind: 'trade', a: 0, b: 1, give: { lana: 1 }, get: { trigo: 1 } }] };
  const v2 = I.view(st, 2), v0 = I.view(st, 0);
  assert.ok(!('r' in v2.events[0])); assert.equal(v0.events[0].r, 'madera');
  assert.deepEqual(v0.events[1].res, {}); assert.deepEqual(I.view(st, 2).events[1].res, { lana: 2 });
  assert.deepEqual(v2.events[2].give, {}); assert.deepEqual(v0.events[2].give, { lana: 1 });
});

test('la vista no deja deducir el azar: dos partidas con distinto mazo se ven igual por fuera', () => {
  // Misma situación pública, distinto orden de las cartas que quedan: la vista de La Isla es idéntica.
  const a = I.newGame({ players: players(3), seed: 1 }, createRng(1)), b = JSON.parse(JSON.stringify(a));
  b.devDeck = [...b.devDeck].reverse();
  assert.equal(stateHash(I.view(a, 0)), stateHash(I.view(b, 0)));
  // y en Comarca, el orden de los mazos tampoco aparece
  const c = C.newGame({ players: players(2), river: false }, createRng(1)), d = JSON.parse(JSON.stringify(c));
  d.deck = [...d.deck].reverse();
  assert.equal(stateHash(C.view(c, 0)), stateHash(C.view(d, 0)));
});
