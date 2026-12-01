// core/crypto/shamir.js — reparto de un secreto entre varias personas (Shamir): hacen falta `t` de las `n` partes para recuperarlo.
//
// Para qué: si alguien se va de la partida (o recarga la página) se pierde su cadena de azar (ver chain.js) y sin ella la mesa no
// puede seguir tirando dados con las revelaciones de todos. Antes de empezar, cada jugador reparte su secreto en partes y le da una
// (cifrada, por core/crypto/channel.js) a cada uno de los demás. Si se va, los que quedan juntan sus partes y la cadena vuelve a existir.
// Se compara el resultado con el ancla que esa persona publicó: si no encaja, alguien repartió mal y se sabe quién.
//
// Aritmética sobre el primo de Mersenne 2^521 - 1 (cabe cualquier secreto de hasta 512 bits).
import { randomBytes } from './commit.js';
import { randBelow, modpow } from './sra.js';
import { sha256Hex } from '../hash.js';

export const P = (1n << 521n) - 1n;
const inv = a => modpow(((a % P) + P) % P, P - 2n, P);
const mod = a => ((a % P) + P) % P;
const big = h => BigInt('0x' + (h || '0'));

/** Reparte `secretHex` en `n` partes de las que alcanzan `t` para recuperarlo. Con menos de `t`, no se aprende nada. */
export function split(secretHex, n, t, rand = randomBytes) {
  if (!(Number.isInteger(n) && Number.isInteger(t) && t >= 1 && t <= n && n < 255)) throw new Error('reparto inválido: hace falta 1 ≤ t ≤ n');
  const s = big(secretHex); if (s >= P) throw new Error('el secreto es demasiado grande');
  const coef = [s]; for (let i = 1; i < t; i++) coef.push(randBelow(P, rand));
  return Array.from({ length: n }, (_, i) => {
    const x = BigInt(i + 1); let y = 0n; for (let j = coef.length - 1; j >= 0; j--) y = (y * x + coef[j]) % P; // Horner
    return { x: i + 1, y: y.toString(16) };
  });
}

/** Valor en 0 del polinomio que pasa por `pts` (interpolación de Lagrange). */
function at0(pts) {
  let r = 0n;
  for (let i = 0; i < pts.length; i++) {
    let num = 1n, den = 1n;
    for (let j = 0; j < pts.length; j++) if (i !== j) { num = mod(num * -BigInt(pts[j].x)); den = mod(den * (BigInt(pts[i].x) - BigInt(pts[j].x))); }
    r = mod(r + big(pts[i].y) * num % P * inv(den));
  }
  return r;
}
/** Valor del polinomio que pasa por `pts` en `x`. */
function evalAt(pts, x) {
  let r = 0n;
  for (let i = 0; i < pts.length; i++) {
    let num = 1n, den = 1n;
    for (let j = 0; j < pts.length; j++) if (i !== j) { num = mod(num * (BigInt(x) - BigInt(pts[j].x))); den = mod(den * (BigInt(pts[i].x) - BigInt(pts[j].x))); }
    r = mod(r + big(pts[i].y) * num % P * inv(den));
  }
  return r;
}

/**
 * Recupera el secreto con las partes que haya. Devuelve { ok:true, secret } o { ok:false, why, bad? }.
 * - `t` es el mínimo del reparto; con menos partes no se puede.
 * - Si sobran partes, comprueba que todas estén en el mismo polinomio (si no, `bad` dice cuál sobra).
 * - `check(secretHex)` es la prueba final (por ejemplo, que la cadena recuperada llegue al ancla publicada).
 * - `len` es el largo en hex del secreto original (64 para 32 bytes).
 */
export function recover(shares, t, { check = () => true, len = 64 } = {}) {
  const seen = new Map(); for (const s of shares) if (s && Number.isInteger(s.x) && s.x >= 1 && typeof s.y === 'string' && /^[0-9a-f]+$/.test(s.y) && !seen.has(s.x)) seen.set(s.x, s);
  const pts = [...seen.values()];
  if (pts.length < t) return { ok: false, why: `hacen falta ${t} partes y hay ${pts.length}` };
  const base = pts.slice(0, t), bad = pts.slice(t).filter(p => evalAt(base, p.x) !== big(p.y));
  if (bad.length) return { ok: false, why: 'las partes no están en el mismo reparto', bad: bad.map(p => p.x) };
  const v = at0(base); if (v >= 1n << BigInt(len * 4)) return { ok: false, why: 'el secreto recuperado no tiene el tamaño esperado' };
  const secret = v.toString(16).padStart(len, '0');
  return check(secret) ? { ok: true, secret } : { ok: false, why: 'el secreto recuperado no encaja con lo que se había publicado' };
}

/** Compromiso con una parte: el que reparte publica esto para cada una; sirve para saber, al juntarlas, si alguien puso una parte falsa. */
export const commitShare = (owner, holder, share) => sha256Hex(`comarca/share|${owner}|${holder}|${share.x}|${share.y}`);
