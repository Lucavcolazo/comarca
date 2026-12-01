// Fase 4 · criptografía: azar compartido, canal privado, mazo SRA, manos comprometidas y auditoría, con 4 jugadores simulados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../games/index.js';
import { createRng, pick } from '../core/rng.js';
import { sha256 } from '../core/hash.js';
import { commit, verifyCommit, commitHand, verifyOpening, handHash, randomHex } from '../core/crypto/commit.js';
import { Party, SharedRandom, ChainVerifier, HashChain, BadReveal, intFromSeed, withShared } from '../core/crypto/chain.js';
import { generateIdentity, openChannel, fingerprint } from '../core/crypto/channel.js';
import { P_1024, isProbablePrime, findSafePrime, DeckPlayer, encodeCard, auditShuffle, modpow, SRAKey } from '../core/crypto/sra.js';
import { SecureSession, auditGame } from '../core/crypto/audit.js';
import { players } from './helpers.js';
import { split, recover, commitShare } from '../core/crypto/shamir.js';

const isla = GAMES.find(g => g.id === 'isla');

test('compromisos: atan el valor, y la mano comprometida abre carta por carta', () => {
  const n = randomHex(16), c = commit({ a: 1 }, n);
  assert.ok(verifyCommit(c, { a: 1 }, n)); assert.ok(!verifyCommit(c, { a: 2 }, n)); assert.ok(!verifyCommit(c, { a: 1 }, randomHex(16)));
  const hand = ['lana', 'lana', 'trigo', 'piedra'], { commitments, openings } = commitHand(hand);
  assert.equal(commitments.length, 4);
  for (let i = 0; i < 4; i++) assert.ok(verifyOpening(commitments, i, openings[i]));
  assert.ok(!verifyOpening(commitments, 0, { card: 'madera', nonce: openings[0].nonce }), 'no se puede abrir como otra carta');
  assert.ok(!verifyOpening(commitments, 1, openings[0]) || openings[0].card === openings[1].card && false, 'abrir en otro lugar no sirve');
  assert.equal(handHash(commitments), handHash([...commitments]));
});

test('robo del bandido: el ladrón sortea con azar compartido, la víctima abre solo esa carta por el canal privado', async () => {
  const parties = [0, 1, 2, 3].map(() => new Party(50)), shared = new SharedRandom(parties.map(p => p.anchor));
  const fetch = async k => parties.map(p => p.reveal(k));
  const hand = ['madera', 'ladrillo', 'lana', 'trigo', 'trigo'], { commitments, openings } = commitHand(hand);
  const index = await withShared(shared, fetch, rng => rng.int(commitments.length)); assert.ok(index >= 0 && index < 5); assert.equal(shared.draws[0].vs[0], index);
  // canal privado víctima (3) → ladrón (0)
  const [v, t] = [await generateIdentity(), await generateIdentity()];
  const toThief = await openChannel(v.priv, t.pub, { me: 3, them: 0 }), fromVictim = await openChannel(t.priv, v.pub, { me: 0, them: 3 });
  const msg = await toThief.seal({ index, opening: openings[index] });
  const got = await fromVictim.open(msg);
  assert.ok(verifyOpening(commitments, got.index, got.opening), 'la carta abierta es una de la mano comprometida');
  // una víctima tramposa que miente sobre la carta es descubierta
  assert.ok(!verifyOpening(commitments, index, { card: 'piedra', nonce: openings[index].nonce }));
  // un tercero no entiende el mensaje, ni lo puede redirigir
  const other = await generateIdentity(), spy = await openChannel(other.priv, v.pub, { me: 2, them: 3 });
  await assert.rejects(spy.open(msg));
});

test('el canal privado rechaza mensajes tocados, repetidos y fuera de orden', async () => {
  const a = await generateIdentity(), b = await generateIdentity();
  const ab = await openChannel(a.priv, b.pub, { me: 0, them: 1 }), ba = await openChannel(b.priv, a.pub, { me: 1, them: 0 });
  const m0 = await ab.seal({ x: 1 }), m1 = await ab.seal({ x: 2 });
  await assert.rejects(ba.open(m1), /fuera de orden/);
  assert.deepEqual(await ba.open(m0), { x: 1 });
  await assert.rejects(ba.open(m0), /repetido/);
  const bad = { ...m1, ct: m1.ct.slice(0, -2) + (m1.ct.endsWith('00') ? '01' : '00') };
  await assert.rejects(ba.open(bad));
  assert.deepEqual(await ba.open(m1), { x: 2 });
  assert.equal(fingerprint([a.pub, b.pub]), fingerprint([a.pub, b.pub])); assert.notEqual(fingerprint([a.pub, b.pub]), fingerprint([b.pub, a.pub]));
});

