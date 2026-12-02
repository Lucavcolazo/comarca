// scripts/preload.js — para que los juegos carguen más rápido: escribe en cada página la lista de todos los módulos que usa
// (<link rel="modulepreload">), así el navegador los pide todos juntos de entrada en lugar de ir descubriéndolos de a uno
// (main.js → sus imports → los imports de esos…), que con 40 o 60 archivos son varias idas y vueltas al servidor.
//
// Uso: npm run preload            (reescribe la lista entre <!-- preload --> y <!-- /preload --> de cada página)
//      node scripts/preload.js --check   (falla si alguna lista quedó vieja; lo usa el test)
// Solo sigue los import estáticos (los import() dinámicos se cargan cuando hacen falta).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const PAGES = ['index.html', 'isla.html', 'nebula.html'];
// lo que importan por dentro los agregados de three.js que usamos (están en la CDN y no se leen)
const THREE_DEPS = {
  'postprocessing/EffectComposer.js': ['shaders/CopyShader.js', 'postprocessing/ShaderPass.js', 'postprocessing/MaskPass.js', 'postprocessing/Pass.js'],
  'postprocessing/UnrealBloomPass.js': ['postprocessing/Pass.js', 'shaders/CopyShader.js', 'shaders/LuminosityHighPassShader.js'],
  'postprocessing/OutputPass.js': ['postprocessing/Pass.js', 'shaders/OutputShader.js'],
  'postprocessing/RenderPass.js': ['postprocessing/Pass.js'],
  'postprocessing/ShaderPass.js': ['postprocessing/Pass.js'],
  'loaders/GLTFLoader.js': ['utils/BufferGeometryUtils.js'],
};
const IMPORT_RE = /(?:^|[;\n}])\s*(?:import|export)\s+(?:[\w*{}\s,$]+\s+from\s+)?['"]([^'"]+)['"]/g;

function importMap(html) {
  const m = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  return m ? JSON.parse(m[1]).imports : {};
}
/** Resuelve un import como lo haría el navegador: relativo al archivo, o por el importmap. Devuelve { url, file } (file: si es local). */
function resolve(spec, fromUrl, map) {
  for (const [k, v] of Object.entries(map)) {
    if (spec === k) return { url: v };
    if (k.endsWith('/') && spec.startsWith(k)) return { url: v + spec.slice(k.length) };
  }
  if (/^https?:/.test(spec)) return { url: spec };
  const u = new URL(spec, fromUrl);
  return u.protocol === 'file:' ? { url: u.href, file: fileURLToPath(u.href.split('?')[0]) } : { url: u.href };
}
/** Todos los módulos (locales y de la CDN) que carga una página, en el orden en que se descubren. */
export function graph(page) {
  const html = readFileSync(join(ROOT, page), 'utf8'), map = importMap(html);
  const base = new URL('file:///' + ROOT.replace(/\\/g, '/') + '/');
  const entries = [...html.matchAll(/<script type="module" src="([^"]+)"/g)].map(m => m[1]);
  const seen = new Map();
  const stack = entries.map(src => resolve(src, base.href, map));
  while (stack.length) {
    const r = stack.shift(); if (seen.has(r.url)) continue; seen.set(r.url, r);
    if (!r.file) { for (const d of THREE_DEPS[r.url.split('/examples/jsm/')[1]] || []) stack.push({ url: r.url.split('/examples/jsm/')[0] + '/examples/jsm/' + d }); continue; } // (los de la CDN no se leen: sus dependencias conocidas van en THREE_DEPS)
    const src = readFileSync(r.file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const m of src.matchAll(IMPORT_RE)) stack.push(resolve(m[1], r.url, map));
  }
  const out = [];
  for (const [url, r] of seen) {
    if (entries.some(e => resolve(e, base.href, map).url === url)) continue; // el principal ya lo pide la página
    out.push(r.file ? './' + relative(ROOT, r.file).replace(/\\/g, '/') + (url.includes('?') ? '?' + url.split('?')[1] : '') : url);
  }
  return out;
}
const block = list => `<!-- preload: lo escribe scripts/preload.js (npm run preload) -->\n${list.map(u => `<link rel="modulepreload" href="${u}"${/^https?:/.test(u) ? ' crossorigin' : ''}>`).join('\n')}\n<!-- /preload -->`;
const RE = /<!-- preload[^>]*-->[\s\S]*?<!-- \/preload -->/;

export function updated(page) {
  const html = readFileSync(join(ROOT, page), 'utf8'), b = block(graph(page));
  return RE.test(html) ? html.replace(RE, b) : html.replace('</head>', b + '\n</head>');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check'); let stale = [];
  for (const p of PAGES) {
    const now = readFileSync(join(ROOT, p), 'utf8'), next = updated(p);
    if (now !== next) { if (check) stale.push(p); else writeFileSync(join(ROOT, p), next); }
    console.log(`${p}: ${graph(p).length} módulos`);
  }
  if (check && stale.length) { console.error('Listas de precarga viejas en: ' + stale.join(', ') + ' (correr npm run preload)'); process.exit(1); }
}
