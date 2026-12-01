// core/rng.js — de dónde sale el azar.
//
// Las reglas no guardan ninguna semilla en el estado: reciben un `rng` como parámetro y lo único que le piden
// es `rng.int(n)` (un entero entre 0 y n-1). De dónde sale lo decide quien llama:
//   · en los tests, un generador sembrado (`createRng`) o uno con guion (`scripted`);
//   · en una partida local, el generador de siempre (`defaultRng`);
//   · en la Fase 4, el azar compartido entre todos los jugadores.
// Todo lo demás (mezclar, elegir, robar) se arma encima de `int`, así el registro de una partida
// solo tiene que anotar los enteros que salieron.

/** Semilla de 32 bits que no se puede adivinar (WebCrypto si hay; si no, lo mejor que haya). */
export function randomSeed() {
  try { return crypto.getRandomValues(new Uint32Array(1))[0] | 0; } catch { return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) | 0; }
}

/** Generador sembrado y repetible (mulberry32). */
export function createRng(seed = randomSeed()) {
  let a = seed | 0;
  const next = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { int(n) { if (!(n >= 1)) throw new Error('rng.int necesita n >= 1, llegó ' + n); return Math.floor(next() * n); } };
}

let shared = null;
/** El generador de siempre, para cuando nadie pasa uno. Se crea la primera vez que hace falta. */
export function defaultRng() { return (shared ||= createRng()); }

/** Mezcla `a` en el lugar (Fisher-Yates) y lo devuelve. */
export function shuffle(rng, a) {
  for (let i = a.length - 1; i > 0; i--) { const j = rng.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** Un elemento al azar (sin sacarlo). */
export const pick = (rng, a) => a[rng.int(a.length)];
/** Saca un elemento al azar de `a` (robar de un mazo que no está ordenado) y lo devuelve. */
export function draw(rng, a) { return a.splice(rng.int(a.length), 1)[0]; }

/** Envuelve un generador y anota cada entero que sale. Sirve para armar el registro de una partida. */
export function recorder(rng) {
  const trace = [];
  return { trace, int(n) { const v = rng.int(n); trace.push(v); return v; } };
}
/** Devuelve, en orden, los enteros de un registro. Si las reglas piden otra cosa que lo anotado, falla. */
export function replayer(trace) {
  let i = 0;
  return {
    int(n) {
      if (i >= trace.length) throw new Error('el registro se quedó sin azar: las reglas piden más de lo anotado');
      const v = trace[i++];
      if (!(v >= 0 && v < n)) throw new Error(`el registro dice ${v} pero las reglas piden un número entre 0 y ${n - 1}`);
      return v;
    },
    /** Verifica que se hayan usado todos los enteros anotados. */
    finish() { if (i !== trace.length) throw new Error(`sobró azar en el registro (${trace.length - i} números sin usar)`); },
  };
}
/** Generador con guion para tests: `scripted([1, 4])` devuelve 1 y después 4; cuando se acaba sigue con `rest`. */
export function scripted(values, rest = createRng(12345)) {
  let i = 0;
  return {
    int(n) {
      if (i < values.length) { const v = values[i++]; if (!(v >= 0 && v < n)) throw new Error(`guion: ${v} no está entre 0 y ${n - 1}`); return v; }
      return rest.int(n);
    },
  };
}
/** Atajo para los dados: la tirada [a, b] de dos dados (a y b entre 1 y 6). */
export const dice = (a, b) => scripted(b == null ? [a - 1] : [a - 1, b - 1]);