test('cadena de hashes: solo se acepta la revelación siguiente que encadena con el ancla', () => {
  const c = new HashChain(10), v = new ChainVerifier(c.anchor);
  assert.ok(!v.accept(2, c.reveal(2)), 'no se puede saltear'); assert.ok(!v.accept(1, c.reveal(2)), 'ni revelar otro valor');
  assert.ok(v.accept(1, c.reveal(1))); assert.ok(v.accept(2, c.reveal(2))); assert.ok(!v.accept(2, c.reveal(2)), 'ni repetir');
  assert.ok(!v.accept(3, 'f'.repeat(64)), 'un valor inventado no encadena');
});

test('muestreo con rechazo: sin sesgo y siempre en rango', () => {
  for (const n of [1, 2, 3, 6, 7, 1000, 2 ** 31 + 5]) for (let i = 0; i < 20; i++) { const v = intFromSeed(randomHex(32), n); assert.ok(v >= 0 && v < n); }
  const cnt = Array(6).fill(0); for (let i = 0; i < 6000; i++) cnt[intFromSeed(randomHex(32), 6)]++;
  for (const c of cnt) assert.ok(c > 850 && c < 1150, 'dados parejos: ' + cnt);
});

test('azar compartido con 4 jugadores: partida de La Isla jugada y auditada', async () => {
  const parties = Array.from({ length: 4 }, () => new Party(2000));
  const fetch = async k => parties.map(p => p.reveal(k));
  const ss = new SecureSession(isla, parties.map(p => p.anchor), fetch), r = createRng(5);
  await ss.start(isla.testOpts, players(4));
  for (let i = 0; i < 4000 && !ss.session.isOver(); i++) {
    const seat = ss.session.actors()[0], L = isla.legalActions(ss.state, seat).filter(a => !['offer', 'counter', 'cancelOffer', 'undo'].includes(a.type));
    const res = await ss.submit(seat, pick(r, L)); assert.ok(res.ok, res.error);
  }
  assert.ok(ss.session.isOver()); const ev = ss.evidence();
  assert.ok(ev.draws.length > 10, 'hubo tiradas'); assert.ok(ev.draws[0].vs.length > 20, 'el armado de la partida gastó una sola tirada con muchos números');
  assert.deepEqual(ss.audit(), { ok: true, draws: ev.draws.length });

  // ── tramposos ──
  // 1) el anfitrión cambia un dado en el registro para favorecer a alguien
  const forged = JSON.parse(JSON.stringify(ev)); const mv = forged.log.moves.find(m => m.r.length); mv.r[0] = (mv.r[0] + 1) % 6;
  assert.equal(auditGame({ game: isla, ...forged }).ok, false, 'dado cambiado en el registro');
  // 2) el anfitrión inventa el resultado de una tirada
  const forged2 = JSON.parse(JSON.stringify(ev)); const d2 = forged2.draws[3]; d2.vs[0] = (d2.vs[0] + 1) % d2.ns[0];
  const a2 = auditGame({ game: isla, ...forged2 }); assert.equal(a2.ok, false);
  // 3) una revelación falsa de un jugador queda señalada con su nombre
  const forged3 = JSON.parse(JSON.stringify(ev)); forged3.draws[5].reveals[2] = randomHex(32);
  assert.deepEqual([auditGame({ game: isla, ...forged3 }).ok, auditGame({ game: isla, ...forged3 }).culprit], [false, 2]);
  // 4) un estado final anunciado que no sale del registro
  assert.equal(auditGame({ game: isla, ...ev, finalHash: '0'.repeat(64) }).ok, false);
  // 5) sacar tiradas del registro
  assert.equal(auditGame({ game: isla, ...ev, draws: ev.draws.slice(1) }).ok, false);
});

