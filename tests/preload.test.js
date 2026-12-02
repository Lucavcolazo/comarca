// La lista de módulos que cada página pide de entrada (<link rel="modulepreload">) tiene que estar al día con los imports.
// Si falla: npm run preload
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAGES, updated } from '../scripts/preload.js';

for (const p of PAGES) test(`${p}: la precarga de módulos está al día (npm run preload)`, () => {
  assert.equal(readFileSync(new URL('../' + p, import.meta.url), 'utf8'), updated(p));
});
