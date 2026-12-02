// core/boot.js — la pantalla de carga de los juegos. Se importa PRIMERO en cada main.js.
//
// · Cede un instante antes de que se arme el 3D: así el navegador dibuja enseguida la pantalla de carga (#boot, que está en el HTML)
//   en lugar de quedarse en negro mientras arma la escena y compila los shaders.
// · bootDone() la desvanece cuando el juego ya dibujó (cada main.js la llama después del primer cuadro). Por las dudas se va sola a los 8 s.
await new Promise(r => { let done = false; const go = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 150); });

export function bootDone() {
  const el = document.getElementById('boot'); if (!el || el.classList.contains('out')) return;
  el.classList.add('out'); setTimeout(() => el.remove(), 500);
}
setTimeout(bootDone, 8000);
/** Después de que el juego dibujó dos cuadros (el primero compila los shaders): sacar la pantalla de carga. */
export const bootAfterFrames = () => requestAnimationFrame(() => requestAnimationFrame(bootDone));
