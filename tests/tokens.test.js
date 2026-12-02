// Cartas tapadas de La Isla (modo oculto): el robo del bandido sin que nadie más sepa qué carta fue, destapar al pagar y el monopolio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../games/isla/rules.js';
import { createRng } from '../core/rng.js';
import { sha256Hex } from '../core/hash.js';
import { players } from './helpers.js';

const zero = () => Object.fromEntries(R.RES.map(r => [r, 0]));
const nonce = id => sha256Hex('n|' + id);
function base() {
  const st = R.newGame({ players: players(3), mental: true, target: 10 }, createRng(1));
  st.phase = 'main'; st.cur = 0; st.turn = 5;
  st.players.forEach(p => (p.res = zero()));
  return st;
}
/** La víctima tapa su mano: un compromiso por carta, en el orden que ella quiera. */
function cover(st, seat) {
  const cards = R.RES.flatMap(r => Array(st.players[seat].res[r]).fill(r)), b = st.tokSeq || 0, open = {};
  const commits = cards.map((r, i) => { open[b + 1 + i] = r; return R.tokCommit(b + 1 + i, r, nonce(b + 1 + i)); });
  return { commits, open };
}

test('robo tapado: la víctima tapa la mano, el ladrón se lleva una sin que el estado diga cuál y no se pierde ninguna carta', () => {
  const st = base();
  st.players[1].res.madera = 2; st.players[1].res.lana = 1;
  st.phase = 'stealWait'; st.wait = { kind: 'steal', from: 1, to: 0, back: 'main' };
  assert.deepEqual(R.actors(st), [1]);
  assert.equal(R.allowed(st, 0, { type: 'handCommit' }), false, 'solo la víctima tapa');
  const { commits, open } = cover(st, 1);
  assert.equal(R.applyAction(st, { type: 'handCommit', by: 1, commits: commits.slice(1) }, createRng(2)), st, 'tiene que tapar todas sus cartas');
  const n = R.applyAction(st, { type: 'handCommit', by: 1, commits }, createRng(2));
  assert.notEqual(n, st);
  assert.equal(n.phase, 'main');
  assert.equal(R.handSize(n.players[1]), 2); assert.equal(R.handSize(n.players[0]), 1);
  assert.deepEqual(n.players[1].res, zero(), 'la mano de la víctima queda tapada');
  assert.equal(n.players[0].tok.length, 1);
  assert.ok(!JSON.stringify(n.events).includes('madera') && !JSON.stringify(n.log).includes('madera'), 'ni el registro ni los eventos dicen qué carta fue');
  // el ladrón usa la carta: la destapa con su apertura (que le pasó la víctima)
  const t = n.players[0].tok[0], r = open[t.id];
  assert.equal(R.applyAction(n, { type: 'end', by: 0, reveal: [{ id: t.id, r: r === 'madera' ? 'lana' : 'madera', n: nonce(t.id) }] }, createRng(3)), n, 'destapar diciendo otra carta no vale');
  assert.equal(R.applyAction(n, { type: 'end', by: 1, reveal: [{ id: t.id, r, n: nonce(t.id) }] }, createRng(3)), n, 'no se puede destapar una carta ajena');
  const m = R.applyAction(n, { type: 'end', by: 0, reveal: [{ id: t.id, r, n: nonce(t.id) }] }, createRng(3));
  assert.equal(m.players[0].res[r], 1); assert.equal(m.players[0].tok.length, 0);
  // la víctima paga con sus tapadas: las destapa al pagar
  const v = n.players[1].tok.map(x => ({ id: x.id, r: open[x.id], n: nonce(x.id) }));
  const s2 = { ...n, cur: 1 }, after = R.applyAction(s2, { type: 'end', by: 1, reveal: v }, createRng(4));
  assert.equal(R.handSize(after.players[1]), 2); assert.equal(after.players[1].tok.length, 0);
});

test('monopolio con cartas tapadas: cada uno muestra las de ese recurso y recién ahí se entregan', () => {
  const st = base();
  st.players[1].res.lana = 2; st.players[1].res.trigo = 1;
  const { commits, open } = cover(st, 1);
  st.phase = 'stealWait'; st.wait = { kind: 'steal', from: 1, to: 2, back: 'main' };
  let s = R.applyAction(st, { type: 'handCommit', by: 1, commits }, createRng(5));
  s.players[0].res.madera = 1;
  s.phase = 'monoWait'; s.wait = { kind: 'mono', r: 'lana', left: [1, 2], back: 'main' };
  const mineOf = seat => s.players[seat].tok.map(x => ({ id: x.id, r: open[x.id], n: nonce(x.id) }));
  const lana1 = mineOf(1).filter(o => o.r === 'lana'), otros = mineOf(1).filter(o => o.r !== 'lana');
  if (otros.length) assert.equal(R.applyAction(s, { type: 'monoReveal', by: 1, reveal: otros }, createRng(6)), s, 'solo se muestran las del recurso pedido');
  s = R.applyAction(s, { type: 'monoReveal', by: 1, reveal: lana1 }, createRng(6));
  assert.equal(s.phase, 'monoWait'); assert.deepEqual(s.wait.left, [2]);
  s = R.applyAction(s, { type: 'monoReveal', by: 2, reveal: mineOf(2).filter(o => o.r === 'lana') }, createRng(7));
  assert.equal(s.phase, 'main');
  const total = s.players[0].res.lana + s.players[1].tok.filter(x => open[x.id] === 'lana').length + s.players[2].tok.filter(x => open[x.id] === 'lana').length;
  assert.equal(total, 2, 'todas las lanas a la vista fueron para quien jugó el monopolio');
});

test('sin modo oculto no se puede destapar nada ni tapar manos', () => {
  const st = R.newGame({ players: players(2), target: 10 }, createRng(1));
  st.phase = 'main';
  assert.equal(R.applyAction(st, { type: 'end', by: st.cur, reveal: [] }, createRng(2)), st);
});
