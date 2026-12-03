// games/isla/main.js — "La Isla": la partida, el HUD, los clics y el juego online. El 3D está en world.js.
import { bootAfterFrames } from '../../core/boot.js'; // primero: deja dibujar la pantalla de carga antes de armar el 3D
import * as R from './rules.js?v=3';
import * as TB from './table.js?v=3';
import * as H from './help.js?v=3';
import * as W from './world.js?v=4';
import * as D from './dice.js?v=3';
import { Net } from '../../core/net.js?v=1';
import { renderPicker } from '../../core/picker.js?v=1';
import { recordGameEnd, mountStatsButton } from '../../core/statsui.js?v=2';
import { levelSelect, decorateRoom, roomBotClick, createSeatBots, startBots, saveUltraMs, ultraTimeHTML } from '../../core/ai/ui.js?v=2';
import { createAudio } from '../../core/audio.js?v=1';
import { SecureRoom } from '../../core/crypto/room.js?v=1';
import { createSecureUI } from '../../core/crypto/roomui.js?v=1';
import islaGame from './index.js';
import { askConfirm } from '../../core/dialog.js';
const { THREE, camera, controls, seats, hands, hall } = W;

const $ = s => document.querySelector(s);
renderPicker('isla'); mountStatsButton('isla');
// al terminar la partida cada compu guarda su resultado (la misma partida nunca cuenta dos veces: ver core/storage.js)
async function saveStats() { const { default: game } = await import('./index.js'); recordGameEnd(game, state, { opts: state.opts ?? {}, bots: seatBots.realBots(state.players.length), durationS: state.endedAt && state.startedAt ? (state.endedAt - state.startedAt) / 1000 : 0 }); }
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const PALETTE = ['#c8372d', '#2f63c4', '#1f8f52', '#e2a521', '#2a2a30', '#8a45c2'];
const SAVE_KEY = 'isla-save-v1';
const EM = W.RES_EMOJI;
const DEV_EM = { knight: '⚔️', vp: '🏛️', road: '🛤️', plenty: '🌽', monopoly: '💰' };
const COST_TXT = c => Object.entries(c).map(([r, k]) => EM[r].repeat(k)).join('');

let state = null;
let mode = null;        // qué está construyendo el jugador: 'road' | 'settlement' | 'city'
let hoverId = null;
let tradeTab = 'bank', bankGive = null, bankGet = null, offerGive = {}, offerGet = {};

// ============ red (core/net.js: la misma que usa Comarca) ============
const net = new Net({ prefix: 'isla-sala-', palette: PALETTE, forceRelay: new URLSearchParams(location.search).has('relay') });
// azar compartido, respaldo de Shamir y auditoría (core/crypto/room.js): en las salas con 2 o más personas
const sec = new SecureRoom({ net, game: islaGame, getState: () => state, say: e => secSay(e), deck: islaGame.hiddenDeck });
// mazo oculto (core/crypto/hiddendeck.js): las cartas de desarrollo de cada uno solo las sabe su compu. `seen()` es el estado con las mías abiertas.
const mental = () => !!state?.mental && sec.mental;
function seen(seat = viewer()) {
  if (!state?.mental || seat < 0) return state;
  const known = sec.hd.known;
  return { ...state, players: state.players.map((p, i) => (i !== seat ? p : { ...p, res: sec.hd.handOf(state, seat).res, tok: (p.tok || []).filter(t => !sec.hd.tok[t.id]), dev: p.dev.map(d => (d.k == null && known[d.j] != null ? { ...d, k: known[d.j] } : d)) })) };
}
/** Mi mano como la veo yo (en el modo oculto, con mis cartas tapadas a la vista). */
const handP = seat => (seat >= 0 ? seen(seat).players[seat] : null);
/** Si la jugada paga con cartas tapadas, las destapa (las suma a la jugada). null si todavía no sé abrir alguna. */
function withReveals(a, seat) {
  const cost = mental() && islaGame.hiddenDeck.costOf(state, seat, a); if (!cost) return a;
  const rv = sec.hd.revealFor(state, seat, cost); if (rv == null) return null;
  return rv.length ? { ...a, reveal: rv } : a;
}
// tapar la mano si me roba el bandido y mostrar lo que pide un monopolio: lo hace la compu sola
let hiddenSent = '';
function autoHidden() {
  if (!mental() || !['stealWait', 'monoWait'].includes(state.phase)) return;
  for (const s of R.actors(state)) {
    if (!iPlay(s)) continue;
    const key = state.phase + ':' + (state.tokSeq || 0) + ':' + s + ':' + state.turn; if (hiddenSent === key) continue;
    let a;
    if (state.phase === 'stealWait') { const p = state.players[s]; a = { type: 'handCommit', ...sec.hd.cover(state, s, R.RES.flatMap(r => Array(p.res[r]).fill(r))) }; }
    else {
      const mine = islaGame.hiddenDeck.tokens(state).filter(t => t.owner === s); if (mine.some(t => !sec.hd.tok[t.id])) continue; // todavía no me llegó cómo abrir alguna
      a = { type: 'monoReveal', reveal: mine.filter(t => sec.hd.tok[t.id].r === state.wait.r).map(t => ({ id: t.id, ...sec.hd.tok[t.id] })) };
    }
    hiddenSent = key;
    if (net.mode === 'client') net.sendAction(a); else applyHere({ ...a, by: s });
  }
}
/** ¿Esta compu juega por ese asiento? (el mío; el anfitrión, también los bots y los que se fueron) */
const iPlay = seat => (net.mode === 'client' ? seat === net.seat : net.mode === 'host' ? seat === net.seat || sec.hd.managed(seat) : true);
// cuando con las cartas de punto escondidas se llega a los puntos, se muestran solas (así se gana, como en la mesa)
let vpShown = '';
function autoShowVp() {
  if (!mental() || !['roll', 'main', 'paired'].includes(state.phase) || !iPlay(state.cur)) return;
  const s = state.cur, hidden = state.players[s].dev.filter(d => d.k == null && sec.hd.known[d.j] === 'vp');
  if (!hidden.length || R.vp(state, s) + hidden.length < state.target) return;
  const j = hidden[0].j, key = state.turn + ':' + j; if (vpShown === key) return; vpShown = key;
  if (net.mode === 'client') dispatch({ type: 'showVp', j }); else applyHere({ type: 'showVp', j, by: s });
}
sec.onDeckChange = () => { if (state) { renderHUD(); autoShowVp(); autoHidden(); } };
const secSay = createSecureUI({ toast: (t, c) => toast(t, c), mount: () => document.querySelector('#hud .top .right') });

// ¿De quién es la mano que se ve? Online: la tuya. En la misma compu: la de quien tiene que jugar.
// En la misma compu con bots: lo que se ve (mano, botones) es de una persona, nunca de un bot. Si juega un bot se ve la mano de la persona.
function viewer() {
  if (!state) return -1;
  if (net.mode) return net.seat;
  const human = R.actors(state).find(i => !localBots?.[i]);
  if (human != null) return human;
  return state.players.findIndex((_, i) => !localBots?.[i]);
}
const cameraSeat = () => (net.mode ? Math.max(0, net.seat) : 0);
const canAct = () => !!state && state.phase !== 'over' && (net.mode ? R.actors(state).includes(net.seat) : R.actors(state).some(i => !localBots?.[i]));

// ============ sonido: core/audio.js (el mismo motor y panel que Comarca) ============
const A = createAudio({ key: 'comarca-sonido' });
const { snd, audio, tone, noise, bell, sfxReady, nextTrack, applyMusic, renderPanel: renderSoundPanel, save: saveSnd } = A;
const sfx = {
  click() { noise(0.04, { freq: 2400, q: 3, gain: 0.3 }); },
  place() { tone(140, 0.18, { slide: 70, gain: 0.5 }); noise(0.09, { freq: 500, q: 0.8, gain: 0.5 }); },
  dice() { for (let i = 0; i < 7; i++) noise(0.05, { freq: 1800 + Math.random() * 1500, q: 4, gain: 0.55 * (1 - i / 9), at: 0.12 + i * (0.1 + i * 0.03) }); },
  coin() { [1319, 1760].forEach((f, i) => tone(f, 0.16, { type: 'triangle', gain: 0.12, at: i * 0.06 })); },
  score() { [988, 1319, 1568].forEach((f, i) => tone(f, 0.22, { type: 'triangle', gain: 0.16, at: i * 0.07 })); },
  bad() { tone(220, 0.5, { type: 'sawtooth', gain: 0.07, slide: 140 }); },
  turn() { [784, 988, 1175].forEach((f, i) => tone(f, 0.5, { gain: 0.14, at: i * 0.13 })); },
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => tone(f, i === 3 ? 1.1 : 0.22, { type: 'triangle', gain: 0.2, at: i * 0.16 })); },
};
document.addEventListener('click', e => { const b = e.target.closest('button'); if (b && !b.disabled) sfx.click(); }, true);
let lastHit = 0, lastRattle = 0;
D.hooks.hit = v => { const now = performance.now(); if (now - lastHit < 35) return; lastHit = now; const k = Math.min(1, v / 14); noise(0.05, { freq: 1400 + Math.random() * 1800, q: 5, gain: 0.15 + k * 0.6 }); tone(500 + Math.random() * 400, 0.04, { type: 'triangle', gain: 0.05 * k }); };
D.hooks.rattle = k => { const now = performance.now(); if (now - lastRattle < 70) return; lastRattle = now; noise(0.035, { freq: 2200 + Math.random() * 1500, q: 6, gain: 0.25 * k }); };
A.initPanel({ onSfxOn: () => sfx.turn(), onSfxVolume: () => sfx.coin(), onCredits: () => openHelp('musica') });
document.addEventListener('pointerdown', e => { if (!$('#gameMenu').hidden && !e.target.closest('#gameMenu, #btnMenu')) $('#gameMenu').hidden = true; });

