// core/crypto/channel.js — canal privado entre dos jugadores: ECDH P-256 + AES-GCM (WebCrypto).
//
// Sirve para lo que solo puede ver una persona: la carta que le toca de un mazo, la carta que la víctima del bandido le abre al ladrón.
// Aunque todo viaje por el anfitrión (que retransmite), el anfitrión solo ve texto cifrado. Cada mensaje lleva el sentido (de → a) y un
// número de secuencia como datos autenticados: no se puede repetir, reordenar ni redirigir un mensaje a otro jugador.
// Límite: sin una identidad verificada de antemano (claves públicas intercambiadas por la sala), un anfitrión malicioso podría hacerse
// pasar por el otro extremo; por eso cada jugador compara el hash de las claves públicas de la sala (`fingerprint`).
import { sha256Hex } from '../hash.js';

const subtle = () => globalThis.crypto.subtle;
const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
const unhex = h => Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16));
const enc = new TextEncoder(), dec = new TextDecoder();

/** Par de claves de un jugador. La pública (`pub`, hex) se comparte; la privada no sale de acá. */
export async function generateIdentity() {
  const kp = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
  return { priv: kp.privateKey, pub: hex(await subtle().exportKey('raw', kp.publicKey)) };
}
/** Huella corta de todas las claves públicas de la sala: si todos ven la misma, nadie puso una clave falsa. */
export const fingerprint = pubs => sha256Hex(pubs.join('|')).slice(0, 16);

/** Canal entre mi identidad y la clave pública del otro. */
export async function openChannel(myPriv, theirPubHex, { me, them } = {}) {
  const pub = await subtle().importKey('raw', unhex(theirPubHex), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const key = await subtle().deriveKey({ name: 'ECDH', public: pub }, myPriv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  let sent = 0, recv = 0;
  const aad = (from, to, seq) => enc.encode(`comarca/chan|${from}>${to}|${seq}`);
  return {
    /** Cifra un objeto JSON para el otro. */
    async seal(obj) {
      const iv = crypto.getRandomValues(new Uint8Array(12)), seq = sent++;
      const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad(me, them, seq) }, key, enc.encode(JSON.stringify(obj)));
      return { seq, iv: hex(iv), ct: hex(ct) };
    },
    /** Descifra lo que mandó el otro; falla si lo tocaron, si es de otro sentido o si repite/saltea un número. */
    async open(msg) {
      if (msg.seq !== recv) throw new Error('mensaje repetido o fuera de orden');
      const pt = await subtle().decrypt({ name: 'AES-GCM', iv: unhex(msg.iv), additionalData: aad(them, me, msg.seq) }, key, unhex(msg.ct));
      recv++; return JSON.parse(dec.decode(pt));
    },
  };
}
