// isla.js — "La Isla": la partida, el HUD, los clics y el juego online. El 3D está en isla-world.js.
import * as R from './isla-rules.js?v=2';
import * as TB from './isla-table.js?v=1';
import * as H from './isla-help.js?v=1';
import * as W from './isla-world.js?v=2';
import * as D from './isla-dice.js?v=1';
const { THREE, camera, controls, seats, hands, hall } = W;

const $ = s => document.querySelector(s);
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

// ============ red (PeerJS, mismo sistema que Comarca) ============
const net = { mode: null, peer: null, conns: new Map(), host: null, code: null, seat: 0, lobby: [], started: false };
const PEER_PREFIX = 'isla-sala-';
const TURN = { username: '24c02eeeaadce473011d9afa', credential: 'TAAyEDRHBJz/uJok' };
const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun.relay.metered.ca:80'] },
  { urls: 'turn:global.relay.metered.ca:80', ...TURN },
  { urls: 'turn:global.relay.metered.ca:80?transport=tcp', ...TURN },
  { urls: 'turn:global.relay.metered.ca:443', ...TURN },
  { urls: 'turns:global.relay.metered.ca:443?transport=tcp', ...TURN },
];
const peerOptions = () => ({ config: { iceServers: ICE_SERVERS } });

// ¿De quién es la mano que se ve? Online: la tuya. En la misma compu: la de quien tiene que jugar.
function viewer() {
  if (!state) return -1;
  if (net.mode) return net.seat;
  return R.actors(state)[0] ?? state.cur;
}
const cameraSeat = () => (net.mode ? Math.max(0, net.seat) : 0);
const canAct = () => !!state && state.phase !== 'over' && (!net.mode || R.actors(state).includes(net.seat));