// ============ avisos ============
// avisos apilados (uno debajo del otro, nunca encimados), como mucho 4 a la vez
function toast(text, color = '#e9c46a') {
  let box = $('#toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  while (box.children.length >= 4) box.firstChild.remove();
  const el = document.createElement('div'); el.className = 'toast'; el.style.setProperty('--pc', color); el.textContent = text;
  box.appendChild(el); setTimeout(() => el.remove(), 3300);
}
const pops = [];
function popAt(world, html, color) {
  const el = document.createElement('div'); el.className = 'pop'; el.style.color = color; el.innerHTML = html;
  $('#pops').appendChild(el); pops.push({ el, pos: world.clone(), t: 0 });
}

// ============ jugar ============
function dispatch(a) {
  if (!state) return;
  if (mental() && (a.type === 'playDev' || a.type === 'showVp') && net.mode === 'client') {
    const x = sec.hd.attach(net.seat, a, state); if (!x && !sec.hd.managed(net.seat)) { toast('Esa carta todavía no te llegó: esperá un momento', '#c9a227'); return; }
    a = x || a; // si la maneja el anfitrión (volviste sin tu secreto), él pone las llaves
  }
  if (mental() && net.mode === 'client') { const x = withReveals(a, net.seat); if (!x) { toast('Todavía no te llegó cómo abrir una carta robada: esperá un momento', '#c9a227'); return; } a = x; }
  if (net.mode === 'client') return net.sendAction(a);
  const by = net.mode === 'host' ? net.seat : a.by ?? viewer();
  if (!net.mode && localBots?.[by]) return; // en la compu, el turno de un bot no se juega a mano
  if (!R.allowed(state, by, a)) return;
  applyHere({ ...a, by });
}
function applyHere(a) {
  if (mental() && (a.type === 'playDev' || a.type === 'showVp') && !a.keys && iPlay(a.by)) { a = sec.hd.attach(a.by, a, state); if (!a) { sfx.bad(); return false; } }
  if (mental() && !a.reveal && net.mode === 'host' && iPlay(a.by)) { a = withReveals(a, a.by); if (!a) { sfx.bad(); return false; } }
  if (net.mode === 'host' && sec.on) return secureApply(a); // sala con azar compartido: los dados salen de lo que revela cada persona
  const prev = state;
  commit(prev, R.applyAction(state, a), a);
}
function commit(prev, next, a) {
  if (next === prev) { sfx.bad(); return false; }
  state = next;
  if (state.phase === 'over' && !state.endedAt) state.endedAt = Date.now();
  try { afterState(prev); } catch (e) { console.warn('pantalla', e); } // (un error al dibujar no puede cortar el reparto del estado)
  if (net.mode !== 'client') bots.observe(a); // los bots ultra siguen por la rama de esta jugada
  setTimeout(() => { autoShowVp(); autoHidden(); }, 0);
  if (net.mode === 'host') { net.pushState(state); sec.hd?.sync(state); sec.hd?.syncTokens(state); if (state.phase === 'over') sec.finish(); }
  return true;
}
// Con azar compartido las jugadas pasan de a una (puede haber que pedir las revelaciones por la red). Devuelve si la jugada se aplicó.
let secQ = Promise.resolve();
function secureApply(a) {
  const p = secQ.then(async () => {
    const prev = state; if (!prev || (a.by != null && !R.allowed(prev, a.by, a))) return false;
    const next = await sec.apply(prev, a, rng => R.applyAction(prev, a, rng));
    return state === prev && commit(prev, next, a);
  }).catch(e => { console.warn('azar compartido', e); return false; });
  secQ = p; return p;
}
sec.onDeckFallback = known => {
  secQ = secQ.then(() => {
    if (!state?.mental || net.mode !== 'host') return;
    const prev = state; state = R.unmental(state, known, { int: n => Math.floor(Math.random() * n) });
    afterState(prev); net.pushState(state);
    toast('Se sigue con el mazo de cartas de siempre (ya no está oculto)', '#c9a227');
  });
};
function afterState(prev, fresh = false) {
  if (!prev || prev.turn !== state.turn || prev.phase !== state.phase) mode = null;
  // después de construir, el modo sigue solo si alcanza para otra pieza igual
  if (mode && (state.events || []).some(e => e.kind === 'build')) {
    const p = handP(state.cur), spots = mode === 'road' ? R.roadSpots(state) : mode === 'settlement' ? R.settlementSpots(state) : R.citySpots(state);
    if (!R.canPay(p, R.COST[mode]) || !spots.length) mode = null;
  }
  W.buildIsland(state);
  const animate = !!prev && !fresh;
  W.syncPieces(state, animate, k => { sfx.place(); if (k === 'city') sfx.score(); });
  W.placeRobber(state, animate);
  let rolled = null;
  const me = viewer(), sees = (...who) => !net.mode || who.includes(net.seat); // los tratos y robos solo los ven los involucrados
  const nm = i => state.players[i].name, col = i => state.players[i].color;
  for (const ev of state.events || []) {
    if (!animate) break;
    if (ev.kind === 'roll') rolled = ev;
    else if (ev.kind === 'tie') setTimeout(() => toast(`Empate: vuelven a tirar ${ev.players.map(nm).join(' y ')}`, '#c9a227'), 2600);
    else if (ev.kind === 'first') setTimeout(() => { banner(`Orden de juego: ${ev.order.map(nm).join(' → ')}`, 4200); seats.react(ev.pl, 'cheer'); }, 2600);
    else if (ev.kind === 'build') seats.react(ev.pl, 'cheer');
    else if (ev.kind === 'pay') { for (const [r, k] of Object.entries(ev.res)) TB.fly(state, 'seat:' + ev.pl, 'bank:' + r, TB.resFace(r), k); sfx.coin(); }
    else if (ev.kind === 'gain') { for (const [r, k] of Object.entries(ev.res)) TB.fly(state, 'bank:' + r, 'seat:' + ev.pl, TB.resFace(r), k, 0.35); }
    else if (ev.kind === 'move') TB.fly(state, 'seat:' + ev.from, 'seat:' + ev.to, TB.resFace(ev.r), ev.k);
    else if (ev.kind === 'dev') TB.fly(state, 'deck', 'seat:' + ev.pl, TB.devBack, 1, 0.3, true);
    else if (ev.kind === 'steal' && ev.hidden) { // modo oculto: ni el estado dice qué carta fue (al ladrón se la abre la víctima en privado)
      TB.fly(state, 'seat:' + ev.from, 'seat:' + ev.to, TB.resFace('madera'), 1, 0, true);
      toast(me === ev.to ? `Le robaste una carta a ${nm(ev.from)} (en un momento ves cuál)` : me === ev.from ? `${nm(ev.to)} te robó una carta` : `${nm(ev.to)} le robó una carta a ${nm(ev.from)}`, col(ev.to)); seats.react(ev.from, 'sad');
    }
    else if (ev.kind === 'steal') {
      TB.fly(state, 'seat:' + ev.from, 'seat:' + ev.to, TB.resFace(ev.r), 1, 0, !sees(ev.from, ev.to));
      toast(me === ev.to ? `Le robaste ${EM[ev.r]} a ${nm(ev.from)}` : me === ev.from ? `${nm(ev.to)} te robó ${EM[ev.r]}` : `${nm(ev.to)} le robó una carta a ${nm(ev.from)}`, col(ev.to)); seats.react(ev.from, 'sad');
    }
    else if (ev.kind === 'award') { if (ev.pl != null) { toast(`${nm(ev.pl)}: ${ev.what === 'army' ? '⚔️ Ejército más grande' : '🛤️ Ruta comercial más larga'} (+2)`, col(ev.pl)); sfx.score(); seats.react(ev.pl, 'cheer'); } else toast(`Nadie tiene la Ruta comercial más larga`, '#c9a227'); }
    else if (ev.kind === 'playDev') toast(`${nm(ev.pl)} juega ${DEV_EM[ev.k]} ${R.DEV_NAME[ev.k]}`, col(ev.pl));
    else if (ev.kind === 'trade') {
      // todos saben que hubo acuerdo; qué se cambió lo ven solo los dos (para los demás las cartas pasan boca abajo)
      const hide = !sees(ev.a, ev.b);
      for (const [r, k] of Object.entries(ev.give)) TB.fly(state, 'seat:' + ev.a, 'seat:' + ev.b, TB.resFace(r), k, 0, hide);
      for (const [r, k] of Object.entries(ev.get)) TB.fly(state, 'seat:' + ev.b, 'seat:' + ev.a, TB.resFace(r), k, 0.3, hide);
      sfx.coin(); toast(`🤝 ${nm(ev.a)} y ${nm(ev.b)} llegaron a un acuerdo`, col(ev.a));
    }
    else if (ev.kind === 'tradeNo') toast(sees(ev.a, ev.b) && ev.by !== ev.a ? `${nm(ev.by)} rechazó el trato` : `${nm(ev.a)} y ${nm(ev.b)} no llegaron a un acuerdo`, '#8f2a1f');
    else if (ev.kind === 'tradeStart') { if (!sees(ev.a, ev.b)) toast(`🤝 ${nm(ev.a)} inició un trato con ${nm(ev.b)}`, col(ev.a)); }
    else if (ev.kind === 'win') { sfx.fanfare(); seats.react(ev.pl, 'cheer'); }
  }
  TB.update(state);
  setTimeout(() => bots?.tick(), 0);
  if (rolled) {
    diceHidden = true; settleUntil = Infinity; // el total no se adelanta: aparece cuando los dados se quedan quietos
    setTimeout(() => { if (diceHidden) { diceHidden = false; settleUntil = 0; renderHUD(true); } }, 15000); // por si la animación se corta
    const prods = state.events.filter(e => e.kind === 'prod'), snap = state;
    D.playThrow(state, rolled.dice, rolled.throw || D.autoThrow(rolled.pl, state.players.length), rolled.pl, state.players.length, () => {
      diceHidden = false; settleUntil = Date.now() + (prods.length ? 3200 : 1400); setTimeout(() => bots?.tick(), settleUntil - Date.now() + 100);
      if (rolled.order) { toast(`${snap.players[rolled.pl].name} sacó ${rolled.dice[0] + rolled.dice[1]}`, snap.players[rolled.pl].color); renderHUD(true); return; }
      const s = rolled.dice[0] + rolled.dice[1];
      if (s !== 7) { W.flashTokens(snap, s); toast(`🎲 Salió ${s}`, snap.players[rolled.pl].color); } else { toast('¡Siete! Sale el bandido', '#c8372d'); sfx.bad(); }
      // las cartas salen de las pilas de la reserva y vuelan hacia quien las cobró
      prods.forEach((p, k) => { TB.fly(snap, 'bank:' + p.r, 'seat:' + p.pl, TB.resFace(p.r), p.k, 0.2 + k * 0.15); popAt(W.toWorld(W.vertWorld(snap, p.v).add(new THREE.Vector3(0, 0.45, 0))), `+${p.k} ${EM[p.r]}`, snap.players[p.pl].color); });
      if (prods.length) setTimeout(() => sfx.coin(), 400);
      renderHUD(true);
    });
  } else if (!animate) { const h = W.getIslandHalf(); D.showStill(state.dice, new THREE.Vector3(Math.min(h.x + 1.6, 21), 0, 0)); }
  // en la fundación: los pueblos del segundo turno cobran (también vuelan las cartas)
  if (animate && !rolled) for (const p of (state.events || []).filter(e => e.kind === 'prod')) TB.fly(state, 'bank:' + p.r, 'seat:' + p.pl, TB.resFace(p.r), p.k, 0.8);
  // aviso de turno
  if (prev && prev.cur !== state.cur && (state.phase === 'roll' || state.phase === 'paired')) {
    const mine = !net.mode || state.cur === net.seat;
    if (mine) { sfx.turn(); if (net.mode) toast(state.phase === 'paired' ? '¡Te toca el turno en pareja!' : '¡Es tu turno!', state.players[state.cur].color); }
  }
  if (net.mode !== 'client') save();
  renderHUD(!rolled);
  if (state.phase === 'over' && prev?.phase !== 'over') setTimeout(showOver, 1800);
}
// cartel grande en el medio de arriba (para contar el armado de la mesa y el orden)
let bannerT = 0;
function banner(text, ms = 2600) {
  const el = $('#banner'); el.textContent = text; el.hidden = false; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(bannerT); bannerT = setTimeout(() => (el.hidden = true), ms);
}

// ============ lugares para tocar ============
function updateOptions() {
  if (!state || introRunning || !canAct() || W.hands.busy() || D.busy()) { W.setOptions(state, 'road', []); return; }
  const c = state.players[state.cur].color;
  if (state.phase === 'setup') W.setOptions(state, state.setup.need, state.setup.need === 'settlement' ? R.settlementSpots(state) : R.roadSpots(state), c, state.mode === 'beginner' ? R.recommendedSpots(state) : []);
  else if (state.phase === 'robber') W.setOptions(state, 'robber', R.robberSpots(state), '#ff5a4a');
  else if (state.phase === 'roads') W.setOptions(state, 'road', R.roadSpots(state), c);
  else if ((state.phase === 'main' || state.phase === 'paired') && mode) W.setOptions(state, mode, mode === 'road' ? R.roadSpots(state) : mode === 'settlement' ? R.settlementSpots(state) : R.citySpots(state), c);
  else W.setOptions(state, 'road', []);
}
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
function setPtr(e) { const r = W.canvas.getBoundingClientRect(); ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ptr, camera); }
const canThrow = () => !!state && !introRunning && canAct() && (state.phase === 'roll' || state.phase === 'order') && !D.busy();
function autoRoll() { if (canThrow()) dispatch({ type: 'roll', throw: D.autoThrow(state.cur, state.players.length) }); }
W.canvas.addEventListener('pointermove', e => {
  if (!state) return; setPtr(e);
  if (D.aiming()) { D.moveAim(ptr); return; }
  if (e.pointerType === 'touch') return; // con el dedo el lugar se marca al tocar (ver pointerup), no al arrastrar
  const o = W.pickOption(ray); hoverId = o ? o.id : null;
  W.canvas.style.cursor = o ? 'pointer' : '';
});
let downAt = null;
W.canvas.addEventListener('pointerdown', e => {
  downAt = { x: e.clientX, y: e.clientY, b: e.button };
  // te toca tirar: agarrás el vaso con el clic apretado
  if (e.button === 0 && canThrow()) {
    setPtr(e); controls.enabled = false; W.canvas.setPointerCapture?.(e.pointerId);
    D.startAim(state.cur, state.phase === 'order' ? 1 : 2, ptr.clone());
  }
});
W.canvas.addEventListener('pointerup', e => {
  if (D.aiming()) {
    setPtr(e); D.moveAim(ptr); controls.enabled = true; downAt = null;
    const t = D.release();
    if (canThrow() || state.phase === 'roll' || state.phase === 'order') dispatch({ type: 'roll', throw: t });
    return;
  }
  if (!downAt || !state) return;
  const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y), b = downAt.b; downAt = null;
  if (moved > 6 || b !== 0) return;
  setPtr(e);
  const o = W.pickOption(ray); if (!o) return;
  // con el dedo no hay "pasar por arriba": el primer toque marca el lugar y el segundo, en el mismo lugar, confirma
  if (e.pointerType === 'touch' && hoverId !== o.id) { hoverId = o.id; sfx.click(); return; }
  if (o.kind === 'robber') return dispatch({ type: 'robber', h: o.id });
  if (state.phase === 'setup') return dispatch(o.kind === 'settlement' ? { type: 'settlement', v: o.id } : { type: 'road', e: o.id });
  if (o.kind === 'road') dispatch({ type: 'build', what: 'road', e: o.id });
  else dispatch({ type: 'build', what: o.kind, v: o.id });
});
W.canvas.addEventListener('contextmenu', e => e.preventDefault());

