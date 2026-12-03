// sw.js — para que el juego se instale como app y siga andando sin conexión (partidas en la misma compu, con bots).
//
// · Los archivos del propio sitio: primero la red (así siempre llega la última versión) y, si no hay conexión, lo último que se guardó.
// · Las texturas (assets/): primero lo guardado, porque casi no cambian y pesan.
// · three.js, PeerJS y las tipografías (CDN con versión fija): primero lo guardado y se actualiza de fondo.
// · No se toca: lo que no sea GET, los pedidos por rangos (la música en streaming) ni nada que no sea de estos lugares
//   (por ejemplo la conexión de las salas online, que no es un archivo).
const V = 'comarca-v10';
const SHELL = ['./', './index.html', './isla.html', './nebula.html', './play.html', './manifest.webmanifest', './assets/icons/icon-192.png'];
const CDN = ['cdn.jsdelivr.net', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const put = async (req, res) => { if (res && (res.ok || res.type === 'opaque')) { try { (await caches.open(V)).put(req, res.clone()); } catch { } } return res; };
const networkFirst = async req => {
  try { return await put(req, await fetch(req, { cache: 'no-cache' })); } // no-cache: pregunta siempre al servidor si cambió (así nunca se mezclan versiones)
  catch { return (await caches.match(req)) || (await caches.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? await caches.match('./index.html') : Response.error()); }
};
const cacheFirst = async req => (await caches.match(req)) || put(req, await fetch(req));
const revalidate = async req => {
  const hit = await caches.match(req), fresh = fetch(req).then(res => put(req, res)).catch(() => null);
  return hit || (await fresh) || Response.error();
};

self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || req.headers.has('range')) return;
  if (u.origin === location.origin) e.respondWith(/\/assets\//.test(u.pathname) && !/\/icons\//.test(u.pathname) ? cacheFirst(req) : networkFirst(req));
  else if (CDN.includes(u.hostname)) e.respondWith(u.hostname === 'fonts.googleapis.com' ? revalidate(req) : cacheFirst(req));
});
