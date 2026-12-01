// Revisa que todos los archivos que carga el navegador se puedan leer (sintaxis). Los tests de reglas no importan
// la interfaz, así que un error ahí pasaba desapercibido hasta abrir la página.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    if (['node_modules', '.git', 'music', 'assets', 'tests'].includes(f)) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out); else if (f.endsWith('.js') || f.endsWith('.mjs')) out.push(p);
  }
  return out;
}
test('todos los .js del juego tienen sintaxis válida', () => {
  const files = walk('.');
  assert.ok(files.length >= 10, 'se esperaban los archivos de core/ y games/');
  for (const f of files) {
    try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
    catch (e) { assert.fail(`${f}: ${String(e.stderr || e.message).split('\n').slice(0, 4).join(' ')}`); }
  }
});