// ============ HUD ============
const PHASE_TXT = {
  setup: s => `funda ${s.setup.need === 'settlement' ? (s.setup.i >= s.players.length ? 'su segundo pueblo' : 'un pueblo') : 'su camino'}`,
  order: () => 'tira los dados para ver el orden de juego', roll: () => 'tira los dados', paired: () => 'juega su turno en pareja (sin tirar)', discard: () => 'hay que descartar la mitad', robber: () => 'mueve al bandido', steal: () => 'elige a quién robarle',
  main: () => 'construye y comercia', stealWait: s => `le roba una carta a ${esc(s.players[s.wait.from].name)}`, monoWait: () => 'juega Monopolio: se muestran las cartas tapadas', roads: s => `pone ${s.freeRoads} camino${s.freeRoads > 1 ? 's' : ''} gratis`, over: () => 'fin de la partida',
};
function renderHUD(withHand = true) {
  if (!state) return;
  const P = state.players[state.cur];
  $('#phase').style.setProperty('--pc', P.color);
  $('#phase').innerHTML = state.phase === 'over' ? `🏆 <b>${esc(state.players[state.winner].name)}</b> ganó` : state.phase === 'discard' ? 'Salió 7: ' + R.actors(state).map(i => `<b style="color:${state.players[i].color}">${esc(state.players[i].name)}</b>`).join(', ') + ' descarta' : `<b>${esc(P.name)}</b> ${PHASE_TXT[state.phase](state)}`;
  $('#diceShow').textContent = diceHidden || !state.dice ? '' : state.dice.length === 1 ? `🎲 ${state.dice[0]}` : `🎲 ${state.dice[0]} + ${state.dice[1]} = ${state.dice[0] + state.dice[1]}`;
  renderPlayers(); if (withHand) renderHand(); renderAct(); renderOffer(); updateOptions();
  const seat = net.mode ? net.seat : null; // en la misma compu se ve todo
  $('#log').innerHTML = state.log.map(t => R.logLine(t, seat)).filter(t => t != null).slice(-6).map(t => `<div>${esc(t)}</div>`).join('');
  // descartar: se abre solo para quien tiene que hacerlo
  if (state.phase === 'discard' && canAct() && R.actors(state).includes(viewer())) openDiscard(viewer());
  else if (chooseFor === 'discard') closeChoose();
}
function renderPlayers() {
  const me = viewer();
  $('#players').innerHTML = state.players.map((p, i) => {
    const pts = R.vp(seen(), i, i === me || state.phase === 'over'), cards = R.handSize(p), devs = p.dev.length;
    const off = net.mode && net.lobby[i] && net.lobby[i].online === false;
    return `<div class="pl ${i === state.cur ? 'on' : ''} ${off ? 'off-line' : ''}" style="--pc:${p.color}">
      <div class="pl-top"><span class="dot"></span><span class="nm">${esc(p.name)}${net.mode && i === net.seat ? ' <span class="youtag">vos</span>' : ''}</span><span class="sc" title="Puntos">${pts}</span></div>
      <div class="stats">
        <span class="rc" title="Cartas de recursos en la mano">🂠 ${cards}${cards > 7 ? ' ⚠' : ''}</span>
        <span class="rc" title="Cartas de desarrollo">📜 ${devs}</span>
        <span class="rc" title="Caballeros jugados">⚔️ ${p.knights}</span>
        <span class="rc" title="Ruta (caminos seguidos) más larga de este jugador">🛤️ ${R.roadLength(state, i)}</span>
        <span class="rc" title="Piezas que le quedan: caminos, pueblos y ciudades (no se puede construir más de lo que hay)">🧱 ${p.left.road}·${p.left.settlement}·${p.left.city}</span>
        ${state.longest?.pl === i ? '<span class="rc crown" title="Ruta comercial más larga: +2 puntos">🛤️ Ruta más larga</span>' : ''}
        ${state.paired && !['order', 'setup', 'over'].includes(state.phase) && i === R.pairOf(state) && !state.pairedTurn ? '<span class="rc" title="Ampliación 5-6: juega el turno en pareja después del jugador actual">👥 en pareja</span>' : ''}
        ${state.army?.pl === i ? '<span class="rc crown" title="Ejército más grande: +2 puntos">⚔️ Ejército</span>' : ''}
      </div></div>`;
  }).join('');
}
let lastHand = null;
function renderHand() {
  const me = viewer(); const el = $('#hand');
  if (me < 0) { el.hidden = true; return; }
  el.hidden = false;
  const S = seen(me), p = S.players[me], prev = lastHand && lastHand.me === me ? lastHand.res : null;
  const cards = R.RES.map(r => `<div class="card c-${r} ${p.res[r] ? '' : 'zero'} ${prev && p.res[r] > prev[r] ? 'pulse' : ''}" title="${R.RES_NAME[r]}"><span class="em">${EM[r]}</span>${R.RES_NAME[r]}<span class="n">${p.res[r]}</span></div>`).join('');
  const devs = p.dev.map(d => {
    if (d.k == null) return '<button class="dev" disabled title="La carta está llegando: tu compu junta las llaves de los demás para abrirla"><span class="em">📜</span>Abriendo…</button>';
    const play = me === state.cur && canAct() && R.canPlayDev(S, d.k) && d.t < state.turn;
    return `<button class="dev ${play ? 'play' : ''} ${d.t >= state.turn && d.k !== 'vp' ? 'new' : ''}" data-dev="${d.k}" ${play ? '' : 'disabled'} title="${esc(R.DEV_NAME[d.k] + ': ' + R.DEV_TEXT[d.k] + (d.t >= state.turn && d.k !== 'vp' ? ' (la compraste este turno: se juega desde el próximo)' : ''))}"><span class="em">${DEV_EM[d.k]}</span>${R.DEV_NAME[d.k]}</button>`;
  }).join('');
  el.style.setProperty('--pc', p.color);
  const unk = mental() ? sec.hd.handOf(state, me).unknown : 0;
  el.innerHTML = `<span class="who" style="color:${p.color}">${esc(p.name)}</span>${cards}${unk ? `<div class="card zero" title="Cartas robadas que todavía no te llegaron (la víctima te las abre en privado)"><span class="em">🂠</span>Llegando<span class="n">${unk}</span></div>` : ''}${devs ? `<div class="devs">${devs}</div>` : ''}`;
  lastHand = { me, res: { ...p.res } };
}
$('#hand').onclick = e => {
  const b = e.target.closest('[data-dev]'); if (!b || b.disabled) return;
  const k = b.dataset.dev;
  if (k === 'vp') return;
  if (k === 'plenty') openPick('plenty'); else if (k === 'monopoly') openPick('monopoly'); else dispatch({ type: 'playDev', k });
};
function renderAct() {
  const el = $('#act'), P = state.players[state.cur];
  el.style.setProperty('--pc', P.color);
  if (state.phase === 'over') { el.innerHTML = `<div class="hint">🏆 ${esc(state.players[state.winner].name)} ganó la partida</div><button class="main" data-a="over">Ver resultados</button>`; return; }
  if (introRunning) { el.innerHTML = '<div class="hint">Preparando la mesa…</div>'; return; }
  if (diceHidden) { el.innerHTML = '<div class="hint">🎲 Rodando los dados…</div>'; return; }
  if (!canAct()) {
    const who = state.phase === 'discard' ? 'Esperando que descarten…' : `Turno de <b style="color:${P.color}">${esc(P.name)}</b>`;
    el.innerHTML = `<div class="hint">${who}<small>${PHASE_TXT[state.phase](state)}</small></div>`; return;
  }
  const me = state.cur, help = k => `<button class="qhelp" data-help="${k}" title="¿Cómo es esto?">?</button>`;
  if (state.phase === 'setup') { el.innerHTML = `${help('fundacion')}<div class="hint">${state.setup.need === 'settlement' ? '🏠 Tocá una esquina brillante para fundar tu pueblo' : '🛤️ Ahora poné un camino pegado al pueblo'}<small>${state.setup.i >= state.players.length && state.setup.need === 'settlement' ? 'Este segundo pueblo ya te da una carta de cada terreno que toca.' : 'Los pueblos no pueden quedar pegados: siempre una esquina libre en el medio.'}${state.mode === 'beginner' && state.setup.need === 'settlement' ? '<br>⭐ Las esquinas con estrella son buenos lugares para empezar (tocan números que salen seguido y recursos distintos).' : ''}</small></div>`; return; }
  if (state.phase === 'order') {
    const rolls = state.players.map((p, i) => (state.order.shown[i] || []).length ? `<span class="rc" style="border:1px solid ${p.color}">${esc(p.name)}: ${state.order.shown[i].join(' → ')}</span>` : '').join(' ');
    el.innerHTML = `${help('orden')}<div class="hint">🎲 ${esc(P.name)}, tirá los dados para ver el orden<small>Mantené apretado el clic sobre la mesa para agitar el vaso, movelo y soltá para tirar. El que saca más empieza y se sigue de mayor a menor.</small></div><button data-a="roll">Tirar sin agitar</button>${rolls ? `<div class="pickrow">${rolls}</div>` : ''}`; return;
  }
  if (state.phase === 'roll') {
    el.innerHTML = `${help('turno')}<div class="hint">Tu turno, ${esc(P.name)}<small>Mantené apretado el clic sobre la mesa para agitar el vaso, movelo y soltá para tirar los dados.</small></div><button class="main" data-a="roll">🎲 Tirar sin agitar</button>${R.canPlayDev(seen(), 'knight') ? '<div class="hint"><small>Antes de tirar podés jugar un Caballero (tocalo en tu mano).</small></div>' : ''}`; return;
  }
  if (state.phase === 'discard') { el.innerHTML = `${help('siete')}<div class="hint">Elegí qué cartas devolver a la reserva</div><button class="main" data-a="discard">Descartar</button>`; return; }
  if (state.phase === 'robber') { el.innerHTML = `${help('siete')}<div class="hint">🦹 Tocá el hexágono donde va el bandido<small>Ahí no se produce nada mientras esté, y le robás una carta a alguien que tenga un pueblo o ciudad al lado.</small></div>`; return; }
  if (state.phase === 'steal') {
    el.innerHTML = `${help('siete')}<div class="hint">¿A quién le robás una carta?<small>Hay varios jugadores al lado del bandido: elegí vos.</small></div><div class="pickrow">${R.stealTargets(state).map(i => `<button data-steal="${i}" style="border-color:${state.players[i].color}">${esc(state.players[i].name)} · 🂠 ${R.handSize(state.players[i])}</button>`).join('')}</div>`; return;
  }
  if (state.phase === 'roads') { el.innerHTML = `${help('cartas')}<div class="hint">🛤️ Poné ${state.freeRoads} camino${state.freeRoads > 1 ? 's' : ''} gratis</div>`; return; }
  // turno: construir, comerciar, terminar (en el turno en pareja, sin comerciar con jugadores)
  const p = handP(me), paired = state.phase === 'paired';
  const spots = k => (k === 'road' ? R.roadSpots(state) : k === 'settlement' ? R.settlementSpots(state) : R.citySpots(state));
  const pieceLeft = { road: p.left.road, settlement: p.left.settlement, city: p.left.city };
  const can = {
    road: R.canPay(p, R.COST.road) && spots('road').length > 0,
    settlement: R.canPay(p, R.COST.settlement) && spots('settlement').length > 0,
    city: R.canPay(p, R.COST.city) && spots('city').length > 0,
    dev: R.canPay(p, R.COST.dev) && state.devDeck.length > 0,
  };
  const why = (k, label) => k !== 'dev' && pieceLeft[k] <= 0 ? 'No te quedan piezas de este tipo' : !R.canPay(p, R.COST[k]) ? 'Te faltan recursos' : k === 'dev' ? `Quedan ${state.devDeck.length} cartas` : spots(k).length ? label : 'No hay lugar';
  el.innerHTML = `${help(paired ? 'pareja' : 'construir')}
    <div class="hint">${mode ? `Tocá un lugar brillante para tu ${{ road: 'camino', settlement: 'pueblo', city: 'ciudad' }[mode]} <small>(Esc para cancelar)</small>` : paired ? '👥 Turno en pareja<small>Podés cambiar con la reserva, construir y jugar una carta. No tirás ni comerciás con jugadores.</small>' : 'Construí, comerciá o terminá el turno'}</div>
    <div class="bgrid">
      <button data-b="road" class="${mode === 'road' ? 'on' : ''}" ${can.road ? '' : 'disabled'} title="${why('road', 'Camino: 1 madera + 1 ladrillo')}">🛤️ Camino <i>${pieceLeft.road}</i><small>${COST_TXT(R.COST.road)}</small></button>
      <button data-b="settlement" class="${mode === 'settlement' ? 'on' : ''}" ${can.settlement ? '' : 'disabled'} title="${why('settlement', 'Pueblo: 1 punto, cobra 1 carta')}">🏠 Pueblo <i>${pieceLeft.settlement}</i><small>${COST_TXT(R.COST.settlement)}</small></button>
      <button data-b="city" class="${mode === 'city' ? 'on' : ''}" ${can.city ? '' : 'disabled'} title="${why('city', 'Ciudad: reemplaza un pueblo, 2 puntos, cobra el doble')}">🏰 Ciudad <i>${pieceLeft.city}</i><small>${COST_TXT(R.COST.city)}</small></button>
      <button data-b="dev" ${can.dev ? '' : 'disabled'} title="${why('dev', 'Carta de desarrollo')}">📜 Carta <i>${state.devDeck.length}</i><small>${COST_TXT(R.COST.dev)}</small></button>
    </div>
    <div class="row2"><button data-a="trade">⚓ Comercio marítimo</button>${paired ? '' : '<button data-a="trade-p">🤝 Trueque</button>'}</div>
    <button class="main" data-a="end">Terminar turno</button>`;
}
$('#act').onclick = e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.help) return openHelp(b.dataset.help);
  if (b.dataset.b) {
    if (b.dataset.b === 'dev') { dispatch({ type: 'buyDev' }); return; }
    mode = mode === b.dataset.b ? null : b.dataset.b; renderAct(); updateOptions(); return;
  }
  if (b.dataset.steal != null) return dispatch({ type: 'steal', pl: +b.dataset.steal });
  const a = b.dataset.a;
  if (a === 'roll') autoRoll();
  else if (a === 'end') { mode = null; dispatch({ type: 'end' }); }
  else if (a === 'trade') openTrade('bank');
  else if (a === 'trade-p') openTrade('players');
  else if (a === 'discard') openDiscard(viewer());
  else if (a === 'over') showOver();
};