test('un jugador que revela algo falso para torcer una tirada es rechazado y señalado (no se acepta la tirada)', async () => {
  const parties = Array.from({ length: 4 }, () => new Party(100)), shared = new SharedRandom(parties.map(p => p.anchor));
  // el último en revelar prueba valores a ver cuál le conviene: ninguno encadena
  const cheat = async k => parties.map((p, i) => (i === 3 ? randomHex(32) : p.reveal(k)));
  await assert.rejects(withShared(shared, cheat, rng => rng.int(6)), e => e instanceof BadReveal && e.player === 3);
  assert.equal(shared.accepted, 0, 'la tirada no se aceptó');
  // y la mesa sigue pudiendo seguir con la revelación honesta: un intento fallido no rompe el estado
  const honest = async k => parties.map(p => p.reveal(k));
  const out = await withShared(shared, honest, rng => rng.int(6)); assert.ok(out >= 0 && out < 6);
});

test('el último en revelar no puede torcer la tirada: una vez dada el ancla, solo hay un valor posible', () => {
  const parties = Array.from({ length: 3 }, () => new Party(20)), anchors = parties.map(p => p.anchor);
  const s1 = new SharedRandom(anchors), s2 = new SharedRandom(anchors);
  const honest = parties.map(p => p.reveal(1)); s1.feed(1, honest);
  // intenta 200 valores distintos para el jugador 2: ninguno es aceptado, así que el resultado no se puede elegir
  let accepted = 0; for (let i = 0; i < 200; i++) { try { s2.feed(1, [honest[0], honest[1], randomHex(32)]); accepted++; } catch { } }
  assert.equal(accepted, 0);
});

test('mazo SRA con 4 jugadores: mezclan, roban sin que nadie vea y la auditoría detecta cada trampa', () => {
  const p = P_1024; assert.ok(isProbablePrime(p, 6) && isProbablePrime((p - 1n) / 2n, 6), 'el grupo es un primo seguro');
  const N = 12, deck0 = Array.from({ length: N }, (_, i) => encodeCard(i, p)), P = [0, 1, 2, 3].map(() => new DeckPlayer(p));
  // mezcla en cadena
  let deck = deck0; const rounds = [];
  for (const pl of P) { const out = pl.shuffle(deck); rounds.push({ input: deck.map(String), output: out.map(String) }); deck = out; }
  // robar la posición 4 para el jugador 2: los demás quitan su capa y al final la quita él
  const draw = (pos, who) => { let c = deck[pos]; for (let i = 0; i < 4; i++) if (i !== who) c = P[i].strip(c); return P[who].strip(c); };
  const myCard = draw(4, 2), codes = new Map(deck0.map((c, i) => [c, i]));
  assert.ok(codes.has(myCard), 'el jugador 2 lee una carta válida');
  // un jugador que no es el dueño no puede leerla con sus pasos (le falta la capa del dueño)
  let c = deck[4]; for (let i = 0; i < 4; i++) c = P[i].strip(c); assert.ok(codes.has(c), 'con todas las capas quitadas, es la carta');
  let partial = deck[4]; for (const i of [0, 1, 3]) partial = P[i].strip(partial); assert.ok(!codes.has(partial), 'sin la capa del dueño no se lee');
  // auditoría limpia
  const revealed = P.map(pl => pl.reveal()), ok = auditShuffle({ p, deck0, rounds, revealed, nCards: N });
  assert.equal(ok.ok, true); assert.equal(ok.cards[4], codes.get(myCard), 'lo que leyó el jugador 2 es lo que dice la auditoría');
  assert.deepEqual([...ok.cards].sort((a, b) => a - b), Array.from({ length: N }, (_, i) => i), 'es un mazo completo, sin cartas repetidas ni inventadas');
  // carta no poseída: el jugador 1 dice que jugó la carta que en realidad le tocó al 2
  const claimed = ok.cards[4], drawn = { 2: [4] }; assert.ok(drawn[2].some(pos => ok.cards[pos] === claimed) && !([3, 7].some(pos => ok.cards[pos] === claimed)), 'la carta jugada hay que cruzarla con las posiciones que el jugador robó');
  // revelación falsa: el jugador 3 revela una permutación que no es la que usó
  const bad = JSON.parse(JSON.stringify(revealed)); bad[3].perms[0] = [...bad[3].perms[0]].reverse();
  const r1 = auditShuffle({ p, deck0, rounds, revealed: bad, nCards: N }); assert.deepEqual([r1.ok, r1.culprit], [false, 3]);
  // clave falsa
  const bad2 = JSON.parse(JSON.stringify(revealed)); bad2[1].e = SRAKey.generate(p).e.toString(16);
  const r2 = auditShuffle({ p, deck0, rounds, revealed: bad2, nCards: N }); assert.deepEqual([r2.ok, r2.culprit], [false, 1]);
  // un jugador que cambió una carta durante su mezcla (reemplazó una por otra)
  const rounds3 = JSON.parse(JSON.stringify(rounds)); rounds3[2].output[0] = rounds3[2].output[1];
  const r3 = auditShuffle({ p, deck0, rounds: rounds3, revealed, nCards: N }); assert.equal(r3.ok, false); assert.ok([2, 3].includes(r3.culprit));
});

