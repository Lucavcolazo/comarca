// core/crypto/mental.js — mazo de cartas ocultas que nadie puede ver, ni siquiera quien lleva la partida (póker mental, SRA en dos pasadas).
//
// Cada persona de la sala pone capas de cifrado conmutativo (m^e mod p, con p un primo seguro: el orden de las capas no importa).
//   Pasada 1 (mezclar): cada una, en orden, cifra todas las cartas con su clave de mezcla y las mezcla. Nadie sabe qué carta quedó dónde.
//   Pasada 2 (candados): cada una, en orden, saca su capa de mezcla y le pone a cada posición j un candado propio K(j).
// Para darle la carta de la posición j a alguien, cada una de las demás le pasa (por su canal privado) la llave de SU candado de j:
// con todas las llaves, solo esa persona abre la carta. Una llave sirve para una sola posición, así que pedir llaves de más no
// destapa el mazo. Para jugar la carta, su dueño muestra las llaves de esa posición: cualquiera comprueba qué carta era.
//
// Todas las claves salen del secreto de la cadena de cada persona (core/crypto/chain.js), que ya está repartido en partes de Shamir
// (core/crypto/shamir.js): si alguien se va, los demás recuperan su secreto y con él sus llaves, y la mesa sigue.
// Al terminar, todos muestran su secreto y cualquiera repite las dos pasadas y comprueba cada carta que se jugó (auditDeck).
import { P_1024, modpow, modinv, encodeCard } from './sra.js';
import { sha256Hex } from '../hash.js';

export const P = P_1024;
const PM1 = P - 1n;
const toH = x => x.toString(16), fromH = h => BigInt('0x' + h);
const isHex = h => typeof h === 'string' && /^[0-9a-f]{1,300}$/.test(h);
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };

/** Un número grande que sale del secreto de una persona (y de una etiqueta): mismo secreto, mismo número. */
function big(seed, label) {
  let h = ''; for (let k = 0; h.length < 280; k++) h += sha256Hex(`comarca/mental|${seed}|${label}|${k}`);
  return BigInt('0x' + h.slice(0, 280));
}
const keyCache = new Map();
/** Clave SRA { e, d } (e·d ≡ 1 mod p−1) derivada del secreto con una etiqueta. */
function keyFor(seed, label) {
  const ck = seed + '|' + label; if (keyCache.has(ck)) return keyCache.get(ck);
  for (let t = 0; ; t++) {
    const e = big(seed, label + '#' + t) % PM1;
    if (e > 2n && gcd(e, PM1) === 1n) { const k = { e, d: modinv(e, PM1) }; if (keyCache.size > 5000) keyCache.clear(); keyCache.set(ck, k); return k; }
  }
}
const shuffleKey = seed => keyFor(seed, 'mezcla');
const lockKey = (seed, j) => keyFor(seed, 'candado/' + j);
/** Permutación que usa una persona para mezclar (sale de su secreto). perm[j] = de qué posición viene lo que queda en j. */
export function permOf(seed, n) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Number(big(seed, 'perm/' + i) % BigInt(i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** El mazo de partida: la carta i (de 0 a n−1) codificada. Qué carta es cada i lo dice el juego (por ejemplo: 0–13 caballeros). */
export const initialDeck = n => Array.from({ length: n }, (_, i) => toH(encodeCard(i, P)));
const tables = new Map();
const table = n => { if (!tables.has(n)) tables.set(n, new Map(Array.from({ length: n }, (_, i) => [encodeCard(i, P), i]))); return tables.get(n); };

/** Pasada 1 de la persona con `seed`: cifra todo con su clave de mezcla y mezcla. */
export function pass1(seed, deck) {
  const { e } = shuffleKey(seed), perm = permOf(seed, deck.length), d = deck.map(fromH);
  return perm.map(src => toH(modpow(d[src], e, P)));
}
/** Pasada 2: saca su capa de mezcla y le pone a cada posición su candado. */
export function pass2(seed, deck) {
  const { d: ds } = shuffleKey(seed);
  return deck.map((h, j) => toH(modpow(fromH(h), (ds * lockKey(seed, j).e) % PM1, P)));
}
/** La llave del candado de la posición j de la persona con `seed` (la que se le pasa a quien recibe esa carta). */
export const lockOpener = (seed, j) => toH(lockKey(seed, j).d);
/** Abre la posición j con las llaves de todos. Devuelve el número de carta (0..n−1) o −1 si alguna llave está mal. */
export function openCard(deck, j, keys, n = deck.length) {
  if (!Array.isArray(keys) || !keys.every(isHex) || !isHex(deck[j])) return -1;
  let x = 1n; for (const k of keys) x = (x * fromH(k)) % PM1;
  return table(n).get(modpow(fromH(deck[j]), x, P)) ?? -1;
}
/** ¿Es un mazo bien formado (n números en el rango)? */
export const validDeck = (deck, n) => Array.isArray(deck) && deck.length === n && deck.every(h => isHex(h) && fromH(h) > 1n && fromH(h) < P);

/**
 * Auditoría del mazo con los secretos de todos (al terminar). `passes.p1[i]` / `passes.p2[i]` = el mazo después de la pasada de la
 * i-ésima persona (en `order`). Devuelve { ok, cards } (cards[j] = número de carta de la posición j) o { ok:false, culprit, why }.
 */
export function auditDeck({ n, order, seeds, passes, deck }) {
  let cur = initialDeck(n);
  for (const [name, fn, list] of [['mezcla', pass1, passes?.p1], ['candados', pass2, passes?.p2]]) {
    if (!Array.isArray(list) || list.length !== order.length) return { ok: false, why: `faltan pasos de ${name}` };
    for (let i = 0; i < order.length; i++) {
      const s = order[i]; if (typeof seeds[s] !== 'string') return { ok: false, culprit: s, why: 'no mostró su secreto' };
      const out = fn(seeds[s], cur);
      if (JSON.stringify(out) !== JSON.stringify(list[i])) return { ok: false, culprit: s, why: `su paso de ${name} no es el que sale de su secreto` };
      cur = out;
    }
  }
  if (JSON.stringify(cur) !== JSON.stringify(deck)) return { ok: false, why: 'el mazo que se usó no es el que salió de las dos pasadas' };
  const cards = deck.map((_, j) => openCard(deck, j, order.map(s => lockOpener(seeds[s], j)), n));
  if (cards.some(c => c < 0) || new Set(cards).size !== n) return { ok: false, why: 'el mazo no abre a las cartas de partida' };
  return { ok: true, cards };
}