// ============ trueque entre dos jugadores (privado) ============
const resTxt = r => Object.entries(r).map(([k, n]) => `${n} ${EM[k]}`).join(' + ') || 'nada';
function renderOffer() {
  const el = $('#offer'), o = state.offer;
  // solo lo ven los dos involucrados (en la misma compu se ve siempre)
  if (!o || state.phase !== 'main' || (net.mode && net.seat !== state.cur && net.seat !== o.to)) { el.hidden = true; return; }
  el.hidden = false;
  const A = handP(state.cur), B = handP(o.to), resp = R.offerResponder(state), RP = state.players[resp];
  const proposer = state.players[o.by];
  let btns;
  const mine = net.mode ? net.seat === resp : !localBots?.[resp]; // si responde un bot, se espera su respuesta
  if (mine) {
    const ok = R.canPay(A, o.give) && R.canPay(B, o.get);
    btns = `<span class="who" style="color:${RP.color}">${esc(RP.name)}:</span><button class="ok" data-tr="accept" ${ok ? '' : 'disabled'} title="${ok ? '' : 'A alguno de los dos no le alcanza'}">✔ Aceptar</button><button data-tr="counter">✎ Contraoferta</button><button class="no2" data-tr="reject">✖ Rechazar</button>`;
  } else btns = `<span class="muted">Esperando que responda ${esc(RP.name)}…</span><button class="no2" data-tr="reject">Retirar</button>`;
  el.innerHTML = `<div class="ot">🤝 <b style="color:${A.color}">${esc(A.name)}</b> da ${resTxt(o.give)} · <b style="color:${B.color}">${esc(B.name)}</b> da ${resTxt(o.get)}</div><div class="ot small">Propuesta de ${esc(proposer.name)}${o.id > 1 ? ' (contraoferta)' : ''}</div><div class="row">${btns}</div>`;
}
$('#offer').onclick = e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const o = state.offer; if (!o) return;
  const resp = R.offerResponder(state), k = b.dataset.tr;
  const who = k === 'reject' && net.mode ? net.seat : k === 'reject' && !net.mode ? resp : resp;
  if (k === 'accept') confirmBox('¿Estás seguro de que querés cerrar el trato?', `${state.players[state.cur].name} da ${resTxt(o.give)} y ${state.players[o.to].name} da ${resTxt(o.get)}.`, 'Sí, cerrar el trato', () => dispatch({ type: 'accept', by: resp }));
  else if (k === 'reject') confirmBox('¿Estás seguro de que querés rechazar el trato?', 'La propuesta se descarta.', 'Sí, rechazar', () => dispatch({ type: 'reject', by: who }), true);
  else if (k === 'counter') openTrade('counter');
};
// el cartel de confirmación es el mismo de todos los juegos (core/dialog.js)
function confirmBox(title, text, yes, onYes, danger = false) { askConfirm({ title, text, yes, no: 'No, volver', danger }).then(ok => ok && onYes()); }

