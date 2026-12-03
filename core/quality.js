// core/quality.js — calidad adaptable (la resolución del 3D) según lo que de verdad cuesta dibujar cada cuadro.
//
// Antes se miraba cada cuánto llegaba un cuadro: con una pantalla o un navegador que limita a 30 cuadros por segundo (o un celular
// en ahorro de energía) parecía que la compu no daba abasto y se bajaba la resolución sin necesidad. Ahora se mide el trabajo de
// cada cuadro (actualizar + dibujar, del comienzo del cuadro hasta después de render): si una GPU no da abasto, se nota ahí también,
// porque el navegador frena los pedidos de dibujo hasta que la GPU se pone al día.
// Uso: Q.begin() al empezar el cuadro y Q.end(dt) después de dibujar (dt en segundos).
export function createQuality({ min = 1, max = Math.min(globalThis.devicePixelRatio || 1, 2), start = max, onChange = () => { }, slowMs = 18, fastMs = 7 } = {}) {
  let dpr = start, work = 0, time = 0, n = 0, t0 = 0;
  return {
    get dpr() { return dpr; },
    begin() { t0 = performance.now(); },
    end(dt) {
      if (typeof document !== 'undefined' && document.hidden) { t0 = 0; return; }
      if (t0) { work += performance.now() - t0; time += dt; n++; t0 = 0; }
      if (time < 2 || !n) return;
      const ms = work / n; work = time = n = 0;
      // baja si cada cuadro cuesta más de ~18 ms (no llegaría a 55 por segundo); sube si sobra mucho margen
      const next = ms > slowMs ? Math.max(min, dpr - 0.25) : ms < fastMs ? Math.min(max, dpr + 0.25) : dpr;
      if (next !== dpr) { dpr = next; onChange(dpr); }
    },
  };
}