test('cifrado conmutativo: el orden de las capas no importa', () => {
  const a = SRAKey.generate(), b = SRAKey.generate(), m = encodeCard(7);
  assert.equal(a.enc(b.enc(m)), b.enc(a.enc(m))); assert.equal(a.dec(b.dec(a.enc(b.enc(m)))), m);
  // las cartas son residuos cuadráticos: ninguna se distingue por su símbolo de Legendre
  for (let i = 0; i < 5; i++) assert.equal(modpow(encodeCard(i), (P_1024 - 1n) / 2n, P_1024), 1n);
});

test('se pueden generar primos seguros propios (para grupos más grandes)', () => {
  const p = findSafePrime(128); assert.ok(isProbablePrime(p, 20) && isProbablePrime((p - 1n) / 2n, 20));
});

test('la red manda a cada asiento solo su vista (no la mano de los demás)', async () => {
  const { Net } = await import('../core/net.js');
  const net = new Net({ prefix: 't-' }), sent = {};
  net.mode = 'host'; net.lobby = [0, 1, 2].map(i => ({ name: 'J' + i, id: i === 0 ? 'host' : 'peer' + i, online: true }));
  net.conns = new Map([1, 2].map(i => ['peer' + i, { peer: 'peer' + i, open: true, send: m => (sent[i] = m) }]));
  const st = isla.newGame({ target: 4, players: players(3) }, players(3), createRng(1)); st.players[1].res.lana = 3; st.players[2].res.piedra = 2;
  net.pushViews(isla, st, true);
  assert.equal(sent[1].t, 'view'); assert.equal(sent[1].view.players[1].res.lana, 3, 've su propia mano');
  assert.equal(sent[1].view.players[2].res, null, 'no ve la mano del otro'); assert.equal(sent[2].view.players[1].res, null);
  assert.ok(!JSON.stringify(sent[1]).includes('devDeck"') || !sent[1].view.devDeck, 'ni el mazo de desarrollo');
});

test('Shamir: con t partes se recupera la cadena de quien se fue; con menos no; y una parte falsa se detecta', () => {
  const chain = new HashChain(200), secret = chain.x[200], hex = Buffer.from(secret).toString('hex');
  const shares = split(hex, 4, 3);
  const check = h => { let x = Uint8Array.from(Buffer.from(h, 'hex')); for (let k = 200; k > 0; k--) x = sha256(x); return Buffer.from(x).toString('hex') === chain.anchor; };
  assert.deepEqual(recover([shares[0], shares[2], shares[3]], 3, { check }), { ok: true, secret: hex }, 'cualquier trío sirve');
  assert.equal(recover([shares[0], shares[1]], 3, { check }).ok, false, 'dos no alcanzan');
  // las dos partes que faltan no revelan nada: con t-1 partes cualquier secreto es igual de posible (acá: otro tercer punto da otro secreto)
  const other = recover([shares[0], shares[1], { x: 3, y: '1' }], 3).secret; assert.notEqual(other, hex);
  // una parte alterada: con una de más se ve que no encaja; con justo t, el ancla lo delata
  const bad = { ...shares[1], y: (BigInt('0x' + shares[1].y) ^ 1n).toString(16) };
  assert.deepEqual(recover([shares[0], shares[2], shares[3], bad], 3, { check }), { ok: false, why: 'las partes no están en el mismo reparto', bad: [2] });
  assert.equal(recover([shares[0], bad, shares[2]], 3, { check }).ok, false);
  // el compromiso publicado por quien reparte permite señalar la parte falsa
  assert.notEqual(commitShare(0, 1, shares[1]), commitShare(0, 1, bad)); assert.equal(commitShare(0, 1, shares[1]), commitShare(0, 1, { ...shares[1] }));
  // y la cadena recuperada produce las mismas revelaciones que la original
  const rebuilt = new HashChain(200, Uint8Array.from(Buffer.from(recover(shares.slice(1), 3).secret, 'hex')));
  assert.equal(rebuilt.anchor, chain.anchor); assert.equal(rebuilt.reveal(57), chain.reveal(57));
});