// ============ comercio marítimo y armado de tratos ============
let tradeTo = null, tradeMode = 'bank';
function openTrade(tab) {
  tradeMode = tab; bankGive = bankGet = null; offerGive = {}; offerGet = {};
  if (tab === 'counter') {
    // contraoferta, vista desde quien responde: "vos das" / "vos recibís"
    const o = state.offer, resp = R.offerResponder(state);
    if (resp === state.cur) { offerGive = { ...o.give }; offerGet = { ...o.get }; } else { offerGive = { ...o.get }; offerGet = { ...o.give }; }
  }
  if (tab === 'players') tradeTo = state.players.findIndex((p, i) => i !== state.cur);
  $('#trade').hidden = false; renderTrade();
}
$('#tradeTabs').onclick = e => { const t = e.target.dataset.tt; if (!t || state.phase === 'paired' && t === 'players') return; openTrade(t); };
function cardHTML(r, n) { return `<div class="card c-${r}"><span class="em">${EM[r]}</span>${R.RES_NAME[r]}${n != null ? `<span class="n">${n}</span>` : ''}</div>`; }
function renderTrade() {
  $('#tradeTabs').hidden = tradeMode === 'counter';
  $('#tradeTabs').querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.tt === tradeMode); b.disabled = state.phase === 'paired' && b.dataset.tt === 'players'; });
  const body = $('#tradeBody');
  if (tradeMode === 'bank') {
    const p = handP(state.cur), rt = R.ratios(state, state.cur);
    body.innerHTML = `
      <div class="lbl">Das (tocá uno)</div>
      <div class="tradeGrid">${R.RES.map(r => `<div class="tcell ${bankGive === r ? 'sel' : ''}"><button class="cardbtn" data-give="${r}" ${p.res[r] >= rt[r] ? '' : 'disabled'}>${cardHTML(r, p.res[r])}</button><span class="ratio ${rt[r] < 4 ? 'port' : ''}">${rt[r]} : 1${rt[r] < 4 ? ' ⚓' : ''}</span></div>`).join('')}</div>
      <div class="lbl">Recibís 1</div>
      <div class="tradeGrid">${R.RES.map(r => `<div class="tcell ${bankGet === r ? 'sel' : ''}"><button class="cardbtn" data-get="${r}" ${state.bank[r] > 0 && r !== bankGive ? '' : 'disabled'}>${cardHTML(r)}</button><span class="ratio">quedan ${state.bank[r]}</span></div>`).join('')}</div>
      <button class="big" id="doBank" ${bankGive && bankGet ? '' : 'disabled'}>${bankGive && bankGet ? `Cambiar ${rt[bankGive]} ${EM[bankGive]} por 1 ${EM[bankGet]}` : 'Elegí qué das y qué recibís'}</button>
      <p class="sub" style="margin-top:10px">Siempre podés cambiar 4 iguales por 1. Con un pueblo o ciudad en un puerto ⚓ "3:1", cualquier recurso va 3 por 1; en un puerto de un recurso (por ejemplo 🌾 2:1), ese recurso va 2 por 1.</p>`;
    return;
  }
  const counter = tradeMode === 'counter', o = state.offer;
  const me = counter ? R.offerResponder(state) : state.cur;
  const other = counter ? (me === state.cur ? o.to : state.cur) : tradeTo;
  const p = handP(me), q = state.players[other];
  const step = (obj, r, max) => `<div class="step"><button data-dec="${r}" data-o="${obj}">−</button><b>${(obj === 'g' ? offerGive : offerGet)[r] || 0}</b><button data-inc="${r}" data-o="${obj}" data-max="${max}">+</button></div>`;
  const ok = Object.values(offerGive).some(Boolean) && Object.values(offerGet).some(Boolean);
  body.innerHTML = `
    ${counter ? `<h3 class="tt">Contraoferta de ${esc(p.name)} a ${esc(q.name)}</h3>` : `<div class="lbl">¿Con quién?</div><div class="pickrow left">${state.players.map((x, i) => i === state.cur ? '' : `<button data-to="${i}" class="${i === tradeTo ? 'on' : ''}" style="--pc:${x.color}">${esc(x.name)} · 🂠 ${R.handSize(x)}</button>`).join('')}</div>`}
    <div class="lbl">${esc(p.name)} da</div>
    <div class="tradeGrid">${R.RES.map(r => `<div class="tcell">${cardHTML(r, p.res[r])}${step('g', r, p.res[r])}</div>`).join('')}</div>
    <div class="lbl">${esc(p.name)} recibe de ${esc(q.name)}</div>
    <div class="tradeGrid">${R.RES.map(r => `<div class="tcell">${cardHTML(r)}${step('t', r, 19)}</div>`).join('')}</div>
    <button class="big" id="doOffer" ${ok ? '' : 'disabled'}>${counter ? 'Mandar contraoferta' : `Proponer el trato a ${esc(q.name)}`}</button>
    <p class="sub" style="margin-top:10px">Solo ustedes dos ven el trato. El otro puede aceptar, rechazar o hacer una contraoferta; aceptar y rechazar piden confirmación.</p>`;
}
$('#tradeBody').onclick = e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.give) { bankGive = b.dataset.give; if (bankGet === bankGive) bankGet = null; }
  else if (b.dataset.get) bankGet = b.dataset.get;
  else if (b.dataset.to != null) tradeTo = +b.dataset.to;
  else if (b.id === 'doBank') { dispatch({ type: 'bank', give: bankGive, get: bankGet }); const p = handP(state.cur); if (p.res[bankGive] < R.ratios(state, state.cur)[bankGive]) bankGive = null; }
  else if (b.dataset.inc || b.dataset.dec) {
    const r = b.dataset.inc || b.dataset.dec, o = b.dataset.o === 'g' ? offerGive : offerGet, other = b.dataset.o === 'g' ? offerGet : offerGive;
    if (b.dataset.inc) { if ((o[r] || 0) < +b.dataset.max) { o[r] = (o[r] || 0) + 1; other[r] = 0; } } else o[r] = Math.max(0, (o[r] || 0) - 1);
  } else if (b.id === 'doOffer') {
    if (tradeMode === 'counter') {
      const resp = R.offerResponder(state);
      // las reglas guardan el trato visto desde el jugador del turno
      const give = resp === state.cur ? offerGive : offerGet, get = resp === state.cur ? offerGet : offerGive;
      dispatch({ type: 'counter', by: resp, give, get });
    } else dispatch({ type: 'offer', to: tradeTo, give: offerGive, get: offerGet });
    $('#trade').hidden = true; return;
  }
  renderTrade();
};

