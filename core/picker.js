// core/picker.js — el selector de juego de la pantalla de inicio (Comarca · fichas / La Isla · hexágonos / …).
import { CATALOG } from '../games/catalog.js';

/** Llena el .gamepick de la página: el juego actual resaltado y los demás como links. */
export function renderPicker(currentId, el = document.querySelector('.gamepick')) {
  if (!el) return;
  // al elegir otro juego, la pantalla se funde a negro antes de cambiar (y la página nueva arranca con su pantalla de carga)
  el.onclick = e => { const a = e.target.closest('a[href]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); document.body.classList.add('leaving'); setTimeout(() => { location.href = a.href; }, 200); };
  el.innerHTML = CATALOG.filter(g => !g.hidden).map(g => (g.id === currentId ? `<span>${g.nombre} · ${g.lema}</span>` : `<a href="./${g.page}">${g.nombre} · ${g.lema}</a>`)).join('');
}
