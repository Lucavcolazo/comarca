// core/crypto/sra.js — mazo con cartas ocultas sin árbitro (póker mental, cifrado conmutativo SRA) sobre BigInt.
//
// Cada jugador tiene una clave (e, d) módulo un primo seguro p. Cifrar es m^e mod p, y como el orden no importa
// ((m^a)^b = (m^b)^a) cada uno puede poner y sacar su capa cuando quiera:
//   1. Mezcla: el jugador 1 cifra todas las cartas con su clave y las mezcla; el 2 cifra encima y vuelve a mezclar; y así hasta el último.
//      Nadie sabe qué carta es cuál: ni siquiera el que mezcló, porque las demás capas lo tapan.
//   2. Robar la carta de la posición i para el jugador j: todos los demás le quitan su capa; el jugador j le quita la suya y la lee.
//   3. Auditoría final: todos revelan claves y permutaciones; cualquiera repite la mezcla y comprueba que cada uno hizo lo que dijo y
//      que las cartas jugadas son las que de verdad le tocaron (carta no poseída = trampa detectada, con nombre del culpable).
// Las cartas se codifican como residuos cuadráticos: así el símbolo de Legendre no filtra nada sobre qué carta es.
//
// Grupo: primo seguro de 1024 bits (Oakley Group 2, RFC 2409). Alcanza para un juego de mesa entre amigos; para más seguridad,
// pasar otro `p` (por ejemplo `findSafePrime(2048)`), todo lo demás sigue igual.
import { randomBytes } from './commit.js';

export const P_1024 = BigInt('0x' + [
  'FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DD',
  'EF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED',
  'EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE65381FFFFFFFFFFFFFFFF'].join(''));

export const modpow = (b, e, m) => { let r = 1n; b %= m; while (e > 0n) { if (e & 1n) r = (r * b) % m; e >>= 1n; b = (b * b) % m; } return r; };
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
export function modinv(a, m) { let [r0, r1, s0, s1] = [m, a % m, 0n, 1n]; while (r1) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; } if (r0 !== 1n) throw new Error('sin inverso'); return ((s0 % m) + m) % m; }
const bytesToBig = b => BigInt('0x' + Array.from(b, x => x.toString(16).padStart(2, '0')).join('') || '0x0');
/** Entero aleatorio en [0, max) por muestreo con rechazo (sin sesgo). */
export function randBelow(max, rand = randomBytes) {
  const nb = Math.ceil(max.toString(2).length / 8) + 1;
  const lim = (1n << BigInt(nb * 8)) / max * max;
  for (; ;) { const v = bytesToBig(rand(nb)); if (v < lim) return v % max; }
}

/** Prueba de primalidad (Miller-Rabin) para validar el grupo y buscar primos propios. */
export function isProbablePrime(n, rounds = 24) {
  if (n < 2n) return false;
  for (const q of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n]) { if (n === q) return true; if (n % q === 0n) return false; }
  let d = n - 1n, s = 0; while (!(d & 1n)) { d >>= 1n; s++; }
  outer: for (let i = 0; i < rounds; i++) {
    const a = 2n + randBelow(n - 3n); let x = modpow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    for (let r = 1; r < s; r++) { x = (x * x) % n; if (x === n - 1n) continue outer; }
    return false;
  }
  return true;
}
/** Busca un primo seguro p = 2q + 1 (lento: segundos para 512 bits). Para tests o para grupos propios. */
export function findSafePrime(bits = 512) {
  for (; ;) {
    let q = bytesToBig(randomBytes(bits / 8 - 1)) | (1n << BigInt(bits - 2)) | 1n;
    if (q % 3n === 1n) continue; // entonces 2q+1 sería múltiplo de 3
    if (isProbablePrime(q, 8) && isProbablePrime(2n * q + 1n, 24) && isProbablePrime(q, 24)) return 2n * q + 1n;
  }
}

export class SRAKey {
  constructor(p, e, d) { this.p = p; this.e = e; this.d = d; }
  static generate(p = P_1024, rand = randomBytes) {
    for (; ;) { const e = 3n + randBelow(p - 5n, rand); if (gcd(e, p - 1n) === 1n) return new SRAKey(p, e, modinv(e, p - 1n)); }
  }
  enc(m) { return modpow(m, this.e, this.p); }
  dec(c) { return modpow(c, this.d, this.p); }
}

/** Código de la carta i: un residuo cuadrático (i+2)² mod p. Se decodifica con la tabla. */
export const encodeCard = (i, p = P_1024) => (BigInt(i) + 2n) ** 2n % p;
export const decodeTable = (n, p = P_1024) => new Map(Array.from({ length: n }, (_, i) => [encodeCard(i, p), i]));

/** Permutación al azar (Fisher-Yates con rechazo): perm[j] = de qué posición viene lo que queda en j. */
export function randomPerm(n, rand = randomBytes) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Number(randBelow(BigInt(i + 1), rand)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const applyPerm = (deck, perm, key) => perm.map(src => key.enc(deck[src]));

/**
 * Un jugador del mazo. `secret` (clave y permutación) no sale hasta la auditoría. Esta clase es la lógica; el transporte (red)
 * solo tiene que llevar los mazos y las cartas de un jugador al siguiente.
 */
export class DeckPlayer {
  constructor(p = P_1024, rand = randomBytes) { this.p = p; this.rand = rand; this.key = SRAKey.generate(p, rand); this.perms = []; }
  /** Pone su capa y mezcla. Guarda la permutación (para la auditoría). */
  shuffle(deck) { const perm = randomPerm(deck.length, this.rand); this.perms.push(perm); return applyPerm(deck, perm, this.key); }
  /** Quita su capa de una carta que se está sacando. */
  strip(c) { return this.key.dec(c); }
  /** Lo que revela al final para auditar. */
  reveal() { return { e: this.key.e.toString(16), perms: this.perms }; }
}

/**
 * Auditoría de la mezcla. `deck0` son las cartas codificadas, `rounds[i]` = { input, output } del jugador i, y `revealed[i]` = lo que
 * ese jugador reveló. Devuelve { ok } o { ok:false, culprit, why }. También sirve para saber qué carta quedó en cada posición.
 */
export function auditShuffle({ p = P_1024, deck0, rounds, revealed, nCards }) {
  const table = decodeTable(nCards, p); let cur = deck0;
  for (let i = 0; i < rounds.length; i++) {
    if (JSON.stringify(rounds[i].input) !== JSON.stringify(cur.map(String))) return { ok: false, culprit: i, why: 'recibió un mazo distinto del que se publicó' };
    const key = new SRAKey(p, BigInt('0x' + revealed[i].e), 0n), perm = revealed[i].perms[0];
    if (!Array.isArray(perm) || perm.length !== cur.length || new Set(perm).size !== cur.length) return { ok: false, culprit: i, why: 'su permutación no es una permutación' };
    const expect = applyPerm(cur, perm, key).map(String);
    if (JSON.stringify(expect) !== JSON.stringify(rounds[i].output)) return { ok: false, culprit: i, why: 'su mezcla no coincide con la clave y la permutación que reveló' };
    cur = expect.map(BigInt);
  }
  // con todas las claves se abre el mazo final: posición → carta
  const dKeys = revealed.map(r => { const e = BigInt('0x' + r.e); return modinv(e, p - 1n); });
  const cards = cur.map(c => { let m = c; for (const d of dKeys) m = modpow(m, d, p); return table.get(m); });
  if (cards.some(c => c === undefined)) return { ok: false, culprit: -1, why: 'el mazo final no abre a cartas válidas' };
  return { ok: true, cards };
}