// ============ elegir cartas: descartar, buena cosecha, monopolio ============
let chooseFor = null, chosen = {}, chooseSeat = -1;
function closeChoose() { chooseFor = null; $('#choose').hidden = true; }
function openDiscard(seat) {
  if (chooseFor === 'discard' && chooseSeat === seat) return;
  chooseFor = 'discard'; chooseSeat = seat; chosen = {}; $('#choose').hidden = false; renderChoose();
}
function openPick(k) { chooseFor = k; chooseSeat = state.cur; chosen = {}; $('#choose').hidden = false; renderChoose(); }
function renderChoose() {
  const p = handP(chooseSeat), tot = Object.values(chosen).reduce((a, b) => a + b, 0), el = $('#chooseBody');
  if (chooseFor === 'discard') {
    const need = state.discard?.[chooseSeat] || 0;
    el.innerHTML = `<h2 style="color:${p.color}">${esc(p.name)}: descartá ${need} cartas</h2><p class="sub">Salió 7 y tenés más de 7 cartas. Elegí ${need}: van al banco.</p>
      <div class="tradeGrid">${R.RES.map(r => `<div class="tcell">${cardHTML(r, p.res[r])}<div class="step"><button data-dec="${r}">−</button><b>${chosen[r] || 0}</b><button data-inc="${r}" ${p.res[r] > (chosen[r] || 0) && tot < need ? '' : 'disabled'}>+</button></div></div>`).join('')}</div>
      <button class="big" id="chooseOk" ${tot === need ? '' : 'disabled'}>Descartar ${tot} / ${need}</button>`;
  } else if (chooseFor === 'plenty') {
    el.innerHTML = `<button class="icon x" id="chooseX">✕</button><h2>🌽 Buena cosecha</h2><p class="sub">Elegí 2 recursos del banco (pueden ser iguales).</p>
      <div class="tradeGrid">${R.RES.map(r => `<div class="tcell">${cardHTML(r)}<div class="step"><button data-dec="${r}">−</button><b>${chosen[r] || 0}</b><button data-inc="${r}" ${tot < 2 && state.bank[r] > (chosen[r] || 0) ? '' : 'disabled'}>+</button></div></div>`).join('')}</div>
      <button class="big" id="chooseOk" ${tot === 2 ? '' : 'disabled'}>Tomar</button>`;
  } else if (chooseFor === 'monopoly') {
    el.innerHTML = `<button class="icon x" id="chooseX">✕</button><h2>💰 Monopolio</h2><p class="sub">Elegí un recurso: todos te dan todas sus cartas de ese recurso.</p>
      <div class="tradeGrid">${R.RES.map(r => `<div class="tcell ${chosen[r] ? 'sel' : ''}"><button class="cardbtn" data-one="${r}">${cardHTML(r)}</button></div>`).join('')}</div>
      <button class="big" id="chooseOk" ${tot === 1 ? '' : 'disabled'}>Jugar Monopolio</button>`;
  }
}
$('#chooseBody').onclick = e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.id === 'chooseX') return closeChoose();
  if (b.dataset.inc) chosen[b.dataset.inc] = (chosen[b.dataset.inc] || 0) + 1;
  else if (b.dataset.dec) chosen[b.dataset.dec] = Math.max(0, (chosen[b.dataset.dec] || 0) - 1);
  else if (b.dataset.one) chosen = { [b.dataset.one]: 1 };
  else if (b.id === 'chooseOk') {
    const k = chooseFor, seat = chooseSeat, res = { ...chosen }; closeChoose();
    if (k === 'discard') dispatch({ type: 'discard', by: seat, res });
    else if (k === 'plenty') dispatch({ type: 'playDev', k: 'plenty', res: Object.entries(res).flatMap(([r, n]) => Array(n).fill(r)) });
    else if (k === 'monopoly') dispatch({ type: 'playDev', k: 'monopoly', r: Object.keys(res)[0] });
    return;
  }
  renderChoose();
};
document.querySelectorAll('[data-close]').forEach(b => (b.onclick = () => (b.closest('.modal').hidden = true)));

// ============ final ============
function showOver() {
  const rows = state.players.map((p, i) => {
    const b = Object.values(state.buildings), s = b.filter(x => x.pl === i && !x.city).length, c = b.filter(x => x.pl === i && x.city).length;
    const vpc = p.dev.filter(d => d.k === 'vp').length;
    const parts = [s && `${s} pueblo${s > 1 ? 's' : ''}`, c && `${c} ciudad${c > 1 ? 'es' : ''} (${c * 2})`, state.longest?.pl === i && 'ruta comercial más larga (2)', state.army?.pl === i && 'ejército más grande (2)', vpc && `${vpc} carta${vpc > 1 ? 's' : ''} de punto`].filter(Boolean).join(' · ');
    return { i, p, pts: R.vp(state, i), parts };
  }).sort((a, b) => b.pts - a.pts);
  $('#ranking').innerHTML = rows.map(r => `<li style="--pc:${r.p.color}"><span class="dot"></span><span class="nm">${esc(r.p.name)}<br><small>${r.parts}</small></span><span class="sc">${r.pts}</span></li>`).join('');
  const dur = state.endedAt && state.startedAt ? Math.round((state.endedAt - state.startedAt) / 60000) : null;
  $('#duration').textContent = dur != null ? `La partida duró ${dur < 1 ? 'menos de un minuto' : dur === 1 ? '1 minuto' : dur + ' minutos'} · ${state.turn} turnos` : '';
  $('#over').hidden = false;
  saveStats();
}
$('#again').onclick = () => { $('#over').hidden = true; openSetup(); };
$('#viewMap').onclick = () => { $('#over').hidden = true; viewBoard(); };

