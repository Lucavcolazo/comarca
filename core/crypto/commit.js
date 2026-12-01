// core/crypto/commit.js — compromisos (commit) y manos comprometidas.
//
// Un compromiso es un hash que "ata" un valor sin mostrarlo: H(dominio ‖ nonce ‖ valor). Después se revela (valor, nonce) y cualquiera
// comprueba que coincide. Con la mano comprometida carta por carta, el robo del bandido se hace sin mostrar el resto de la mano:
// quien roba sortea un índice con el azar compartido y la víctima abre solo esa carta, por el canal privado (ver channel.js).
import { sha256Hex, canonical, toHex } from '../hash.js';

export const randomBytes = n => crypto.getRandomValues(new Uint8Array(n));
export const randomHex = (n = 32) => toHex(randomBytes(n));

/** Compromiso de un valor JSON. `nonce` es un secreto aleatorio de quien se compromete. */
export const commit = (value, nonce, domain = 'comarca/commit') => sha256Hex(`${domain}|${nonce}|${canonical(value)}`);
export const verifyCommit = (c, value, nonce, domain) => typeof c === 'string' && c === commit(value, nonce, domain);

/**
 * Compromete una mano: un compromiso por carta, con su propio nonce. Los compromisos se publican (en orden mezclado, así el orden
 * no cuenta nada) junto con la cantidad de cartas; las aperturas {card, nonce} las guarda su dueño.
 * @param shuffle función (arreglo) => arreglo mezclado, con un azar que solo conoce el dueño
 */
export function commitHand(cards, shuffle = a => a) {
  const openings = shuffle(cards.map(card => ({ card, nonce: randomHex(16) })));
  return { commitments: openings.map(o => commit(o.card, o.nonce, 'comarca/hand')), openings };
}
/** Comprueba que (card, nonce) abre el compromiso en la posición `index` de la mano publicada. */
export const verifyOpening = (commitments, index, opening) => Number.isInteger(index) && index >= 0 && index < commitments.length && !!opening && verifyCommit(commitments[index], opening.card, opening.nonce, 'comarca/hand');
/** Hash que identifica la mano publicada entera (lo que se firma o se anota para validar después). */
export const handHash = commitments => sha256Hex(canonical(commitments));