// ============ sonido ============
const TRACKS = [
  ['one-bard-band', 'One Bard Band', 'Alexander Nakarada', 'CC BY 4.0'], ['tavern-brawl', 'Tavern Brawl', 'Alexander Nakarada ft. Kevin MacLeod', 'CC BY 4.0'],
  ['forest-walk', 'Forest Walk', 'Alexander Nakarada', 'CC BY 4.0'], ['adventure', 'Adventure', 'Alexander Nakarada', 'CC BY 4.0'],
  ['now-we-ride', 'Now We Ride', 'Alexander Nakarada', 'CC BY 4.0'], ['old-tower-inn', 'Medieval: The Old Tower Inn', 'RandomMind', 'CC0'],
  ['kings-feast', "Medieval: King's Feast", 'RandomMind', 'CC0'], ['market-day', 'Market Day', 'RandomMind', 'CC0'],
  ['exploration', 'Medieval: Exploration', 'RandomMind', 'CC0'], ['rejoicing', 'Medieval: Rejoicing', 'RandomMind', 'CC0'],
  ['fireside-tales', 'Fireside Tales', 'Darren Curtis', 'CC BY 3.0'], ['ale-and-anecdotes', 'Ale And Anecdotes', 'Darren Curtis', 'CC BY 3.0'],
  ['a-robust-crew', 'A Robust Crew', 'Darren Curtis', 'CC BY 3.0'], ['minstrels-song', "Minstrel's Song", 'Keys of Moon', 'CC BY 4.0'],
  ['bustling-village', 'Bustling Village', 'PeriTune', 'CC BY 4.0'],
].map(([file, title, author, license]) => ({ file, title, author, license }));
const snd = { ctx: null, unlocked: false, music: null, queue: [], now: null, cfg: { musicOn: true, musicVol: 0.3, sfxOn: true, sfxVol: 0.7 } };
try { Object.assign(snd.cfg, JSON.parse(localStorage.getItem('comarca-sonido') || '{}')); } catch { }
const saveSnd = () => { try { localStorage.setItem('comarca-sonido', JSON.stringify(snd.cfg)); } catch { } };
function audio() { if (!snd.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; snd.ctx = new AC(); } if (snd.ctx.state === 'suspended') snd.ctx.resume(); return snd.ctx; }
function nextTrack() {
  if (!snd.music) return;
  if (!snd.queue.length) { const a = TRACKS.slice().sort(() => Math.random() - 0.5); if (snd.now && a[0].file === snd.now.file) a.push(a.shift()); snd.queue = a; }
  snd.now = snd.queue.shift(); snd.music.src = `music/${snd.now.file}.mp3`;
  if (snd.cfg.musicOn && snd.unlocked) snd.music.play().catch(() => { });
  renderSoundPanel();
}
function applyMusic() {
  if (!snd.music) { snd.music = new Audio(); snd.music.preload = 'none'; snd.music.addEventListener('ended', nextTrack); snd.music.addEventListener('error', () => setTimeout(nextTrack, 1500)); }
  snd.music.volume = snd.cfg.musicVol;
  if (snd.cfg.musicOn && snd.unlocked) { if (!snd.music.src) nextTrack(); else snd.music.play().catch(() => { }); } else snd.music.pause();
}
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { snd.unlocked = true; audio(); applyMusic(); }, { once: true, capture: true });
function sfxReady() { if (!snd.cfg.sfxOn || !snd.unlocked) return null; const c = audio(); return c && c.state === 'running' ? c : null; }
function out(c, v) { const g = c.createGain(); g.gain.value = v * snd.cfg.sfxVol; g.connect(c.destination); return g; }
function tone(freq, dur, { type = 'sine', gain = 0.3, at = 0, slide = 0 } = {}) {
  const c = sfxReady(); if (!c) return;
  const t = c.currentTime + at, o = c.createOscillator(), env = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(1, t + 0.005); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(env).connect(out(c, gain)); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, { gain = 0.4, at = 0, freq = 1200, q = 1 } = {}) {
  const c = sfxReady(); if (!c) return;
  const t = c.currentTime + at, buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const src = c.createBufferSource(), f = c.createBiquadFilter(); src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  src.connect(f).connect(out(c, gain)); src.start(t);
}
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
function renderSoundPanel() {
  const c = snd.cfg;
  $('#sMusic').checked = c.musicOn; $('#sMusicVol').value = Math.round(c.musicVol * 100);
  $('#sSfx').checked = c.sfxOn; $('#sSfxVol').value = Math.round(c.sfxVol * 100);
  $('#sNow').innerHTML = snd.now ? `<b>${esc(snd.now.title)}</b><br>${esc(snd.now.author)} · ${snd.now.license}` : (c.musicOn ? 'La música arranca cuando tocás algo en la página.' : 'Música apagada');
  for (const b of ['#btnSound', '#btnSoundSetup']) $(b)?.classList.toggle('muted', !c.musicOn && !c.sfxOn);
}
// el mismo panel de sonido que en Comarca, también desde la pantalla de inicio
const toggleSoundPanel = e => { e.stopPropagation(); snd.unlocked = true; const el = $('#soundPanel'); el.hidden = !el.hidden; el.classList.toggle('fromSetup', !$('#setup').hidden); renderSoundPanel(); };
$('#btnSound').onclick = toggleSoundPanel;
$('#btnSoundSetup').onclick = toggleSoundPanel;
$('#sCredits').onclick = () => { $('#soundPanel').hidden = true; openHelp('musica'); };
$('#sMusic').onchange = e => { snd.cfg.musicOn = e.target.checked; saveSnd(); applyMusic(); renderSoundPanel(); };
$('#sMusicVol').oninput = e => { snd.cfg.musicVol = e.target.value / 100; saveSnd(); if (snd.music) snd.music.volume = snd.cfg.musicVol; };
$('#sSfx').onchange = e => { snd.cfg.sfxOn = e.target.checked; saveSnd(); renderSoundPanel(); if (snd.cfg.sfxOn) sfx.turn(); };
$('#sSfxVol').onchange = () => sfx.coin();
$('#sSfxVol').oninput = e => { snd.cfg.sfxVol = e.target.value / 100; saveSnd(); };
$('#sNext').onclick = () => { snd.cfg.musicOn = true; saveSnd(); snd.unlocked = true; if (!snd.music) applyMusic(); nextTrack(); };
document.addEventListener('pointerdown', e => {
  if (!$('#soundPanel').hidden && !e.target.closest('#soundPanel, #btnSound, #btnSoundSetup')) $('#soundPanel').hidden = true;
  if (!$('#gameMenu').hidden && !e.target.closest('#gameMenu, #btnMenu')) $('#gameMenu').hidden = true;
});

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
  if (net.mode === 'client') { net.host?.open && net.host.send({ t: 'action', a }); return; }
  const by = net.mode === 'host' ? net.seat : a.by ?? viewer();
  if (!R.allowed(state, by, a)) return;
  applyHere({ ...a, by });
}
function applyHere(a) {
  const prev = state;
  const next = R.applyAction(state, a);
  if (next === prev) { sfx.bad(); return; }
  state = next;
  if (state.phase === 'over' && !state.endedAt) state.endedAt = Date.now();
  afterState(prev);
  if (net.mode === 'host') broadcast({ t: 'state', state });
}
function afterState(prev, fresh = false) {
  if (!prev || prev.turn !== state.turn || prev.phase !== state.phase) mode = null;
  // después de construir, el modo sigue solo si alcanza para otra pieza igual
  if (mode && (state.events || []).some(e => e.kind === 'build')) {
    const p = state.players[state.cur], spots = mode === 'road' ? R.roadSpots(state) : mode === 'settlement' ? R.settlementSpots(state) : R.citySpots(state);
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
  if (rolled) {
    const prods = state.events.filter(e => e.kind === 'prod'), snap = state;
    D.playThrow(state, rolled.dice, rolled.throw || D.autoThrow(rolled.pl, state.players.length), rolled.pl, state.players.length, () => {
      if (rolled.order) { toast(`${snap.players[rolled.pl].name} sacó ${rolled.dice[0] + rolled.dice[1]}`, snap.players[rolled.pl].color); renderHUD(true); return; }
      const s = rolled.dice[0] + rolled.dice[1];
      if (s !== 7) W.flashTokens(snap, s); else { toast('¡Siete! Sale el bandido', '#c8372d'); sfx.bad(); }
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
  main: () => 'construye y comercia', roads: s => `pone ${s.freeRoads} camino${s.freeRoads > 1 ? 's' : ''} gratis`, over: () => 'fin de la partida',
};
function renderHUD(withHand = true) {
  if (!state) return;
  const P = state.players[state.cur];
  $('#phase').style.setProperty('--pc', P.color);
  $('#phase').innerHTML = state.phase === 'over' ? `🏆 <b>${esc(state.players[state.winner].name)}</b> ganó` : state.phase === 'discard' ? 'Salió 7: ' + R.actors(state).map(i => `<b style="color:${state.players[i].color}">${esc(state.players[i].name)}</b>`).join(', ') + ' descarta' : `<b>${esc(P.name)}</b> ${PHASE_TXT[state.phase](state)}`;
  $('#diceShow').textContent = !state.dice ? '' : state.dice.length === 1 ? `🎲 ${state.dice[0]}` : `🎲 ${state.dice[0]} + ${state.dice[1]} = ${state.dice[0] + state.dice[1]}`;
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
    const pts = R.vp(state, i, i === me || state.phase === 'over'), cards = R.handSize(p), devs = p.dev.length;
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
  const p = state.players[me], prev = lastHand && lastHand.me === me ? lastHand.res : null;
  const cards = R.RES.map(r => `<div class="card c-${r} ${p.res[r] ? '' : 'zero'} ${prev && p.res[r] > prev[r] ? 'pulse' : ''}" title="${R.RES_NAME[r]}"><span class="em">${EM[r]}</span>${R.RES_NAME[r]}<span class="n">${p.res[r]}</span></div>`).join('');
  const devs = p.dev.map(d => {
    const play = me === state.cur && canAct() && R.canPlayDev(state, d.k) && d.t < state.turn;
    return `<button class="dev ${play ? 'play' : ''} ${d.t >= state.turn && d.k !== 'vp' ? 'new' : ''}" data-dev="${d.k}" ${play ? '' : 'disabled'} title="${esc(R.DEV_NAME[d.k] + ': ' + R.DEV_TEXT[d.k] + (d.t >= state.turn && d.k !== 'vp' ? ' (la compraste este turno: se juega desde el próximo)' : ''))}"><span class="em">${DEV_EM[d.k]}</span>${R.DEV_NAME[d.k]}</button>`;
  }).join('');
  el.style.setProperty('--pc', p.color);
  el.innerHTML = `<span class="who" style="color:${p.color}">${esc(p.name)}</span>${cards}${devs ? `<div class="devs">${devs}</div>` : ''}`;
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
    el.innerHTML = `${help('turno')}<div class="hint">Tu turno, ${esc(P.name)}<small>Mantené apretado el clic sobre la mesa para agitar el vaso, movelo y soltá para tirar los dados.</small></div><button class="main" data-a="roll">🎲 Tirar sin agitar</button>${R.canPlayDev(state, 'knight') ? '<div class="hint"><small>Antes de tirar podés jugar un Caballero (tocalo en tu mano).</small></div>' : ''}`; return;
  }
  if (state.phase === 'discard') { el.innerHTML = `${help('siete')}<div class="hint">Elegí qué cartas devolver a la reserva</div><button class="main" data-a="discard">Descartar</button>`; return; }
  if (state.phase === 'robber') { el.innerHTML = `${help('siete')}<div class="hint">🦹 Tocá el hexágono donde va el bandido<small>Ahí no se produce nada mientras esté, y le robás una carta a alguien que tenga un pueblo o ciudad al lado.</small></div>`; return; }
  if (state.phase === 'steal') {
    el.innerHTML = `${help('siete')}<div class="hint">¿A quién le robás una carta?<small>Hay varios jugadores al lado del bandido: elegí vos.</small></div><div class="pickrow">${R.stealTargets(state).map(i => `<button data-steal="${i}" style="border-color:${state.players[i].color}">${esc(state.players[i].name)} · 🂠 ${R.handSize(state.players[i])}</button>`).join('')}</div>`; return;
  }
  if (state.phase === 'roads') { el.innerHTML = `${help('cartas')}<div class="hint">🛤️ Poné ${state.freeRoads} camino${state.freeRoads > 1 ? 's' : ''} gratis</div>`; return; }
  // turno: construir, comerciar, terminar (en el turno en pareja, sin comerciar con jugadores)
  const p = state.players[me], paired = state.phase === 'paired';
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
  const A = state.players[state.cur], B = state.players[o.to], resp = R.offerResponder(state), RP = state.players[resp];
  const proposer = state.players[o.by];
  let btns;
  const mine = !net.mode || net.seat === resp;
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
  else if (k === 'reject') confirmBox('¿Estás seguro de que querés rechazar el trato?', 'La propuesta se descarta.', 'Sí, rechazar', () => dispatch({ type: 'reject', by: who }));
  else if (k === 'counter') openTrade('counter');
};
function confirmBox(title, text, yes, onYes) {
  $('#confirmBody').innerHTML = `<h2>${esc(title)}</h2><p class="sub">${esc(text)}</p><div class="row2"><button id="cfNo">No, volver</button><button class="big" id="cfYes" style="margin:0">${esc(yes)}</button></div>`;
  $('#confirm').hidden = false;
  $('#cfNo').onclick = () => ($('#confirm').hidden = true);
  $('#cfYes').onclick = () => { $('#confirm').hidden = true; onYes(); };
}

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
    const p = state.players[state.cur], rt = R.ratios(state, state.cur);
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
  const p = state.players[me], q = state.players[other];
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
  else if (b.id === 'doBank') { dispatch({ type: 'bank', give: bankGive, get: bankGet }); const p = state.players[state.cur]; if (p.res[bankGive] < R.ratios(state, state.cur)[bankGive]) bankGive = null; }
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
  const p = state.players[chooseSeat], tot = Object.values(chosen).reduce((a, b) => a + b, 0), el = $('#chooseBody');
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
}
$('#again').onclick = () => { $('#over').hidden = true; openSetup(); };
$('#viewMap').onclick = () => { $('#over').hidden = true; viewBoard(); };

// ============ cámara ============
let camFly = null;
function flyTo(pos, target, dur = 1.1, fov = 42) { camFly = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: target, t: 0, dur, f0: camera.fov, f1: fov }; }
function boardView() {
  const seat = cameraSeat(), n = state.players.length, span = W.islandSpan();
  const tgt = new THREE.Vector3(0, 0, 0);
  return { pos: tgt.clone().add(seats.viewOffset(seat, n, 3 + span * 0.8, 6 + span * 1.3)), tgt };
}
function viewBoard() { if (!state) return; const v = boardView(); flyTo(v.pos, v.tgt); }
function viewPlayers() {
  if (!state) return;
  const seat = cameraSeat(), n = state.players.length;
  flyTo(seats.viewOffset(seat, n, 29, 14), new THREE.Vector3(0, 8, 0).add(seats.viewOffset(seat, n, -8, 0)), 1.3, 78);
}
$('#btnCenter').onclick = viewBoard;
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
$('#mNew').onclick = () => { $('#gameMenu').hidden = true; openSetup(); };
$('#mComarca').onclick = () => { leaveNet(); location.href = './index.html'; };
$('#btnHelp').onclick = () => openHelp();
function buildRules() { $('#rulesBody').innerHTML = H.rulesHTML(state); }
/** Abre la ayuda en una sección (los "?" chiquitos de cada parte del juego). */
function openHelp(id) {
  buildRules(); $('#help').hidden = false;
  if (id) setTimeout(() => document.getElementById('h-' + id)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
}
$('#rulesBody').onclick = e => { const a = e.target.closest('a[href^="#h-"]'); if (!a) return; e.preventDefault(); document.querySelector(a.getAttribute('href'))?.scrollIntoView({ block: 'start', behavior: 'smooth' }); };

// ============ guardado ============
function save() { if (net.mode || !state) return; try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch { } }
function loadSave() { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { return null; } }

// ============ pantalla de inicio ============
let setupCount = 4, setupTarget = 10, setupMode = 'local', gameMode = 'normal';
const players0 = PALETTE.map((c, i) => ({ name: ['Ana', 'Beto', 'Caro', 'Dani', 'Eli', 'Fede'][i], color: c }));
try { const s = JSON.parse(localStorage.getItem('isla-names') || 'null'); if (s) s.forEach((p, i) => players0[i] && (players0[i].name = p.name)); } catch { }
function renderSetup() {
  $('#count').innerHTML = [2, 3, 4, 5, 6].map(n => `<button data-n="${n}" class="${n === setupCount ? 'on' : ''}">${n}</button>`).join('');
  $('#plist').innerHTML = players0.slice(0, setupCount).map((p, i) => `<div class="prow"><span class="chip num">${i + 1}</span><input data-name="${i}" maxlength="16" value="${esc(p.name)}"></div>`).join('');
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
  const ps = players0.slice(0, setupCount).map((p, i) => ({ name: p.name.trim() || 'Jugador ' + (i + 1) }));
  try { localStorage.setItem('isla-names', JSON.stringify(players0.map(({ name }) => ({ name })))); } catch { }
  begin(R.newGame(gameOpts(ps)));
};
$('#continue').onclick = () => { const sv = loadSave(); if (sv) begin(sv); };
$('#closeSetup').onclick = () => { if (state) $('#setup').hidden = true; };
function openSetup() { $('#setup').hidden = false; $('#closeSetup').hidden = !state; renderSetup(); }

let introRunning = false;
function begin(st) {
  state = st;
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
function genCode() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from({ length: 5 }, () => A[Math.floor(Math.random() * A.length)]).join(''); }
function myName() { const n = $('#onName').value.trim(); if (n) try { localStorage.setItem('comarca-name', n); } catch { } return n; }
function leaveNet() { try { net.peer?.destroy(); } catch { } Object.assign(net, { mode: null, peer: null, conns: new Map(), host: null, code: null, seat: 0, lobby: [], started: false }); renderSetup(); }
function broadcast(m) { for (const c of net.conns.values()) if (c.open) c.send(m); }
function broadcastLobby() {
  const players = net.lobby.map(({ name, color, online }) => ({ name, color, online }));
  for (const c of net.conns.values()) if (c.open) c.send({ t: 'lobby', players, seat: net.lobby.findIndex(p => p.id === c.peer), code: net.code });
  renderSetup(); if (state) renderHUD();
}
function createRoom() {
  if (typeof Peer === 'undefined') return netMsg('No se pudo cargar la librería online (PeerJS).');
  const name = myName(); if (!name) return netMsg('Poné tu nombre primero.');
  netMsg('Creando sala…');
  net.mode = 'host'; net.code = genCode(); net.seat = 0;
  net.lobby = [{ name, color: PALETTE[0], id: 'host', online: true }];
  const peer = (net.peer = new Peer(PEER_PREFIX + net.code, peerOptions()));
  peer.on('open', () => { netMsg(''); renderSetup(); });
  peer.on('error', e => { if (e.type === 'unavailable-id') { peer.destroy(); net.mode = null; return createRoom(); } netMsg('Error de conexión: ' + e.type); });
  peer.on('disconnected', () => setTimeout(() => { try { if (!peer.destroyed) peer.reconnect(); } catch { } }, 800));
  peer.on('connection', conn => {
    conn.lastSeen = Date.now();
    conn.on('data', m => { conn.lastSeen = Date.now(); if (m.t !== 'ping') hostOnData(conn, m); });
    conn.on('close', () => dropConn(conn));
  });
}
function dropConn(conn) {
  if (net.conns.get(conn.peer) !== conn) return;
  const i = net.lobby.findIndex(p => p.id === conn.peer);
  net.conns.delete(conn.peer);
  if (i < 0) return;
  if (net.started) net.lobby[i].online = false; else net.lobby.splice(i, 1);
  broadcastLobby();
}
function hostOnData(conn, m) {
  if (m.t === 'hello') {
    let p = net.lobby.find(q => q.name === m.name && q.online === false);
    if (!p && net.started) return conn.send({ t: 'error', msg: 'La partida ya empezó.' });
    if (!p) {
      if (net.lobby.length >= 6) return conn.send({ t: 'error', msg: 'La sala está llena (máximo 6).' });
      let name = String(m.name || 'Jugador').slice(0, 16);
      while (net.lobby.some(q => q.name === name)) name += '·';
      p = { name, color: PALETTE.find(c => !net.lobby.some(q => q.color === c)), id: conn.peer, online: true };
      net.lobby.push(p);
    } else { p.id = conn.peer; p.online = true; }
    net.conns.set(conn.peer, conn);
    broadcastLobby();
    if (net.started) conn.send({ t: 'state', state, fresh: true });
  } else if (m.t === 'action') {
    const seat = net.lobby.findIndex(p => p.id === conn.peer);
    if (!state || seat < 0 || !R.allowed(state, seat, m.a || {})) return;
    const act = { ...m.a, by: seat }; delete act.dice; // los dados los tira siempre el anfitrión
    applyHere(act);
  }
}
function hostStart() {
  if (net.lobby.length < 2) return netMsg('Hacen falta al menos 2 jugadores en la sala.');
  net.started = true; broadcastLobby();
  begin(R.newGame(gameOpts(net.lobby.map(({ name, color }) => ({ name, color })))));
  broadcast({ t: 'state', state, fresh: true });
}
function joinRoom() {
  if (typeof Peer === 'undefined') return netMsg('No se pudo cargar la librería online (PeerJS).');
  const name = myName(); if (!name) return netMsg('Poné tu nombre primero.');
  const code = $('#joinCode').value.trim().toUpperCase();
  if (code.length !== 5) return netMsg('El código tiene 5 letras.');
  netMsg('Conectando…');
  net.mode = 'client'; net.code = code; net.lobby = [];
  const peer = (net.peer = new Peer(peerOptions()));
  peer.on('open', () => {
    const conn = (net.host = peer.connect(PEER_PREFIX + code, { reliable: true }));
    conn.on('open', () => conn.send({ t: 'hello', name }));
    conn.on('data', clientOnData);
    conn.on('close', () => { if (net.host === conn) toast('Se perdió la conexión con la sala', '#c8372d'); });
  });
  peer.on('error', e => { netMsg(e.type === 'peer-unavailable' ? 'No hay ninguna sala con ese código.' : 'Error de conexión: ' + e.type); if (!net.started) leaveNet(); });
}
function clientOnData(m) {
  if (m.t === 'ping') return;
  if (m.t === 'lobby') { net.lobby = m.players; if (m.seat >= 0) net.seat = m.seat; netMsg(''); renderSetup(); if (state) renderHUD(); }
  else if (m.t === 'error') { netMsg(m.msg); leaveNet(); }
  else if (m.t === 'state') {
    if (!state || m.fresh) { net.started = true; begin(m.state); }
    else { const prev = state; state = m.state; afterState(prev); }
  }
}
setInterval(() => {
  if (net.mode === 'host') { broadcast({ t: 'ping' }); for (const c of [...net.conns.values()]) if (Date.now() - (c.lastSeen || 0) > 10000) dropConn(c); }
  else if (net.mode === 'client' && net.host?.open) { try { net.host.send({ t: 'ping' }); } catch { } }
}, 2000);
$('#createRoom').onclick = createRoom;
$('#joinRoom').onclick = joinRoom;
$('#joinCode').onkeydown = e => { if (e.key === 'Enter') joinRoom(); };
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
  W.adaptQuality(dt);
  W.composer.render(dt);
});
// para probar desde la consola con ?debug
if (new URLSearchParams(location.search).has('debug')) window.isla = {
  // adelantar el tiempo de las animaciones (para probar con la pestaña en segundo plano)
  tick(sec = 1, dt = 1 / 30) { let t = clock.elapsedTime; for (let k = 0; k < sec / dt; k++) { t += dt; hands.update(dt); D.update(dt, t); TB.animate(dt, t); stepIntro(dt); W.animWorld(dt, t, hoverId); } const busy = hands.busy() || D.busy(); if (!busy && state) updateOptions(); },
  get intro() { return introRunning; },
  R, W, D, TB, get state() { return state; }, set state(s) { state = s; afterState(null, true); }, dispatch, begin };
