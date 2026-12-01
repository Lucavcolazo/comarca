// core/pwa.js — instalar el juego como app: registra el service worker (sw.js) y, si el navegador lo permite, muestra "Instalar".
// En iPhone/iPad no existe el aviso de instalación: se explica el camino a mano (Compartir → Añadir a pantalla de inicio).
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  addEventListener('load', () => navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => { }));
}

const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const bar = () => {
  let el = document.getElementById('pwaBar');
  if (el) return el;
  const anchor = document.querySelector('.gamepick'); if (!anchor) return null;
  el = document.createElement('div'); el.id = 'pwaBar'; el.style.cssText = 'text-align:center;margin:8px 0 0;font-size:13px;color:#b8a98a';
  anchor.insertAdjacentElement('afterend', el); return el;
};

let deferred = null;
addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); deferred = e;
  const el = bar(); if (!el || standalone()) return;
  el.innerHTML = '<button type="button" id="pwaInstall" style="font:inherit;color:inherit;background:rgba(255,255,255,.06);border:1px solid rgba(233,216,176,.2);border-radius:10px;padding:6px 12px;cursor:pointer">📲 Instalar como app</button>';
  el.querySelector('button').onclick = async () => { deferred.prompt(); await deferred.userChoice.catch(() => { }); deferred = null; el.innerHTML = ''; };
});
addEventListener('appinstalled', () => { document.getElementById('pwaBar')?.replaceChildren(); });
addEventListener('DOMContentLoaded', () => {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && !standalone()) { const el = bar(); if (el) el.textContent = 'Para instalarla: Compartir → Añadir a pantalla de inicio'; }
});
