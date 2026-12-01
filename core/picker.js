// core/picker.js — el selector de juego de la pantalla de inicio (Comarca · fichas / La Isla · hexágonos / …).
import { CATALOG } from '../games/catalog.js';

/** Llena el .gamepick de la página: el juego actual resaltado y los demás como links. */
export function renderPicker(currentId, el = document.querySelector('.gamepick')) {
  if (!el) return;
  el.innerHTML = CATALOG.filter(g => !g.hidden).map(g => (g.id === currentId ? `<span>${g.nombre} · ${g.lema}</span>` : `<a href="./${g.page}">${g.nombre} · ${g.lema}</a>`)).join('');
}