// ============ cámara ============
let camFly = null;
function flyTo(pos, target, dur = 1.1, fov = 42) { camFly = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: target, t: 0, dur, f0: camera.fov, f1: fov }; }
function boardView() {
  const seat = cameraSeat(), n = state.players.length, span = W.islandSpan();
  const tgt = new THREE.Vector3(0, 0, 0);
  const k = Math.max(1, 1.1 / camera.aspect, innerHeight < 520 ? 1.3 : 1); // pantalla angosta (celular de pie): más lejos, para que entre la isla de lado a lado
  return { pos: tgt.clone().add(seats.viewOffset(seat, n, (3 + span * 0.8) * k, (6 + span * 1.3) * k)), tgt };
}
function viewBoard() { if (!state) return; const v = boardView(); flyTo(v.pos, v.tgt); }
function viewPlayers() {
  if (!state) return;
  const seat = cameraSeat(), n = state.players.length;
  flyTo(seats.viewOffset(seat, n, 29, 14), new THREE.Vector3(0, 8, 0).add(seats.viewOffset(seat, n, -8, 0)), 1.3, 78);
}
$('#btnCenter').onclick = viewBoard;
// Pantallas chicas: los paneles tapan los bordes y la cámara centra la isla en el hueco libre (y la mano se apoya sobre las acciones)
let fitQ = 0;
function fitUI() {
  cancelAnimationFrame(fitQ);
  fitQ = requestAnimationFrame(() => {
    const small = matchMedia('(max-width:720px), (max-height:520px)').matches, vis = sel => { const el = $(sel); return el && !el.hidden && el.getClientRects().length ? el.getBoundingClientRect() : null; };
    const act = vis('#act'); document.documentElement.style.setProperty('--actH', (act ? act.height : 0) + 'px');
    if (!small || $('#hud').hidden) return W.setInsets(0, 0, 0, 0);
    const portrait = innerWidth <= 720, top = Math.max(vis('.top')?.bottom ?? 0, portrait ? vis('#players')?.bottom ?? 0 : 0), h = vis('#hand'), a = vis('#act');
    W.setInsets(top + 6, innerHeight - (portrait ? Math.min(h?.top ?? innerHeight, a?.top ?? innerHeight) : h?.top ?? innerHeight) + 6, portrait ? 0 : (vis('#players')?.right ?? 0) + 6, portrait ? 0 : innerWidth - (a?.left ?? innerWidth) + 6);
  });
}
{ const ro = new ResizeObserver(fitUI); for (const sel of ['.top', '#players', '#hand', '#act', '#hud']) { const el = $(sel); if (el) ro.observe(el); } addEventListener('resize', fitUI); }
$('#btnPlayers').onclick = viewPlayers;
addEventListener('keydown', e => {
  if (!state || e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (k === 'c') viewBoard();
  else if (k === 'v') viewPlayers();
  else if (k === 'escape') { mode = null; renderAct(); updateOptions(); }
  else if ((k === ' ' || k === 'enter') && canAct()) {
    e.preventDefault();
    if (state.phase === 'roll' || state.phase === 'order') autoRoll(); else if ((state.phase === 'main' || state.phase === 'paired') && !mode) dispatch({ type: 'end' });
  }
});

// ============ menú, reglas ============
$('#btnMenu').onclick = e => { e.stopPropagation(); $('#gameMenu').hidden = !$('#gameMenu').hidden; };
$('#mNew').onclick = () => { $('#gameMenu').hidden = true; if (!state || state.phase === 'over') return openSetup(); askConfirm({ icon: '🏝️', title: '¿Empezar una partida nueva?', text: net.mode ? 'Volvés a la pantalla de inicio.' : 'Esta partida queda guardada: la seguís con "Continuar partida".', yes: 'Sí, nueva partida', no: 'Seguir jugando' }).then(ok => ok && openSetup()); };
$('#mComarca').onclick = () => { $('#gameMenu').hidden = true; askConfirm({ icon: '🏰', title: '¿Ir a Comarca?', text: net.mode ? 'Salís de la sala online.' : 'Esta partida queda guardada.', yes: 'Sí, ir a Comarca', no: 'Quedarme', danger: !!net.mode }).then(ok => { if (ok) { leaveNet(); location.href = './index.html'; } }); };
$('#btnHelp').onclick = () => openHelp();
function buildRules() { $('#rulesBody').innerHTML = H.rulesHTML(state); }
/** Abre la ayuda en una sección (los "?" chiquitos de cada parte del juego). */
function openHelp(id) {
  buildRules(); $('#help').hidden = false;
  if (id) setTimeout(() => document.getElementById('h-' + id)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
}
$('#rulesBody').onclick = e => { const a = e.target.closest('a[href^="#h-"]'); if (!a) return; e.preventDefault(); document.querySelector(a.getAttribute('href'))?.scrollIntoView({ block: 'start', behavior: 'smooth' }); };

// ============ bots ============
// Los bots juegan por el mismo camino que una persona (R.allowed + applyHere) y solo los maneja quien lleva la partida.
// los bots esperan a que los dados terminen de rodar y a que las cartas lleguen a quien las cobró
let diceHidden = false, settleUntil = 0;
let localBots = null; try { localBots = JSON.parse(localStorage.getItem('isla-localbots') || 'null'); } catch { }
const seatBots = createSeatBots({ net, getLocal: () => localBots });
function botSubmit(seat, a) { if (!state || state.phase === 'over' || !R.allowed(state, seat, a)) return false; const prev = state, r = applyHere({ ...a, by: seat }); return r instanceof Promise ? r : state !== prev; }
const bots = startBots({ view: (st, seat) => { const v = islaGame.view(st, seat); if (!st?.mental) return v; v.players[seat].dev = v.players[seat].dev.map(d => (d.k == null && sec.hd.known[d.j] != null ? { ...d, k: sec.hd.known[d.j] } : d)); v.players[seat].res = sec.hd.handOf(st, seat).res; v.players[seat].tok = (v.players[seat].tok || []).filter(t => !sec.hd.tok[t.id]); return v; }, loadGame: async () => (await import('./index.js')).default, getState: () => state, levelOf: seat => seatBots.seatLevel(seat), submit: botSubmit, active: () => net.mode !== 'client' && !introRunning && !diceHidden && Date.now() >= settleUntil && !W.hands.busy() && !D.busy(), delayMs: 1300 });
setInterval(() => { bots.tick(); if (state) autoHidden(); }, 2500); // también cuando nadie toca nada: por ejemplo, cuando se cumple la espera para reemplazar a quien se fue

// ============ guardado ============
function save() { if (net.mode || !state) return; try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch { } }
function loadSave() { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { return null; } }

// ============ pantalla de inicio ============
let setupCount = 4, setupTarget = 10, setupMode = 'local', gameMode = 'normal';
let setupBots = []; try { setupBots = JSON.parse(localStorage.getItem('isla-bots') || '[]'); } catch { }
const players0 = PALETTE.map((c, i) => ({ name: ['Ana', 'Beto', 'Caro', 'Dani', 'Eli', 'Fede'][i], color: c }));
try { const s = JSON.parse(localStorage.getItem('isla-names') || 'null'); if (s) s.forEach((p, i) => players0[i] && (players0[i].name = p.name)); } catch { }
function renderSetup() {
  $('#count').innerHTML = [2, 3, 4, 5, 6].map(n => `<button data-n="${n}" class="${n === setupCount ? 'on' : ''}">${n}</button>`).join('');
  $('#plist').innerHTML = players0.slice(0, setupCount).map((p, i) => `<div class="prow"><span class="chip num">${i + 1}</span><input data-name="${i}" maxlength="16" value="${esc(p.name)}">${levelSelect(`data-bot="${i}"`, setupBots[i])}</div>`).join('') + (setupBots.slice(0, setupCount).includes('ultra') ? ultraTimeHTML() : '');
  $('#target').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.v === setupTarget));
  $('#gmode').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === gameMode));
  const many = (setupMode === 'online' ? net.lobby.length : setupCount) > 4;
  $('#optExt').disabled = many; if (many) $('#optExt').checked = true;
  $('#modeNote').innerHTML = gameMode === 'beginner' ? 'Isla fija y pareja, pensada para la primera partida. Cada uno elige dónde fundar, y el juego marca con ⭐ las esquinas que conviene para empezar.' : 'La isla se arma al azar: terrenos, números y puertos. Cada uno elige dónde fundar.';
  const inRoom = !!net.mode && !!net.code && (net.mode === 'host' || net.lobby.length > 0);
  $('#onJoin').hidden = inRoom; $('#onRoom').hidden = !inRoom;
  if (inRoom) {
    $('#roomCode').textContent = net.code;
    $('#roomPlayers').innerHTML = net.lobby.map((p, i) => `<div class="rp"><span class="chip num">${i + 1}</span><span class="nm">${esc(p.name)}${i === net.seat ? ' <span class="youtag" style="--pc:#2c73b3">vos</span>' : ''}</span><span class="host">${i === 0 ? 'crea la sala' : ''}</span></div>`).join('');
    $('#roomWait').hidden = net.mode !== 'client';
    decorateRoom($('#roomPlayers'), net);
  }
  $('#optsBox').hidden = setupMode === 'online' && net.mode === 'client';
  $('#start').hidden = setupMode === 'online' && net.mode !== 'host';
  $('#start').textContent = setupMode === 'online' ? 'Empezar con los de la sala' : 'Empezar partida';
  const sv = loadSave(); $('#continue').hidden = setupMode !== 'local' || !sv || sv.phase === 'over' || sv.v !== 3;
}
$('#count').onclick = e => { const n = +e.target.dataset.n; if (n) { setupCount = n; renderSetup(); } };
$('#target').onclick = e => { const v = +e.target.dataset.v; if (v) { setupTarget = v; renderSetup(); } };
$('#gmode').onclick = e => { const m = e.target.dataset.m; if (m) { gameMode = m; renderSetup(); } };
$('#plist').oninput = e => { const i = e.target.dataset.name; if (i != null) players0[i].name = e.target.value; };
$('#plist').onchange = e => {
  if (e.target.dataset.bot != null) { setupBots[+e.target.dataset.bot] = e.target.value || null; try { localStorage.setItem('isla-bots', JSON.stringify(setupBots)); } catch { } renderSetup(); }
  bots.onOption(e);
};
$('#modeTabs').onclick = e => {
  const m = e.target.dataset.mode; if (!m) return;
  setupMode = m; $('#modeTabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  $('#localBox').hidden = m !== 'local'; $('#onlineBox').hidden = m !== 'online';
  if (m === 'local' && net.mode && !net.started) leaveNet();
  renderSetup();
};
// los colores se sortean al empezar (las reglas los reparten al azar)
function gameOpts(players) {
  return { players: players.map((p, i) => ({ name: p.name, color: PALETTE[i] })), target: setupTarget, friendlyRobber: $('#optFriendly').checked, mode: gameMode, ext: $('#optExt').checked || players.length > 4 };
}
$('#start').onclick = () => {
  if (setupMode === 'online') return hostStart();
  const ps = players0.slice(0, setupCount).map((p, i) => ({ name: (p.name.trim() || 'Jugador ' + (i + 1)) + (setupBots[i] ? ' 🤖' : '') }));
  localBots = Object.fromEntries(setupBots.slice(0, setupCount).map((l, i) => [i, l]).filter(([, l]) => l)); try { localStorage.setItem('isla-localbots', JSON.stringify(localBots)); } catch { }
  try { localStorage.setItem('isla-names', JSON.stringify(players0.map(({ name }) => ({ name })))); } catch { }
  begin(R.newGame(gameOpts(ps)));
};
$('#continue').onclick = () => { const sv = loadSave(); if (sv) begin(sv); };
$('#closeSetup').onclick = () => { if (state) $('#setup').hidden = true; };
function openSetup() { $('#setup').hidden = false; $('#closeSetup').hidden = !state; renderSetup(); }

let introRunning = false;
function begin(st) {
  try { bots.reset(); } catch { } // partida nueva: los bots olvidan lo pensado (la primera vez, `bots` todavía no existe)
  state = st; diceHidden = false; settleUntil = 0;
  if (!state.startedAt) state.startedAt = Date.now();
  mode = null; lastHand = null;
  $('#setup').hidden = true; $('#over').hidden = true; $('#hud').hidden = false;
  seats.setPlayers(state.players);
  hands.reset(); hands.hidden = cameraSeat();
  W.clearPieces();
  W.buildIsland(state);
  const v = boardView(); controls.target.copy(v.tgt); camera.position.copy(v.pos);
  const fresh = state.phase === 'order' && !Object.keys(state.order.shown).length;
  if (fresh) runIntro(); else { introRunning = false; introSteps = null; TB.setupTable(state, false); }
  afterState(null, true);
  if (state.phase === 'over') showOver();
}
/**
 * Armado de la mesa como en la vida real: la isla (al azar o la de principiantes), los números, los puertos con
 * su barquito, los colores sorteados con la carta de costos de cada uno, y las pilas, el mazo y los premios.
 */
// Todo el armado va con el reloj de la animación (no con el reloj real): así, aunque la compu ande lenta,
// los carteles y el permiso para tirar llegan cuando la isla y la mesa ya están armadas.
let introSteps = null, introT = 0;
function runIntro() {
  introRunning = true; introT = 0;
  const I = W.introIsland(R.visualSeed(state) ^ 77);
  const tCol = I.end + 0.2, tTable = tCol + 1.6, tEnd = tTable + state.players.length * 0.25 + 3.2;
  introSteps = [
    [0.1, () => banner(state.mode === 'beginner' ? 'Armando la isla para principiantes…' : 'Armando la isla: los terrenos, al azar…', 2400)],
    [I.tNum, () => banner('Un número en cada terreno…', 1800)],
    [I.tPort, () => banner('Los puertos, con su barquito…', 1800)],
    [tCol, () => { banner('Colores sorteados: ' + state.players.map(p => p.name).join(', '), 2600); state.players.forEach((p, i) => { seats.react(i, 'cheer'); toast(`${p.name} juega con este color`, p.color); }); }],
    [tTable, () => banner('La carta de costos para cada uno, la reserva de recursos, el mazo y los premios…', 3200)],
    [tEnd, () => { introRunning = false; introSteps = null; banner('¡A tirar los dados para ver el orden de juego!', 2800); renderHUD(); }],
  ];
  TB.setIntroDelay(tTable); TB.setupTable(state, true);
  renderHUD();
}
function stepIntro(dt) {
  if (!introSteps) return;
  introT += dt;
  while (introSteps && introSteps.length && introT >= introSteps[0][0]) {
    const [, fn] = introSteps.shift();
    // el último paso espera a que de verdad haya terminado todo lo que cae
    if (!introSteps.length && (W.islandIntroBusy() || TB.introBusy())) { introSteps.unshift([introT + 0.1, fn]); break; }
    fn();
  }
}

// ============ online ============
const netMsg = t => ($('#netMsg').textContent = t || '');
function myName() { const n = $('#onName').value.trim(); if (n) try { localStorage.setItem('comarca-name', n); } catch { } return n; }
const leaveNet = () => net.leave();
net.onStatus = netMsg;
net.onLobby = () => { renderSetup(); if (state) renderHUD(); bots?.tick(); if (state?.mental) { if (net.mode === 'host') sec.hd?.sync(state); sec.hd?.syncTokens(state); autoHidden(); } };
$('#roomPlayers').onclick = e => { roomBotClick(e, net, 'Bot'); };
$('#roomPlayers').onchange = e => { bots.onOption(e); };
net.getState = () => state;
// anfitrión: llega una jugada de un jugador. El asiento lo pone la red (no la jugada) y los dados salen solo del rng
net.onAction = (seat, a) => {
  if (!state || !R.allowed(state, seat, a || {})) return;
  const act = { ...a, by: seat }; delete act.dice;
  applyHere(act);
};
// cliente: llega el estado de la partida
net.onState = ({ state: st, fresh }) => {
  if (!state || fresh) begin(st);
  else { const prev = state; state = st; try { afterState(prev); } catch (e) { console.warn('pantalla', e); } }
  sec.hd?.syncTokens(state); autoShowVp(); autoHidden();
};
net.onWatcher = name => toast(`${name} está mirando la partida`, '#c9a227');
net.onHostLeft = () => toast('Se fue quien llevaba la partida: buscando nuevo anfitrión…', '#c9a227');
net.onBecameHost = () => { toast('Ahora llevás vos la partida', '#2e9d58'); sec.becameHost(net.hostSeat); };
async function hostStart() {
  if (net.lobby.length < 2) return netMsg('Hacen falta al menos 2 jugadores en la sala.');
  net.markStarted();
  netMsg('Armando la mesa: cada jugador pone su parte del azar…');
  const full = gameOpts(net.lobby.map(({ name, color }) => ({ name, color }))), { players, ...opts } = full;
  const st = await sec.hostStart({ opts, players }, (rng, extra = {}) => R.newGame({ ...full, ...extra }, rng)); // con una sola persona (y bots) usa el azar de siempre
  netMsg(''); begin(st);
  net.pushState(state, true);
}
$('#createRoom').onclick = () => net.createRoom(myName());
$('#joinRoom').onclick = () => net.joinRoom(myName(), $('#joinCode').value);
$('#joinCode').onkeydown = e => { if (e.key === 'Enter') net.joinRoom(myName(), $('#joinCode').value); };
$('#copyLink').onclick = async () => {
  const url = `${location.origin}${location.pathname}?sala=${net.code}`;
  try { await navigator.clipboard.writeText(url); $('#copyLink').textContent = '¡Copiado!'; setTimeout(() => ($('#copyLink').textContent = 'Copiar link'), 1500); } catch { prompt('Copiá este link:', url); }
};
try { $('#onName').value = localStorage.getItem('comarca-name') || ''; } catch { }
{ const sala = new URLSearchParams(location.search).get('sala'); if (sala) { $('#joinCode').value = sala.toUpperCase(); $('#modeTabs [data-mode="online"]').click(); } }
renderSetup();

// ============ loop ============
const clock = new THREE.Clock(), _p = new THREE.Vector3();
const held = new Set(), _fw = new THREE.Vector3(), _rt = new THREE.Vector3(), _mv = new THREE.Vector3();
const MOVE_KEYS = { w: [0, 1], arrowup: [0, 1], s: [0, -1], arrowdown: [0, -1], a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0] };
addEventListener('keydown', e => { const k = e.key.toLowerCase(); if (MOVE_KEYS[k] && e.target.tagName !== 'INPUT') { held.add(k); if (k.startsWith('arrow')) e.preventDefault(); } });
addEventListener('keyup', e => held.delete(e.key.toLowerCase()));
addEventListener('blur', () => held.clear());
function moveWASD(dt) {
  if (!held.size) return;
  let f = 0, r = 0; for (const k of held) { f += MOVE_KEYS[k][1]; r += MOVE_KEYS[k][0]; }
  if (!f && !r) return;
  camFly = null;
  camera.getWorldDirection(_fw); _fw.y = 0; if (_fw.lengthSq() < 1e-6) _fw.set(0, 0, -1);
  _fw.normalize(); _rt.crossVectors(_fw, camera.up).normalize();
  const speed = Math.max(2, camera.position.distanceTo(controls.target) * 0.6);
  _mv.copy(_fw).multiplyScalar(f).addScaledVector(_rt, r).normalize().multiplyScalar(speed * dt);
  if (Math.abs(controls.target.x + _mv.x) > 26) _mv.x = 0; if (Math.abs(controls.target.z + _mv.z) > 26) _mv.z = 0;
  controls.target.add(_mv); camera.position.add(_mv);
}
let wasBusy = false;
W.renderer.setAnimationLoop(() => {
  W.frameStart();
  const dt = Math.min(clock.getDelta(), 0.05), time = clock.elapsedTime;
  if (camFly) {
    camFly.t += dt / camFly.dur;
    const k = Math.min(1, camFly.t), e = k * k * (3 - 2 * k);
    camera.position.lerpVectors(camFly.p0, camFly.p1, e); controls.target.lerpVectors(camFly.t0, camFly.t1, e);
    camera.fov = camFly.f0 + (camFly.f1 - camFly.f0) * e; camera.updateProjectionMatrix();
    if (k >= 1) camFly = null;
  }
  moveWASD(dt); controls.update();
  hands.update(dt);
  D.update(dt, time);
  TB.animate(dt, time);
  stepIntro(dt);
  const busy = hands.busy() || D.busy(); if (busy !== wasBusy) { wasBusy = busy; if (!busy && state) updateOptions(); }
  W.optGroup.visible = !busy;
  hall.update(dt, time);
  if (state) seats.update(dt, time, camera, state.phase === 'over' ? -1 : state.cur, cameraSeat(), controls.target);
  W.animWorld(dt, time, hoverId);
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i]; p.t += dt;
    _p.copy(p.pos); _p.y += p.t * 0.5; _p.project(camera);
    p.el.style.left = ((_p.x + 1) / 2) * innerWidth + 'px'; p.el.style.top = ((1 - _p.y) / 2) * innerHeight + 'px';
    p.el.style.opacity = p.t < 1.8 ? 1 : Math.max(0, 1 - (p.t - 1.8) / 0.6);
    if (p.t > 2.4) { p.el.remove(); pops.splice(i, 1); }
  }
  W.composer.render(dt);
  W.adaptQuality(dt); // después de dibujar: mide lo que costó el cuadro
});
// para probar desde la consola con ?debug
if (new URLSearchParams(location.search).has('debug')) window.isla = {
  // adelantar el tiempo de las animaciones (para probar con la pestaña en segundo plano)
  tick(sec = 1, dt = 1 / 30) { let t = clock.elapsedTime; for (let k = 0; k < sec / dt; k++) { t += dt; hands.update(dt); D.update(dt, t); TB.animate(dt, t); stepIntro(dt); W.animWorld(dt, t, hoverId); } const busy = hands.busy() || D.busy(); if (!busy && state) updateOptions(); },
  get intro() { return introRunning; },
  R, W, D, TB, net, sec, get state() { return state; }, set state(s) { state = s; afterState(null, true); }, dispatch, begin };

bootAfterFrames(); // cuando ya dibujó el primer cuadro, se va la pantalla de carga
