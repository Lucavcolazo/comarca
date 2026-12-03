// Calidad adaptable (core/quality.js): baja la resolución solo si dibujar cuesta, no si el navegador limita los cuadros.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQuality } from '../core/quality.js';

let clock = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true, writable: true });
/** n cuadros que tardan `work` ms de trabajo cada uno y llegan cada `gap` ms. */
function frames(Q, n, work, gap) { for (let i = 0; i < n; i++) { Q.begin(); clock += work; Q.end(gap / 1000); clock += gap - work; } }

test('con una pantalla a 30 cuadros y poco trabajo, la resolución no baja', () => {
  const Q = createQuality({ min: 1, max: 2, start: 2 });
  frames(Q, 200, 5, 33);
  assert.equal(Q.dpr, 2);
});
test('si cada cuadro cuesta mucho, baja de a poco; si sobra margen, vuelve a subir', () => {
  let changes = 0; const Q = createQuality({ min: 1, max: 2, start: 2, onChange: () => changes++ });
  frames(Q, 100, 30, 33);
  assert.ok(Q.dpr < 2 && changes > 0);
  const low = Q.dpr; frames(Q, 400, 3, 16);
  assert.ok(Q.dpr > low);
});
