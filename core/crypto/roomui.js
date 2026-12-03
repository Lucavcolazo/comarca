// core/crypto/roomui.js — cómo se le cuenta al jugador lo que pasa con el azar compartido: una insignia en la barra y avisos.
// Lo comparten Comarca y La Isla: cada uno pasa su `toast` y el lugar donde va la insignia.

/** Devuelve la función `say` que espera SecureRoom. `mount()` devuelve el elemento donde va la insignia (o null). */
export function createSecureUI({ toast, mount }) {
  let badge = null;
  const show = (text, title, warn = false) => {
    if (!badge) {
      const host = mount?.(); if (!host) return;
      host.insertAdjacentHTML('afterbegin', '<span id="secBadge" style="font-size:12px;padding:3px 9px;border-radius:99px;border:1px solid rgba(233,216,176,.25);margin-right:8px;white-space:nowrap;cursor:help"></span>');
      badge = host.querySelector('#secBadge');
    }
    badge.textContent = text; badge.title = title; badge.style.color = warn ? '#ffb4a8' : '#9fe0b2'; badge.style.borderColor = warn ? '#c8372d' : 'rgba(159,224,178,.4)';
  };
  return e => {
    if (e.k === 'ready') {
      show('🔒 Azar compartido', `Los dados y los mazos salen de lo que revela cada jugador, no del anfitrión.\nHuella de la mesa: ${e.fp}\nSi todos ven la misma huella, nadie puso una clave falsa.\n${e.recovery ? 'Con respaldo: si alguien se va, los demás recuperan su parte.' : 'Sin respaldo: si alguien se va, el azar deja de ser compartido.'}`);
      toast(`🔒 Azar compartido: los dados salen de lo que revela cada jugador · huella ${e.fp.slice(0, 8)}`, '#2e9d58');
    } else if (e.k === 'recovered') toast(`🔁 ${e.name} se desconectó: los demás juntaron sus partes y la partida sigue con azar verificable`, '#c9a227');
    else if (e.k === 'degraded') { show('⚠ Azar sin verificar', e.why, true); toast(`⚠ ${e.why}. La partida sigue, pero el azar ya no es compartido.`, '#c9a227'); }
    else if (e.k === 'bad') { show('⚠ Azar sospechoso', e.why, true); toast(`⚠ ${e.why}`, '#c8372d'); }
    else if (e.k === 'nodeck') toast(`⚠ No se pudo armar el mazo oculto (${e.why}): se juega sin cartas secretas`, '#c9a227');
    else if (e.k === 'deckaudit') { if (e.ok) toast('✔ El mazo oculto se verificó: cada carta era la que había', '#2e9d58'); else { show('✘ Falló la auditoría del mazo', e.why, true); toast(`✘ El mazo oculto no cierra: ${e.why}`, '#c8372d'); } }
    else if (e.k === 'audit') {
      if (e.ok) { show('✔ Partida verificada', `${e.rounds} tiradas comprobadas con las revelaciones de todos${e.partial ? ' (hasta que se fue alguien)' : ''}.`); toast(`✔ Partida verificada: ${e.rounds} tiradas y el resultado coinciden con lo que revelaron todos${e.partial ? ' (hasta que se fue alguien)' : ''}`, '#2e9d58'); }
      else { show('✘ Falló la auditoría', e.why, true); toast(`✘ La auditoría encontró un problema: ${e.why}`, '#c8372d'); }
    }
  };
}
