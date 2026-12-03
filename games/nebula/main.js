// games/nebula/main.js — Nébula: la pantalla de inicio, el HUD, los clics sobre el holograma, los bots, el guardado y el juego online.
// En la misma compu (personas y bots) u online con salas por código (core/net.js, igual que La Isla): el anfitrión corre las reglas,
// el azar sale de lo que revela cada persona (core/crypto/room.js) y la partida se puede guardar y volver a abrir con los mismos asientos.
// El 3D está en world.js y ships3d.js; las reglas, en rules.js.
import { bootAfterFrames } from '../../core/boot.js'; // primero: deja dibujar la pantalla de carga antes de armar el 3D
import * as R from './rules.js';
import * as D from './data.js';
const { key } = D;
import * as W from './world.js';
import { renderPicker } from '../../core/picker.js?v=1';
import { recordGameEnd, mountStatsButton } from '../../core/statsui.js?v=2';
import { levelSelect, startBots, createSeatBots, decorateRoom, roomBotClick } from '../../core/ai/ui.js?v=2';
import { createRng } from '../../core/rng.js';
import { LEVEL_NAME } from '../../core/ai/bot.js?v=2';
import { Net } from '../../core/net.js?v=2';
import { SecureRoom } from '../../core/crypto/room.js?v=1';
import { createSecureUI } from '../../core/crypto/roomui.js?v=1';
import nebulaGame from './index.js';
import { preload } from '../../core/env/models.js';
import { MODEL_URLS } from './ships3d.js';
import { winChance } from './bots.js';
import { askConfirm } from '../../core/dialog.js';
import { createAudio } from '../../core/audio.js?v=2';
import { TRACKS } from './music.js';
import { openHelp, closeHelp } from './help.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const PALETTE = ['#4cc9f0', '#f72585', '#ffd166', '#06d6a0', '#ff7b54', '#b388ff'];
const NAMES = ['Ana', 'Beto', 'Caro', 'Dani', 'Eli', 'Fede'];
const EM = { metal: '🟫', ciencia: '🔷', creditos: '🪙' };
const SHIP_EM = { interceptor: '🛩️', cruiser: '🚀', dreadnought: '🛳️', starbase: '🛰️' };
const DIE_EM = { y: '🟡', o: '🟠', r: '🔴' };
const SAVE = 'nebula-save-v2', SAVE_ON = 'nebula-online-v1';
const rng = createRng();
const costTxt = c => Object.entries(c).map(([r, n]) => `${n} ${EM[r]}`).join(' ');
renderPicker('nebula'); mountStatsButton('nebula');

let state = null, bots = null, mode = null, rotIx = 0, moveFrom = null, animating = false, designShip = 'interceptor', designSlot = null, modalFn = null;
let setup = { n: 4, short: false, exp: [], players: NAMES.map((name, i) => ({ name, color: PALETTE[i], bot: i === 0 ? '' : 'medio', species: 'random' })) };
try { const s = JSON.parse(localStorage.getItem('nebula-setup') || 'null'); if (s) setup = { ...setup, ...s, players: setup.players.map((p, i) => ({ ...p, ...(s.players?.[i] || {}) })) }; } catch { }
let setupMode = 'local', roomOpts = null, roomSpecies = {}; // sala online: especie elegida por cada jugador (por nombre); la guarda el anfitrión

// ───────── sonido: música espacial (OpenGameArt) y efectos grabados (Kenney, CC0), con el panel 🔊 de todos los juegos ─────────
const A = createAudio({ tracks: TRACKS, dir: 'music/nebula', key: 'nebula-sonido', legacyOff: null });
const fx = (name, o = {}) => A.sample(`./assets/nebula/sfx/${name}.mp3`, o);
const pick = (base, n) => base + Math.floor(Math.random() * n);
const vary = () => 0.92 + Math.random() * 0.16; // cada disparo suena un poquito distinto
const sfx = {
  click: () => fx('click', { gain: 0.18 }), explore: () => fx('explore', { gain: 0.5 }), claim: () => fx('claim', { gain: 0.45 }), colonize: () => fx('colonize', { gain: 0.5 }),
  bad: () => fx('bad', { gain: 0.4 }), round: () => fx('round', { gain: 0.45 }), build: () => fx('build', { gain: 0.55 }), research: () => fx('research', { gain: 0.45 }),
  laser: big => fx(big ? pick('laserBig', 2) : pick('laser', 3), { gain: 0.32, rate: vary() }), boom: () => fx(pick('boom', 3), { gain: 0.55, rate: vary() }),
  turn: () => fx('turn', { gain: 0.5 }), nova: () => fx('nova', { gain: 0.8 }), move: () => fx('move', { gain: 0.35 }), shield: () => fx('shield', { gain: 0.45 }),
  jump: () => fx('jump', { gain: 0.4 }), anomaly: () => fx('anomaly', { gain: 0.5 }), win: () => fx('win', { gain: 0.6 }),
};
A.initPanel({ onSfxOn: () => sfx.turn(), onSfxVolume: () => sfx.laser(), onCredits: () => openHelp(state, 'creditos') });
document.addEventListener('click', e => { if (e.target.closest('button')) sfx.click(); }, true);

// ───────── red ─────────
const net = new Net({ prefix: 'nebula-sala-', palette: PALETTE, maxPlayers: 6, forceRelay: new URLSearchParams(location.search).has('relay') });
const secSay = createSecureUI({ toast: (t, c) => toast(t, c), mount: () => $('#menuBtns') });
// azar compartido y mazos ocultos (descubrimientos y reputación: ver docs/plan-secretos-nebula.md)
const sec = new SecureRoom({ net, game: nebulaGame, getState: () => state, say: e => secSay(e), decks: nebulaGame.hiddenDecks });
const discHd = sec.deckOf('disc'), repHd = sec.deckOf('rep');
const mental = () => !!state?.mental && sec.mental;
/** ¿Esta compu juega por ese asiento? (el mío; el anfitrión, también los bots y los que se fueron) */
const iPlay = seat => (net.mode === 'client' ? seat === net.seat : net.mode === 'host' ? seat === net.seat || discHd.managed(seat) : true);
/** Lo que vale una ficha de reputación para quien la ve: la mostrada, o la que abrió su compu. */
const repKnown = x => (typeof x === 'number' ? x : x.v ?? repHd.known[x.j] ?? null);
/** Qué descubrimiento hay en una celda para quien lo ve (con el mazo oculto, si su compu lo abrió). */
const discKnown = c => (c?.disc == null ? null : typeof c.disc === 'number' ? (c.disc >= 0 ? c.disc : null) : discHd.known[c.disc.j] ?? null);
/** Con el mazo oculto, usar un descubrimiento muestra cuál era: la jugada lleva la posición, el tipo y las llaves. null = todavía no lo abrí. */
function withDiscovery(seat, a) {
  if (a.type !== 'discovery' || !a.use || !state?.mental) return a;
  const c = state.map[key(state.pending.q, state.pending.r)], k = discKnown(c); if (k == null) return null;
  return discHd.attach(seat, { ...a, j: c.disc.j, k }, state);
}
/** Lo que hace sola la compu con el mazo oculto: elegir la mejor ficha de reputación y, al final, mostrar las suyas. */
const autoSent = new Set();
function autoSecret() {
  if (!mental() || !state || state.phase === 'over') return;
  state.players.forEach((P, seat) => {
    if (!iPlay(seat)) return;
    let a = null;
    if (P.repDraw?.length && P.repDraw.every(j => repHd.known[j] != null)) {
      const best = P.repDraw.reduce((x, y) => (repHd.known[y] > repHd.known[x] ? y : x));
      let drop;
      if (P.rep.length >= D.REP_SLOTS) { const low = P.rep.reduce((x, y) => (repKnown(y) < repKnown(x) ? y : x)); drop = repKnown(low) < repHd.known[best] ? low.j : best; }
      a = { type: 'repKeep', keep: best, drop };
    } else if (state.phase === 'reveal' && !P.repDraw?.length) {
      const x = P.rep.find(y => typeof y === 'object' && y.v == null && repHd.known[y.j] != null);
      if (x) a = repHd.attach(seat, { type: 'repShow', j: x.j, k: repHd.known[x.j] }, state);
    }
    if (!a) return;
    const mark = state.round + ':' + seat + ':' + JSON.stringify([a.type, a.keep, a.j]); if (autoSent.has(mark)) return; autoSent.add(mark);
    if (net.mode === 'client') net.sendAction(a); else submit(seat, a);
  });
}
sec.onDeckChange = () => { if (state) { render(); autoSecret(); } };
// si se cae el respaldo del azar compartido: se sigue sin mazo oculto, con lo que cada uno sabía
const fallbackKnown = {};
sec.onDeckFallback = (known, tag) => {
  fallbackKnown[tag] = known;
  if (!fallbackKnown.disc || !fallbackKnown.rep || !state?.mental || net.mode !== 'host') return;
  secQ = secQ.then(() => { const prev = state; state = R.unmental(state, fallbackKnown, rng); net.pushState(state); show(prev); toast('Se sigue sin mazo oculto: los descubrimientos y la reputación ya no son secretos', '#ffd166'); });
};
const seatBots = createSeatBots({ net, getLocal: () => state?.botLevels });

// ───────── quién mira ─────────
const botLevel = i => seatBots.seatLevel(i);
const isBot = i => !!botLevel(i);
function viewer() {
  if (!state) return 0;
  if (net.mode) return Math.max(0, net.seat);
  const a = R.actors(state).find(i => !isBot(i)); if (a != null) return a;
  const h = state.players.findIndex((_, i) => !isBot(i)); return h < 0 ? 0 : h;
}
const myTurn = () => state && !animating && state.phase !== 'over' && (net.mode ? net.seat >= 0 && R.actors(state).includes(net.seat) : R.actors(state).includes(viewer()) && !isBot(viewer()));
const allBots = () => state && state.players.every((_, i) => isBot(i));
/** Los puntos que se ven: online, la reputación ajena está boca abajo hasta el final. */
const shownVp = i => {
  if (net.mode && i !== net.seat && state.phase !== 'over') return R.vp(R.view(state, net.seat), i);
  // la propia: con el mazo oculto, sumando lo que abrió mi compu
  return R.vp(state, i) + (state.mental ? state.players[i].rep.reduce((a, x) => a + (typeof x === 'object' && x.v == null ? repKnown(x) ?? 0 : 0), 0) : 0);
};

// ───────── jugar ─────────
/** Aplica una jugada (en la misma compu, o el anfitrión con la de cualquier asiento). Con azar compartido es asincrónica. */
function submit(seat, a) {
  if (!state || animating || state.phase === 'over' || !R.allowed(state, seat, a)) return false;
  if (mental() && iPlay(seat) && a.type === 'discovery' && a.use && a.k == null) { const x = withDiscovery(seat, a); if (!x) { toast('Abriendo el descubrimiento…', '#ffd166'); return false; } a = x; }
  if (net.mode === 'host' && sec.on) return secureApply({ ...a, by: seat });
  return commit(state, R.applyAction(state, { ...a, by: seat }, rng), a);
}
let secQ = Promise.resolve();
function secureApply(a) {
  const p = secQ.then(async () => {
    const prev = state; if (!prev || !R.allowed(prev, a.by, a)) return false;
    const next = await sec.apply(prev, a, r => R.applyAction(prev, a, r));
    return state === prev && commit(prev, next, a);
  }).catch(e => { console.warn('azar compartido', e); return false; });
  secQ = p; return p;
}
function commit(prev, next, a) {
  if (next === prev) { sfx.bad(); return false; }
  state = next;
  if (net.mode !== 'client') bots?.observe(a);
  save();
  if (net.mode === 'host') { net.pushState(state); for (const hd of sec.hds) hd.sync(state); if (state.phase === 'over') sec.finish(); }
  show(prev); setTimeout(autoSecret, 0);
  return true;
}
/** Lo que pasa en la pantalla después de una jugada (también en los clientes, cuando llega el estado nuevo). */
function show(prev) {
  onEvents(state.events);
  if (state.pending?.kind !== 'explore' || state.pending.t == null) rotIx = 0;
  if (!state.pending || state.pending.kind !== 'move') moveFrom = null;
  if (state.pending?.kind !== 'upgrade') designSlot = null;
  if (net.mode && myTurn() && !(prev && R.actors(prev).includes(net.seat))) { sfx.turn(); toast('¡Te toca!', state.players[net.seat].color); }
  const battles = (state.events || []).filter(e => e.kind === 'battle');
  if (battles.length && prev) {
    // las batallas se ven sobre el mapa de antes: después se muestra el resultado
    animating = true; W.renderMap(prev, prev.players.map(p => p.color)); W.setMarks([]); W.setGhost(null); renderAct();
    toast(`⚔️ ${battles.length === 1 ? 'Hay una batalla' : `Hay ${battles.length} batallas`}`, '#ff7b54');
    W.playBattles(state.events, allBots() ? 2.5 : 1).finally(() => {
      animating = false;
      for (const b of battles) for (const [side, list] of Object.entries(b.lost)) if (side !== 'N') W.crew.react(+side, list.length ? 'sad' : 'cheer');
      afterRound(prev); render(); bots?.tick();
    });
    return;
  }
  afterRound(prev); render();
}
function afterRound(prev) {
  for (const e of state.events || []) if (e.kind === 'supernova') W.nova(e.q, e.r);
  if (prev && (prev.round !== state.round || state.phase === 'over')) { sfx.round(); toast(state.phase === 'over' ? 'Fin de la partida' : `Ronda ${state.round}`); }
  if (state.phase === 'over' && prev?.phase !== 'over') { for (const w of state.winners || []) W.crew.react(w, 'cheer'); sfx.win(); setTimeout(showOver, 900); }
}
/** Una jugada de quien mira: online, el cliente se la manda al anfitrión. */
function act(a) {
  if (!state || animating) return false;
  if (net.mode === 'client') {
    if (net.seat < 0 || !R.allowed(state, net.seat, a)) return false;
    if (mental() && a.type === 'discovery' && a.use) { const x = withDiscovery(net.seat, a); if (!x) { toast('Abriendo el descubrimiento…', '#ffd166'); return false; } a = x; }
    net.sendAction(a); return true;
  }
  return submit(viewer(), a);
}
function onEvents(evs) {
  const nm = i => state.players[i]?.name ?? '';
  for (const e of evs || []) {
    if (e.kind === 'explore') sfx.explore();
    else if (e.kind === 'claim' || (e.kind === 'place' && e.inf)) sfx.claim();
    else if (e.kind === 'colonize') sfx.colonize();
    else if (e.kind === 'build') { sfx.build(); W.crew.react(e.pl, 'cheer'); }
    else if (e.kind === 'research' || e.kind === 'develop' || e.kind === 'evolve') { sfx.research(); W.crew.react(e.pl, 'cheer'); }
    else if (e.kind === 'battle') { e.shots.forEach((s, k) => setTimeout(() => (s.kill ? sfx.boom() : sfx.laser(s.die === 'r' || s.die === 'o')), 700 + k * 150)); if (e.retreat) sfx.shield(); }
    else if (e.kind === 'move') sfx.move();
    else if (e.kind === 'pass' && state.firstPass === e.pl) W.crew.react(e.pl, 'hello');
    else if (e.kind === 'supernova') { sfx.nova(); toast('☀️ ¡Supernova! Una estrella explotó', '#ffd166'); }
    else if (e.kind === 'anomaly') sfx.anomaly(), toast(e.from ? '🌀 La anomalía se movió' : '🌀 ¡Apareció una anomalía!', '#b388ff');
    else if (e.kind === 'anomalyDead') toast('🌀 ¡La anomalía fue destruida!', '#06d6a0');
    else if (e.kind === 'alliance') { toast(`🔗 ${nm(e.a)} y ${nm(e.b)} forman una alianza`, '#06d6a0'); W.crew.react(e.a, 'cheer'); W.crew.react(e.b, 'cheer'); }
    else if (e.kind === 'treaty') toast(`🤝 ${nm(e.a)} y ${nm(e.b)} intercambian embajadores`, '#7af0ff');
    else if (e.kind === 'traitor') { toast(`⚠ ¡${nm(e.pl)} traiciona a ${nm(e.b)}!`, '#ff7b54'); W.crew.react(e.b, 'sad'); }
  }
}

// ───────── dibujar ─────────
function render() {
  if (!state || animating) return;
  const colors = state.players.map(p => p.color), me = viewer();
  W.crew.setPlayers(state.players);
  W.renderMap(state, colors);
  const p = state.pending;
  if (p?.kind === 'explore' && p.t != null && myTurn()) { const rots = R.validRotations(state, me, p.t, p.q, p.r); W.setGhost(p.t, p.q, p.r, rots.length ? rots[rotIx % rots.length] : 0, colors); }
  else W.setGhost(null);
  let marks = [];
  if (myTurn() && state.phase === 'actions') {
    const mk = (list, kind, color) => list.map(([q, r]) => ({ q, r, kind, color }));
    if (mode === 'explore' || (p?.kind === 'explore' && p.t == null)) marks = mk(R.exploreTargets(state, me), 'explore');
    if (p?.kind === 'influence' && p.left > 0 && R.discsLeft(state, me) > 0) marks = mk(R.claimTargets(state, me), 'claim', state.players[me].color);
    if (mode === 'colonize') marks = mk([...new Set(R.colonySpots(state, me).map(s => D.key(s.q, s.r)))].map(D.unkey), 'colony', '#06d6a0');
    if (p?.kind === 'build' && p.left > 0) marks = mk([...new Set(R.buildOptions(state, me).map(b => D.key(b.q, b.r)))].map(D.unkey), 'build', '#ffd166');
    if (p?.kind === 'move' && p.left > 0) marks = moveFrom ? mk(R.moveTargets(state, me, moveFrom.q, moveFrom.r, moveFrom.ship), 'moveTo', '#ff7b54') : mk([...new Set(R.moveOptions(state, me).map(m => D.key(m.q, m.r)))].map(D.unkey), 'moveFrom', '#7af0ff');
  }
  if (state.phase === 'retreat' && myTurn()) marks = R.legalActions(state, me).filter(a => a.type === 'retreat').map(a => ({ q: a.to[0], r: a.to[1], kind: 'retreat', color: '#06d6a0' }));
  if (state.phase === 'bankrupt' && myTurn()) marks = R.owned(state, me).map(k => { const [q, r] = D.unkey(k); return { q, r, kind: 'abandon', color: '#ff7b54' }; });
  W.setMarks(marks);
  renderTop(); renderMe(); renderAct(); renderLog();
  if (modalFn && !$('#modal').classList.contains('hidden')) modalFn();
  else if (p?.kind === 'research' && myTurn() && $('#modal').classList.contains('hidden')) openResearch();
  else if (p?.kind === 'upgrade' && myTurn() && $('#modal').classList.contains('hidden')) openDesigner();
}
function renderTop() {
  const nova = state.nova && !state.nova.done ? ' <span title="Supernova: en alguna ronda va a explotar una estrella">☀️</span>' : '';
  const w = R.actors(state)[0], who = w != null ? state.players[w] : null;
  const what = state.phase === 'over' ? 'Terminó la partida' : state.phase === 'reveal' ? 'se muestra la reputación' : state.phase === 'retreat' ? 'antes del combate' : state.phase === 'bankrupt' ? 'quiebra' : state.proposal ? 'propuesta' : 'turno';
  $('#round').style.setProperty('--pc', who?.color || 'var(--cyan)');
  $('#round').innerHTML = state.phase === 'over' ? 'Terminó la partida' : `Ronda <b style="color:var(--ink)">${state.round}/${state.rounds}</b>${nova} · ${what} de <b>${esc(who?.name ?? '')}</b>`;
  // cada jugador: el mismo formato que La Isla (punto de color, nombre, puntos grandes y abajo los números)
  $('#players').innerHTML = state.players.map((P, i) => {
    const flow = R.production(state, i).creditos - R.upkeep(state, i), ships = Object.values(state.map).reduce((a, c) => a + R.myShips(c, i).length, 0);
    const off = net.mode && net.lobby[i] && net.lobby[i].online === false && !net.lobby[i].bot;
    const al = R.allianceOf(state, i), mate = al && al.find(j => j !== i);
    const tags = [...(state.treaties || []).filter(t => t.includes(i)).map(t => t[0] === i ? t[1] : t[0]).map(j => `<span class="rc" title="Embajadores con ${esc(state.players[j].name)}" style="color:${state.players[j].color}">🤝</span>`), mate != null ? `<span class="rc" title="Alianza con ${esc(state.players[mate].name)}" style="color:${state.players[mate].color}">🔗</span>` : '', state.traitor === i ? '<span class="rc warn" title="Traidor: −2 puntos">⚠</span>' : ''].join('');
    return `<div class="pl panel ${R.actors(state).includes(i) ? 'cur' : ''}" style="--pc:${P.color}" title="${esc(D.SPECIES[P.species].name)}: ${esc(D.SPECIES[P.species].txt)}">
      <div class="pl-top"><span class="pdot"></span><span class="nm">${esc(P.name)}${net.mode && i === net.seat ? ' <span class="youtag">vos</span>' : ''}${isBot(i) ? ` <small class="mute">🤖 ${LEVEL_NAME[botLevel(i)]}</small>` : ''}</span><span class="sc" title="Puntos${net.mode && i !== net.seat ? ' (sin su reputación, que está boca abajo)' : ''}">${shownVp(i)}</span></div>
      <div class="sub2">${esc(D.SPECIES[P.species].name)}${off ? ' · <span class="warn">desconectado</span>' : ''}${P.passed ? ' · pasó' : ''}</div>
      <div class="stats"><span class="rc" title="Créditos">🪙 ${P.res.creditos}</span><span class="rc ${flow < 0 ? 'warn' : ''}" title="Créditos por ronda (ingreso − mantenimiento)">${flow >= 0 ? '+' : ''}${flow}</span><span class="rc" title="Naves">🚀 ${ships}</span><span class="rc" title="Discos de influencia libres">◉ ${R.discsLeft(state, i)}</span>${tags}</div></div>`;
  }).join('');
}
function renderMe() {
  const i = viewer(), P = state.players[i], prod = R.production(state, i), up = R.upkeep(state, i);
  const nextUp = D.UPKEEP[Math.min(D.UPKEEP.length - 1, R.discsOut(state, i) + 1)];
  const fleet = D.SHIP_TYPES.map(t => [t, R.shipCount(state, i, t)]).filter(([, n]) => n).map(([t, n]) => `${SHIP_EM[t]}${n}`).join(' ') || '—';
  const extras = [...(P.devs || []).map(d => D.DEVELOPMENTS[d].name), ...(P.evos || []).map(e => D.EVOLUTIONS[e].name)];
  $('#me').style.setProperty('--pc', P.color);
  $('#me').innerHTML = `<h3>${esc(P.name).toUpperCase()} · ${esc(D.SPECIES[P.species].name)}${net.mode && net.seat < 0 ? ' <small class="mute">(mirando)</small>' : ''}</h3>
    <div class="res">${D.RES.map(r => `<div title="${D.RES_NAME[r]}: tenés ${P.res[r]} y producís ${prod[r]} por ronda"><small>${EM[r]} ${D.RES_NAME[r]}</small><b>${P.res[r]}</b><small>+${prod[r]}/ronda</small></div>`).join('')}</div>
    <div class="kv"><span>Mantenimiento ahora / con un disco más</span><b class="${up > prod.creditos ? 'warn' : ''}">${up} / ${nextUp} 🪙</b></div>
    <div class="kv"><span>Discos libres · naves colonia</span><b>${R.discsLeft(state, i)}/${P.discs} · ${Math.max(0, P.colony - P.colonyUsed)}/${P.colony}</b></div>
    <div class="kv"><span>Flota</span><b>${fleet}</b></div>
    <div class="kv"><span>Tecnología (militar · red · nano)</span><b>${D.BRANCHES.map(b => P.techs[b].length).join(' · ')}</b></div>
    <div class="kv"><span>Reputación · descubrimientos</span><b>${P.rep.length ? P.rep.map(x => repKnown(x) ?? '?').join('+') + ' ★' : '—'}${P.repDraw?.length ? ' <small class="mute">(eligiendo…)</small>' : ''} · ${P.kept.length}</b></div>
    ${extras.length ? `<div class="kv"><span>Desarrollos y evolución</span><b title="${esc(extras.join(', '))}">${extras.length}</b></div>` : ''}
    <div class="row" style="margin:8px 0 0"><button id="seeBp" style="padding:5px 10px;font-size:13px">🛠 Ver planos</button><button id="seeTech" style="padding:5px 10px;font-size:13px">🔬 Tecnologías</button></div>`;
}
function renderAct() {
  const el = $('#act'), i = viewer(), P = state.players[i], p = state.pending;
  if (animating) { el.innerHTML = '<div class="hint">⚔️ Batalla…</div>'; return; }
  if (state.phase === 'over') { el.innerHTML = `<div class="hint">Terminó la partida</div><div class="btns"><button class="main" id="aOver">Ver resultados</button></div>`; return; }
  if (state.phase === 'reveal') { el.innerHTML = '<div class="hint">🏁 Terminó la última ronda<small>Cada compu muestra la reputación que tenía boca abajo y se comprueba con las llaves de todos…</small></div>'; return; }
  if (state.phase === 'bankrupt') {
    if (!myTurn()) { el.innerHTML = `<div class="hint">Quiebra: ${R.actors(state).map(x => esc(state.players[x].name)).join(', ')} tiene que pagar el mantenimiento…</div>`; return; }
    const L = R.legalActions(state, i), rate = D.SPECIES[P.species].trade;
    el.innerHTML = `<div class="hint"><b class="warn">¡No te alcanzan los créditos!</b> Te faltan ${-P.res.creditos} 🪙<small>Cambiá recursos por créditos o tocá un sector tuyo (naranja) para abandonarlo.</small></div><div class="btns">${L.filter(a => a.type === 'trade').map(a => `<button data-trade="${a.give}">${rate} ${EM[a.give]} → 1 🪙</button>`).join('')}${L.some(a => a.type === 'settle') ? '<button data-a="settle">Quedarse en cero</button>' : ''}</div>`;
    return;
  }
  if (!myTurn()) { const w = R.actors(state)[0], who = state.players[w]; el.innerHTML = `<div class="hint">${state.phase === 'retreat' ? 'Antes del combate: ' : state.proposal ? (state.proposal.kind === 'alliance' ? 'Propuesta de alianza: ' : 'Propuesta de embajadores: ') : 'Turno de '}<b style="color:${who.color}">${esc(who.name)}</b>${isBot(w) ? ' 🤖 pensando…' : ''}</div>`; return; }
  if (state.phase === 'retreat') {
    const it = state.retreatQ[0], c = state.map[it.k], [q, r] = D.unkey(it.k);
    const mine = D.SHIP_TYPES.map(t => [t, c.ships.filter(x => x.pl === i && x.type === t).length]).filter(([, n]) => n).map(([t, n]) => SHIP_EM[t] + n).join(' ');
    const foes = [...c.npc.map(n => D.NPC[n.type].name), ...[...new Set(c.ships.filter(x => x.pl !== i).map(x => x.pl))].map(pl => state.players[pl].name)].join(', ');
    const chance = Math.round(100 * winChanceAt(c, i));
    el.innerHTML = `<div class="hint">⚔️ Va a haber combate en un sector: tu flota ${mine} contra ${esc(foes)} (chance de ganar ≈ ${chance} %)<small>Podés retirarla a un sector tuyo vecino (verde): recibe un disparo al irse.</small></div><div class="btns">${R.legalActions(state, i).filter(a => a.type === 'retreat').map(a => { const k = a.to.join(','), S = D.SECTOR[state.map[k].t]; return `<button data-ret="${k}">Retirar ${k === state.players[i].home ? 'a tu mundo de origen' : S.portal ? 'al portal' : `al sector ${S.id}`}</button>`; }).join('')}<button class="main" data-a="stay">Quedarse y pelear</button></div>`;
    W.focus?.(q, r);
    return;
  }
  if (state.proposal) {
    const from = state.players[state.proposal.from], al = state.proposal.kind === 'alliance';
    el.innerHTML = al
      ? `<div class="hint">🔗 <b style="color:${from.color}">${esc(from.name)}</b> te propone una alianza<small>Al final cada uno suma el promedio de los dos y, si la alianza tiene más puntos que nadie, ganan los dos. Traicionarse la rompe.</small></div><div class="btns"><button class="main" data-a="treatyYes">Aceptar</button><button data-a="treatyNo">Rechazar</button></div>`
      : `<div class="hint">🤝 <b style="color:${from.color}">${esc(from.name)}</b> te propone intercambiar embajadores<small>Cada uno suma 1 punto y ${D.AMB_INCOME} créditos por ronda. Si después alguno mete naves en sectores del otro, rompe el acuerdo y queda como Traidor (−2 puntos).</small></div><div class="btns"><button class="main" data-a="treatyYes">Aceptar</button><button data-a="treatyNo">Rechazar</button></div>`;
    return;
  }
  if (P.passed && !p) {
    const L = R.legalActions(state, i), rx = w => L.some(a => a.type === 'react' && a.what === w);
    el.innerHTML = `<div class="hint">Ya pasaste: podés reaccionar una vez (con un disco) o seguir pasando<small>La ronda termina cuando pasan todos.</small></div><div class="btns"><button data-react="build" ${rx('build') ? '' : 'disabled'}>🏗 Construir 1</button><button data-react="upgrade" ${rx('upgrade') ? '' : 'disabled'}>🛠 Mejorar 1</button><button data-react="move" ${rx('move') ? '' : 'disabled'}>🚀 Mover 1</button><button class="main" data-a="pass">Seguir pasando</button></div>`;
    return;
  }
  if (p?.kind === 'explore' && p.t != null) {
    const S = D.SECTOR[p.t], rots = R.validRotations(state, i, p.t, p.q, p.r), canInf = !S.def && R.discsLeft(state, i) > 0;
    const what = [S.vp && `★${S.vp}`, S.sq.length && `${S.sq.length} planeta${S.sq.length > 1 ? 's' : ''}`, S.art && 'artefacto', S.disc && 'descubrimiento', (state.warp || []).includes(p.t) && '⏳ distorsión temporal', S.def === 'ancient' && '<span class="warn">Antiguos: hay que vencerlos con naves</span>', S.def === 'ancientHome' && '<span class="warn">Mundo antiguo: una nave madre y su escolta</span>'].filter(Boolean).join(' · ');
    el.innerHTML = `<div class="hint">Encontraste un sector del anillo ${S.ring}: ${what}<small>${rots.length ? 'Giralo para que sus agujeros de gusano conecten con tu territorio.' : 'No hay forma de girarlo para que conecte: solo se puede descartar.'}</small></div>
      <div class="btns">${rots.length > 1 ? '<button id="rotL">⟲</button><button id="rotR">⟳</button>' : ''}${rots.length ? `<button class="main" data-place="1" ${canInf ? '' : 'disabled'}>Tomarlo</button><button data-place="0">Dejarlo libre</button>` : ''}<button data-a="discardTile">Descartar</button></div>`;
    return;
  }
  if (p?.kind === 'discovery') {
    const c = state.map[D.key(p.q, p.r)], k = discKnown(c), d = k != null ? D.DISCOVERIES[k] : null;
    if (!d) { el.innerHTML = '<div class="hint">🎁 ¡Un descubrimiento! <b>Abriendo…</b><small>Tu compu está juntando las llaves de los demás para verlo (solo vos lo vas a ver).</small></div>'; return; }
    el.innerHTML = `<div class="hint">🎁 ¡Un descubrimiento! <b>${d?.txt ?? ''}</b><small>Podés usarlo ahora o guardarlo boca abajo: vale ${D.DISC_VP} puntos al final.</small></div><div class="btns"><button class="main" data-disc="1">Usarlo</button><button data-disc="0">Guardarlo (${D.DISC_VP} ★)</button></div>`;
    return;
  }
  const colN = R.colonySpots(state, i).length;
  const tt = R.treatyTargets(state, i), at = R.allianceTargets(state, i);
  const extra = `${tt.length ? '<button id="aTreaty" title="Proponer embajadores a un vecino">🤝</button>' : ''}${at.length ? '<button id="aAlly" title="Proponer una alianza a quien ya tiene tus embajadores">🔗</button>' : ''}<button id="aCol" class="${mode === 'colonize' ? 'on' : ''}" ${colN ? '' : 'disabled'} title="Llevá población de tus pistas a planetas libres de tus sectores (no gasta acción)">🛸 Colonizar</button><button id="aTrade" title="Cambiá recursos (${D.SPECIES[P.species].trade} por 1)">⇄</button>`;
  if (p) {
    const txt = {
      explore: 'Podés explorar otra vez: tocá un lugar marcado',
      influence: `Influencia: te quedan ${p.left}. Tocá un sector libre marcado para tomarlo, o uno tuyo para soltarlo.`,
      research: `Investigar: te quedan ${p.left}. Elegí en el mercado.`,
      upgrade: `Mejorar: te quedan ${p.left} cambios de piezas. Usá el diseñador de naves.`,
      build: `Construir: te quedan ${p.left}. Tocá un sector tuyo marcado (amarillo).`,
      move: `Mover: te quedan ${p.left}. ${moveFrom ? 'Tocá el destino (naranja).' : 'Tocá un sector con naves tuyas.'}`,
    }[p.kind];
    const open = p.kind === 'research' ? '<button id="openRes">🔬 Mercado</button>' : p.kind === 'upgrade' ? '<button id="openDes">🛠 Diseñador</button>' : '';
    el.innerHTML = `<div class="hint">${txt}</div><div class="btns">${open}${extra}<button class="main" data-a="done">Listo</button></div>`;
    return;
  }
  const L = R.legalActions(state, i), has = w => L.some(a => a.type === 'action' && a.what === w);
  const can = R.discsLeft(state, i) > 0, ex = R.exploreTargets(state, i).length;
  el.innerHTML = `<div class="hint">${mode === 'explore' ? 'Tocá un lugar marcado del mapa para explorar' : mode === 'colonize' ? 'Tocá un planeta libre de tus sectores (marcados en verde)' : 'Tu turno: elegí una acción'}<small>Cada acción usa un disco: el mantenimiento pasaría de ${R.upkeep(state, i)} a ${D.UPKEEP[Math.min(D.UPKEEP.length - 1, R.discsOut(state, i) + 1)]} 🪙.</small></div>
    <div class="btns"><button id="aExp" class="${mode === 'explore' ? 'on' : ''}" ${can && ex ? '' : 'disabled'}>🔭 Explorar</button><button data-a="influence" ${can ? '' : 'disabled'}>📡 Influir</button><button data-act="research" ${has('research') ? '' : 'disabled'}>🔬 Investigar</button><button data-act="upgrade" ${has('upgrade') ? '' : 'disabled'}>🛠 Mejorar</button><button data-act="build" ${has('build') ? '' : 'disabled'}>🏗 Construir</button><button data-act="move" ${has('move') ? '' : 'disabled'}>🚀 Mover</button>${extra}<button data-a="pass">Pasar</button></div>`;
}
function renderLog() { $('#log').innerHTML = state.log.slice(-14).map(t => `<div>${esc(t)}</div>`).join(''); $('#log').scrollTop = 1e9; }

function winChanceAt(c, i) {
  const grp = side => side === 'N' ? [...new Set(c.npc.map(n => n.type))].map(t => ({ ...D.NPC[t], missiles: [], n: c.npc.filter(n => n.type === t).length })) : [...new Set(c.ships.filter(x => x.pl === side).map(x => x.type))].map(t => ({ ...R.blueprint(state.players[side], t), n: c.ships.filter(x => x.pl === side && x.type === t).length }));
  const foes = [...(c.npc.length ? grp('N') : []), ...[...new Set(c.ships.filter(x => x.pl !== i && !R.allied(state, x.pl, i)).map(x => x.pl))].flatMap(grp)];
  return winChance(grp(i), foes, rng, 200);
}
// ───────── botones ─────────
function pickPartner(title, txt, list, type) {
  modal(`<h2>${title}</h2><p class="mute">${txt}</p><div class="row">${list.map(j => `<button data-tr="${j}" style="border-color:${state.players[j].color}">Proponer a ${esc(state.players[j].name)}</button>`).join('')}</div><div class="row" style="justify-content:flex-end"><button data-close>Cancelar</button></div>`);
  $('#modalBox').onclick = ev => { const x = ev.target.closest('button'); if (!x) return; closeModal(); if (x.dataset.tr) act({ type, to: +x.dataset.tr }); };
}
$('#act').onclick = e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.id === 'aOver') return showOver();
  if (b.id === 'aExp') { mode = mode === 'explore' ? null : 'explore'; return render(); }
  if (b.id === 'aCol') { mode = mode === 'colonize' ? null : 'colonize'; return render(); }
  if (b.id === 'aTrade') return openTrade();
  if (b.id === 'openRes') return openResearch();
  if (b.id === 'openDes') return openDesigner();
  if (b.id === 'rotL' || b.id === 'rotR') { rotIx += b.id === 'rotR' ? 1 : 599; return render(); }
  if (b.dataset.place) { const p = state.pending, rots = R.validRotations(state, viewer(), p.t, p.q, p.r); return act({ type: 'place', rot: rots[rotIx % rots.length], inf: b.dataset.place === '1' }); }
  if (b.dataset.disc) return act({ type: 'discovery', use: b.dataset.disc === '1' });
  if (b.dataset.trade) return act({ type: 'trade', give: b.dataset.trade, get: 'creditos' });
  if (b.dataset.act) { mode = null; return act({ type: 'action', what: b.dataset.act }); }
  if (b.dataset.react) return act({ type: 'react', what: b.dataset.react });
  if (b.dataset.ret) return act({ type: 'retreat', to: b.dataset.ret.split(',').map(Number) });
  if (b.id === 'aTreaty') return pickPartner('🤝 Embajadores', `Cada uno suma 1 punto y ${D.AMB_INCOME} créditos por ronda. Si alguno mete naves en sectores del otro, rompe el acuerdo y queda como Traidor (−2 puntos).`, R.treatyTargets(state, viewer()), 'treaty');
  if (b.id === 'aAlly') return pickPartner('🔗 Alianza', 'Al final cada uno suma el promedio de los dos y, si la alianza tiene más puntos que nadie, ganan los dos. Si uno mete naves en sectores del otro, se rompe.', R.allianceTargets(state, viewer()), 'alliance');
  if (b.dataset.a) { mode = null; return act({ type: b.dataset.a }); }
};
if (innerWidth < 700) $('#me').classList.add('mini'); // en el celular, el panel propio empieza achicado (se abre tocando el título)
$('#me').onclick = e => { if (e.target.closest('h3')) { $('#me').classList.toggle('mini'); return; } const b = e.target.closest('button'); if (!b) return; if (b.id === 'seeBp') openDesigner(true); if (b.id === 'seeTech') openResearch(true); };
function openTrade() {
  const P = state.players[viewer()], rate = D.SPECIES[P.species].trade;
  modal(`<h2>Cambiar recursos</h2><p class="mute">${rate} de un recurso por 1 de otro, todas las veces que quieras en tu turno.</p>
    <div class="row">${D.RES.map(g => D.RES.filter(x => x !== g).map(t => `<button data-tg="${g}" data-tt="${t}" ${P.res[g] >= rate ? '' : 'disabled'}>${rate} ${EM[g]} → 1 ${EM[t]}</button>`).join('')).join('')}</div>
    <div class="row" style="justify-content:flex-end"><button data-close>Cerrar</button></div>`);
  modalFn = openTrade;
  $('#modalBox').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.close != null) return closeModal(); if (b.dataset.tg) { act({ type: 'trade', give: b.dataset.tg, get: b.dataset.tt }); openTrade(); } };
}
/** El mercado: tecnologías por rama (con el costo para vos) y, con las expansiones, desarrollos y evolución. */
function openResearch(viewOnly = false) {
  const i = viewer(), P = state.players[i], p = state.pending, can = !viewOnly && p?.kind === 'research' && p.left > 0 && myTurn();
  if (!viewOnly && !can && !(p?.kind === 'research' && myTurn())) { closeModal(); return; }
  const opts = can ? R.researchOptions(state, i) : [];
  const count = t => state.market.filter(x => x === t).length;
  const col = b => `<div style="flex:1;min-width:150px"><h3 style="font-size:13px;color:var(--cyan)">${D.BRANCH_NAME[b]} <small class="mute">(${P.techs[b].length}/7 · ${D.BRANCH_VP[Math.min(7, P.techs[b].length)]}★)</small></h3>
    ${Object.keys(D.TECHS).filter(t => D.TECHS[t].b === b && (count(t) || R.hasTech(P, t))).map(t => {
      const T = D.TECHS[t], own = R.hasTech(P, t), cost = R.techCost(P, t);
      return `<button data-tech="${t}" ${opts.includes(t) ? '' : 'disabled'} title="${esc(T.txt)}" style="display:block;width:100%;text-align:left;margin:4px 0;${own ? 'border-color:var(--gold)' : ''}"><b>${T.rare ? '✦ ' : ''}${esc(T.name)}</b> ${own ? '✔' : `<span class="mute">${cost} 🔷${cost < T.cost ? ` (de ${T.cost})` : ''}${count(t) > 1 ? ` · ×${count(t)}` : ''}</span>`}<br><small class="mute">${esc(T.txt)}</small></button>`;
    }).join('') || '<p class="mute">Nada en el mercado</p>'}</div>`;
  const exp = state.exp || [], devOk = can ? R.developOptions(state, i) : [], evoOk = can ? R.evolveOptions(state, i) : [];
  const card = (k, X, ok, owned, attr) => `<button ${attr}="${k}" ${ok ? '' : 'disabled'} title="${esc(X.txt)}" style="flex:1;min-width:150px;text-align:left;${owned ? 'border-color:var(--gold)' : ''}"><b>${esc(X.name)}</b> ${owned ? '✔' : `<span class="mute">${costTxt(X.cost)}</span>`}<br><small class="mute">${esc(X.txt)}</small></button>`;
  const devs = exp.includes('desarrollos') ? `<h3 style="font-size:13px;color:var(--cyan);margin-top:12px">🏗 Desarrollos <small class="mute">(se pagan con recursos de varios tipos; quedan ${state.devPile?.length ?? state.devPileCount ?? 0} en la pila)</small></h3><div style="display:flex;gap:6px;flex-wrap:wrap">${(state.devMarket || []).map(d => card(d, D.DEVELOPMENTS[d], devOk.includes(d), false, 'data-dev')).join('') || '<p class="mute">No quedan</p>'}${(P.devs || []).map(d => card(d, D.DEVELOPMENTS[d], false, true, 'data-dev')).join('')}</div>` : '';
  const evos = exp.includes('evolucion') ? `<h3 style="font-size:13px;color:var(--cyan);margin-top:12px">🧬 Evolución <small class="mute">(una vez cada una)</small></h3><div style="display:flex;gap:6px;flex-wrap:wrap">${Object.keys(D.EVOLUTIONS).map(e => card(e, D.EVOLUTIONS[e], evoOk.includes(e), (P.evos || []).includes(e), 'data-evo')).join('')}</div>` : '';
  modal(`<h2>🔬 Mercado</h2><p class="mute">Tenés ${P.res.ciencia} 🔷 · ${P.res.metal} 🟫 · ${P.res.creditos} 🪙. Cada tecnología de una rama abarata en 1 las siguientes de esa rama (sin bajar del mínimo). Con 4, 5, 6 y 7 en una rama sumás 1, 2, 3 y 5 puntos.${can ? ` Te quedan ${p.left}.` : ''}</p>
    <div style="max-height:62vh;overflow:auto"><div style="display:flex;gap:12px;flex-wrap:wrap">${D.BRANCHES.map(col).join('')}</div>${devs}${evos}</div>
    <div class="row" style="justify-content:flex-end">${p?.kind === 'research' && myTurn() && !viewOnly ? '<button class="main" data-done>Listo</button>' : ''}<button data-close>Cerrar</button></div>`, true);
  modalFn = () => openResearch(viewOnly);
  $('#modalBox').onclick = e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.close != null) return closeModal();
    if (b.dataset.done != null) { closeModal(); return act({ type: 'done' }); }
    const a = b.dataset.tech ? { type: 'research', tech: b.dataset.tech } : b.dataset.dev ? { type: 'develop', id: b.dataset.dev } : b.dataset.evo ? { type: 'evolve', id: b.dataset.evo } : null;
    if (a) { act(a); if (!net.mode || net.mode === 'host') { if (state.pending?.kind === 'research' && state.pending.left > 0) openResearch(); else closeModal(); } }
  };
}
/** El diseñador de naves: elegí un tipo, tocá una ranura y después la pieza que va ahí. */
function openDesigner(viewOnly = false) {
  const i = viewer(), P = state.players[i], p = state.pending, can = !viewOnly && p?.kind === 'upgrade' && p.left > 0 && myTurn();
  if (!viewOnly && !can && !(p?.kind === 'upgrade' && myTurn())) { closeModal(); return; }
  const types = D.SHIP_TYPES.filter(t => !D.SHIPS[t].tech || R.hasTech(P, D.SHIPS[t].tech));
  if (!types.includes(designShip)) designShip = types[0];
  const b = R.blueprint(P, designShip), bp = P.bp[designShip], parts = R.partsAvailable(P);
  const ups = can ? R.upgradeOptions(state, i).filter(u => u.ship === designShip && u.slot === designSlot) : [];
  const partTxt = id => { const x = D.PARTS[id]; return [x.guns && x.guns.map(d => DIE_EM[d]).join(''), x.missiles && '🚀' + x.missiles.map(d => DIE_EM[d]).join(''), x.comp && `+${x.comp} 🎯`, x.shield && `−${x.shield} 🛡`, x.hull && `+${x.hull} ❤`, x.move && `${x.move} ➜`, x.init && `+${x.init} ⚡ini`, x.e && `${x.e > 0 ? '+' : ''}${x.e} 🔋`].filter(Boolean).join(' '); };
  const stats = `🔋 energía ${b.energy} · ⚡ iniciativa ${b.init} · ➜ movimiento ${b.move} · ❤ casco ${b.hull} · 🎯 +${b.comp} · 🛡 −${b.shield} · cañones ${b.guns.map(d => DIE_EM[d]).join('') || '—'}${b.missiles.length ? ' · misiles ' + b.missiles.map(d => DIE_EM[d]).join('') : ''}`;
  modal(`<h2>🛠 Planos de naves</h2>
    <div class="row">${types.map(t => `<button data-ship="${t}" class="${t === designShip ? 'on' : ''}">${SHIP_EM[t]} ${D.SHIPS[t].name}</button>`).join('')}</div>
    <p class="mute" style="font-size:13px">${stats}<br>Cuesta ${R.buildCost(P, designShip)} 🟫 · tenés ${R.shipCount(state, i, designShip)} de ${D.SHIPS[designShip].max}.${can ? ` Te quedan ${p.left} cambios: tocá una ranura y después la pieza.` : ''}</p>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px">${bp.map((x, s) => `<button data-slot="${s}" class="${designSlot === s ? 'on' : ''}" ${can ? '' : 'disabled'} style="min-height:56px;font-size:12px">${x ? `<b>${esc(D.PARTS[x].name)}</b><br>${partTxt(x)}` : '<span class="mute">vacía</span>'}</button>`).join('')}</div>
    ${can && designSlot != null ? `<h3 style="font-size:13px;margin-top:12px">Piezas para la ranura ${designSlot + 1}</h3><div style="display:flex;gap:6px;flex-wrap:wrap">${[...parts, null].map(id => { const ok = ups.some(u => u.part === id); return `<button data-part="${id ?? ''}" ${ok ? '' : 'disabled'} style="font-size:12px" title="${ok ? '' : 'Dejaría la nave sin energía o sin motor (o ya está)'}">${id ? `<b>${esc(D.PARTS[id].name)}</b><br>${partTxt(id)}` : 'Vaciar'}</button>`; }).join('')}</div>` : ''}
    <div class="row" style="justify-content:flex-end">${p?.kind === 'upgrade' && myTurn() && !viewOnly ? '<button class="main" data-done>Listo</button>' : ''}<button data-close>Cerrar</button></div>`, true);
  modalFn = () => openDesigner(viewOnly);
  $('#modalBox').onclick = e => {
    const btn = e.target.closest('button'); if (!btn || btn.disabled) return;
    if (btn.dataset.close != null) return closeModal();
    if (btn.dataset.done != null) { closeModal(); return act({ type: 'done' }); }
    if (btn.dataset.ship) { designShip = btn.dataset.ship; designSlot = null; return openDesigner(viewOnly); }
    if (btn.dataset.slot != null) { designSlot = +btn.dataset.slot; return openDesigner(viewOnly); }
    if (btn.dataset.part != null) { act({ type: 'setPart', ship: designShip, slot: designSlot, part: btn.dataset.part || null }); designSlot = null; if (!net.mode || net.mode === 'host') { if (state.pending?.kind === 'upgrade' && state.pending.left > 0) openDesigner(); else closeModal(); } }
  };
}
function modal(html, wide = false) { modalFn = null; $('#modalBox').innerHTML = html; $('#modalBox').style.width = wide ? 'min(760px,100%)' : ''; $('#modal').classList.remove('hidden'); }
function closeModal() { modalFn = null; $('#modal').classList.add('hidden'); }
$('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };

// ───────── clics en el mapa ─────────
let down = null;
W.canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
W.canvas.addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || !state) return; down = null;
  const hit = W.pick(e.clientX, e.clientY); if (!hit?.key) return;
  const [q, r] = D.unkey(hit.key), me = viewer(), c = state.map[hit.key];
  if (!myTurn()) return;
  if (state.phase === 'bankrupt') { if (c?.owner === me) askConfirm({ icon: '🏳️', title: '¿Abandonar este sector?', text: 'Se van sus cubos de población y baja el mantenimiento.', yes: 'Sí, abandonarlo', no: 'No', danger: true }).then(ok => ok && act({ type: 'abandon', q, r })); return; }
  if (state.phase === 'retreat') { if (R.legalActions(state, me).some(a => a.type === 'retreat' && a.to[0] === q && a.to[1] === r)) act({ type: 'retreat', to: [q, r] }); return; }
  const p = state.pending;
  if ((mode === 'explore' && !p) || (p?.kind === 'explore' && p.t == null)) { if (R.exploreTargets(state, me).some(([a, b]) => a === q && b === r)) { mode = null; act({ type: 'explore', q, r }); } return; }
  if (p?.kind === 'influence') {
    if (R.claimTargets(state, me).some(([a, b]) => a === q && b === r)) return act({ type: 'claim', q, r });
    if (c?.owner === me && hit.key !== state.players[me].home) { askConfirm({ icon: '📡', title: '¿Soltar este sector?', text: 'Vuelve el disco de influencia y sus cubos de población vuelven a tus pistas.', yes: 'Sí, soltarlo', no: 'No', danger: true }).then(ok => ok && act({ type: 'abandon', q, r })); return; }
  }
  if (p?.kind === 'build') {
    const opts = R.buildOptions(state, me).filter(b => b.q === q && b.r === r); if (!opts.length) return;
    const P = state.players[me];
    modal(`<h2>🏗 Construir acá</h2><p class="mute">Tenés ${P.res.metal} 🟫.</p><div class="row">${opts.map((o, k) => `<button data-k="${k}">${SHIP_EM[o.what] || (o.what === 'orbital' ? '⭕' : '🗿')} ${D.SHIPS[o.what]?.name ?? D.STRUCTS[o.what].name} · ${R.buildCost(P, o.what)} 🟫</button>`).join('')}</div><div class="row" style="justify-content:flex-end"><button data-close>Cancelar</button></div>`);
    $('#modalBox').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; closeModal(); if (b.dataset.k != null) act({ type: 'build', ...opts[+b.dataset.k] }); };
    return;
  }
  if (p?.kind === 'move') {
    if (moveFrom && R.moveTargets(state, me, moveFrom.q, moveFrom.r, moveFrom.ship).some(([a, b]) => a === q && b === r)) { const m = moveFrom; moveFrom = null; return act({ type: 'move', q: m.q, r: m.r, ship: m.ship, to: [q, r] }); }
    const types = [...new Set(R.moveOptions(state, me).filter(m => m.q === q && m.r === r).map(m => m.ship))];
    if (!types.length) { moveFrom = null; return render(); }
    if (types.length === 1) { moveFrom = { q, r, ship: types[0] }; return render(); }
    modal(`<h2>¿Qué nave movés?</h2><div class="row">${types.map(t => `<button data-t="${t}">${SHIP_EM[t]} ${D.SHIPS[t].name} (movimiento ${R.blueprint(state.players[me], t).move})</button>`).join('')}</div><div class="row" style="justify-content:flex-end"><button data-close>Cancelar</button></div>`);
    $('#modalBox').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; closeModal(); if (b.dataset.t) { moveFrom = { q, r, ship: b.dataset.t }; render(); } };
    return;
  }
  if (mode === 'colonize' || (hit.kind === 'planet' && c?.owner === me)) {
    const spots = R.colonySpots(state, me).filter(s => s.q === q && s.r === r && (hit.sq == null || s.i === hit.sq || s.i === -1));
    if (!spots.length) return;
    if (spots.length === 1) return act({ type: 'colonize', ...spots[0] });
    modal(`<h2>¿Qué población llevás?</h2><div class="row">${spots.map((s, k) => `<button data-k="${k}">${EM[s.res]} ${D.RES_NAME[s.res]} (${s.i === -1 ? 'orbital' : 'planeta ' + (s.i + 1)})</button>`).join('')}</div><div class="row" style="justify-content:flex-end"><button data-close>Cancelar</button></div>`);
    $('#modalBox').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; closeModal(); if (b.dataset.k != null) act({ type: 'colonize', ...spots[+b.dataset.k] }); };
  }
});
// tooltip de cada sector
W.canvas.addEventListener('pointermove', e => {
  const tip = $('#tip'); if (!state || e.buttons) { tip.classList.add('hidden'); return; }
  const hit = W.pick(e.clientX, e.clientY), c = hit?.key && state.map[hit.key];
  if (!c) { tip.classList.add('hidden'); return; }
  const S = D.SECTOR[c.t], own = c.owner != null ? `<b style="color:${state.players[c.owner].color}">${esc(state.players[c.owner].name)}</b>` : 'libre';
  const ships = [...new Set(c.ships.map(s => s.pl))].map(pl => `<span style="color:${state.players[pl].color}">${D.SHIP_TYPES.map(t => [t, c.ships.filter(s => s.pl === pl && s.type === t).length]).filter(([, n]) => n).map(([t, n]) => SHIP_EM[t] + n).join(' ')}</span>`).join(' · ');
  const npc = c.npc.length ? `<br><span class="warn">${c.npc.map(n => D.NPC[n.type].name).join(', ')}</span>` : '';
  const title = S.core ? '<b>El Núcleo</b>' : S.home ? '<b>Mundo de origen</b>' : S.guardian ? '<b>Sector Guardián</b>' : S.nova ? '<b>Remanente de supernova</b>' : S.ancientWorld ? '<b>Mundo antiguo</b>' : `<b>Sector ${S.id}</b> · anillo ${S.ring}`;
  const warp = R.isWarp(state, c) ? '<br>⏳ Distorsión temporal: las naves del dueño tienen +2 de iniciativa y repiten los dados que fallan' : '';
  tip.innerHTML = `${title} · ★${S.vp}${S.art ? ' · artefacto (+1 ★)' : ''}<br>${own}<br>${S.sq.map((s, j) => `${EM[s.r] || '⚪'}${s.adv ? '✦' : ''}${c.pop[j] ? '●' : '○'}`).join(' ')}${c.orb ? ' · ⭕ orbital' : ''}${c.mono != null ? ' · 🗿 monolito' : ''}${ships ? '<br>' + ships : ''}${npc}${c.disc != null ? '<br>🎁 descubrimiento' : ''}${warp}`;
  tip.style.left = Math.min(innerWidth - 270, e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; tip.classList.remove('hidden');
});

// ───────── final ─────────
function showOver() {
  const res = nebulaGame.result(state);
  modal(`<h2>Resultados</h2>${res.ranking.map((x, k) => `<div class="kv" style="font-size:15px"><span><b style="color:${x.color}">${k + 1}. ${esc(x.name)}</b> <small class="mute">${Object.entries(x.breakdown).filter(([, v]) => v).map(([k2, v]) => `${k2} ${v}`).join(' · ')}</small></span><b style="white-space:nowrap;margin-left:10px">${res.winners.includes(x.seat) ? '🏆 ' : ''}${x.points} ★</b></div>`).join('')}
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button id="again" class="main">Otra partida</button><button data-close>Ver el mapa</button></div>`);
  $('#modalBox').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'again') { closeModal(); if (net.mode) net.leave(); openSetup(); } else closeModal(); };
  if (!state.statsSaved && net.mode !== 'client') { state.statsSaved = true; save(); recordGameEnd(nebulaGame, state, { opts: { short: state.short, exp: state.exp }, bots: seatBots.realBots(state.players.length), durationS: state.startedAt ? (Date.now() - state.startedAt) / 1000 : 0 }).catch(() => { }); }
}
function toast(t, color = '#7af0ff') { const el = document.createElement('div'); el.className = 'toast'; el.style.setProperty('--pc', color); el.textContent = t; document.body.appendChild(el); setTimeout(() => el.remove(), 2600); }

// ───────── ayuda ─────────
$('#btnHelp').onclick = () => openHelp(state);
$('#helpSetup').onclick = () => openHelp(null);
$('#help').addEventListener('click', e => { if (e.target.closest('[data-hclose]') || e.target.id === 'help') closeHelp(); const a = e.target.closest('a[href^="#h-"]'); if (a) { e.preventDefault(); document.querySelector(a.getAttribute('href'))?.scrollIntoView({ block: 'start', behavior: 'smooth' }); } });
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#help').classList.contains('hidden')) closeHelp(); });
$('#modalBox').addEventListener('click', e => { if (e.target.closest('[data-close]') && !e.target.closest('#again')) closeModal(); });
$('#btnMenu').onclick = () => {
  if (net.mode) { askConfirm({ icon: '🚪', title: '¿Salir de la sala?', text: net.mode === 'host' ? 'La partida queda guardada: la podés volver a abrir otro día con "Seguir la partida online guardada".' : 'Podés volver a entrar con el mismo código y tu mismo nombre.', yes: 'Sí, salir', no: 'Seguir jugando', danger: true }).then(ok => { if (ok) { net.leave(); state = null; openSetup(); } }); return; }
  askConfirm({ icon: '🏠', title: '¿Volver al inicio?', text: 'La partida queda guardada: la seguís con "Seguir la partida guardada".', yes: 'Sí, volver', no: 'Seguir jugando' }).then(ok => ok && openSetup());
};

// ───────── guardado ─────────
function save() {
  if (!state) return;
  try {
    if (!net.mode) localStorage.setItem(SAVE, JSON.stringify(state));
    else if (net.mode === 'host') localStorage.setItem(SAVE_ON, JSON.stringify({ state, code: net.code, seat: net.seat, lobby: net.lobby.map(({ name, color, bot }) => ({ name, color, ...(bot ? { bot } : {}) })) }));
  } catch { }
}
const loadJSON = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };

// ───────── pantalla de inicio ─────────
function openSetup() {
  $('#setup').classList.remove('hidden'); for (const s of ['#top', '#players', '#me', '#act', '#log']) $(s).classList.add('hidden');
  renderSetup();
}
const speciesSelect = (attr, v, exp, taken = []) => `<select ${attr} title="Especie">${['random', ...D.speciesFor(exp).filter(s => s === v || !taken.includes(s))].map(s => `<option value="${s}" ${v === s ? 'selected' : ''}>${s === 'random' ? '🎲 Al azar' : D.SPECIES[s].name}</option>`).join('')}</select>`;
function renderSetup() {
  const inRoom = net.inRoom, client = net.mode === 'client', o = client && roomOpts ? roomOpts : { short: setup.short, exp: setup.exp };
  $('#localBox').classList.toggle('hidden', setupMode !== 'local'); $('#onlineBox').classList.toggle('hidden', setupMode !== 'online');
  $('#modeTabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.mode === setupMode));
  $('#count').innerHTML = [2, 3, 4, 5, 6].map(n => `<button data-n="${n}" class="${n === setup.n ? 'on' : ''}">${n}</button>`).join('');
  $('#plist').innerHTML = setup.players.slice(0, setup.n).map((p, i) => `<div class="prow"><span class="chip num" style="--pc:${p.color}">${i + 1}</span><input data-name="${i}" value="${esc(p.name)}" maxlength="14">${speciesSelect(`data-sp="${i}"`, p.species, setup.exp)}${levelSelect(`data-lvl="${i}"`, p.bot)}</div>`).join('');
  $('#short').querySelectorAll('button').forEach(b => { b.classList.toggle('on', (b.dataset.short === '1') === !!o.short); b.disabled = client; });
  $('#exps').innerHTML = Object.entries(D.EXPANSIONS).map(([k, x]) => `<label class="opt"><input type="checkbox" data-exp="${k}" ${o.exp.includes(k) ? 'checked' : ''} ${client ? 'disabled' : ''}><span>${esc(x.name)}<small>${esc(x.txt)}</small></span></label>`).join('');
  $('#expCount').textContent = o.exp.length ? `(${o.exp.length})` : '';
  const sv = loadJSON(SAVE); $('#resume').classList.toggle('hidden', setupMode !== 'local' || !sv || sv.phase === 'over');
  // online
  const svo = loadJSON(SAVE_ON);
  $('#onJoin').classList.toggle('hidden', inRoom); $('#onRoom').classList.toggle('hidden', !inRoom);
  $('#resumeOnline').classList.toggle('hidden', !svo || svo.state?.phase === 'over' || !!net.mode);
  if (inRoom) {
    $('#roomCode').textContent = net.code;
    const host = net.mode === 'host' && !net.started;
    // cada uno elige su especie (sin repetir); las de los bots las elige quien creó la sala
    const sp = roomSpeciesList(), exp = client && roomOpts ? roomOpts.exp : setup.exp, open = !net.started;
    $('#roomPlayers').innerHTML = net.lobby.map((p, i) => { const mine = open && (i === net.seat || (host && p.bot)), taken = sp.filter((x, j) => j !== i && x !== 'random'); return `<div class="rp"><span class="chip num" style="--pc:${p.color};height:30px;width:30px">${i + 1}</span><span class="nm">${esc(p.name)}${i === net.seat ? ' <small class="mute">(vos)</small>' : ''}${i === 0 ? ' <small class="mute">· crea la sala</small>' : ''}</span>${mine ? speciesSelect(`data-rsp="${i}"`, sp[i] || 'random', exp, taken) : `<small class="mute">${roomSpeciesName(i)}</small>`}</div>`; }).join('');
    $('#roomWait').classList.toggle('hidden', net.mode !== 'client');
    decorateRoom($('#roomPlayers'), net);
  }
  $('#start').classList.toggle('hidden', setupMode === 'online' && net.mode !== 'host');
  $('#start').textContent = setupMode === 'online' ? 'Empezar con los de la sala' : 'Empezar partida';
  $('#optsBox').classList.toggle('hidden', setupMode === 'online' && net.mode === 'client' && !roomOpts);
}
/** La especie de cada asiento de la sala, en el orden de la sala ('random' si no eligió). */
const roomSpeciesList = () => (net.mode === 'client' ? roomOpts?.species || [] : net.lobby.map(p => roomSpecies[p.name] || 'random'));
const roomSpeciesName = i => { const s = roomSpeciesList()[i]; return s && s !== 'random' ? esc(D.SPECIES[s]?.name ?? '') : '🎲 al azar'; };
function sendOpts() {
  if (net.mode !== 'host' || net.started) return;
  // si se sacó la expansión de especies, las especies extra vuelven a "al azar"
  for (const k of Object.keys(roomSpecies)) if (!D.speciesFor(setup.exp).includes(roomSpecies[k])) delete roomSpecies[k];
  net.broadcast({ t: 'nb-opts', o: { short: setup.short, exp: setup.exp, species: roomSpeciesList() } });
}
/** Anfitrión: alguien (o él mismo, o por un bot) elige especie. Se rechaza si ya la tiene otro. */
function setRoomSpecies(seat, sp) {
  const p = net.lobby[seat]; if (!p || net.started) return;
  if (sp !== 'random' && (!D.speciesFor(setup.exp).includes(sp) || net.lobby.some((q, j) => j !== seat && roomSpecies[q.name] === sp))) { sendOpts(); return; }
  if (sp === 'random') delete roomSpecies[p.name]; else roomSpecies[p.name] = sp;
  sendOpts(); renderSetup();
}
$('#modeTabs').onclick = e => { const m = e.target.dataset.mode; if (!m) return; setupMode = m; if (m === 'local' && net.mode && !net.started) net.leave(); renderSetup(); };
$('#exps').onchange = e => { const k = e.target.dataset.exp; if (!k) return; setup.exp = e.target.checked ? [...new Set([...setup.exp, k])] : setup.exp.filter(x => x !== k); renderSetup(); sendOpts(); };
$('#count').onclick = e => { const b = e.target.closest('[data-n]'); if (b) { setup.n = +b.dataset.n; renderSetup(); } };
$('#plist').oninput = e => { const t = e.target; if (t.dataset.name != null) setup.players[t.dataset.name].name = t.value; if (t.dataset.lvl != null) setup.players[t.dataset.lvl].bot = t.value; if (t.dataset.sp != null) setup.players[t.dataset.sp].species = t.value; };
$('#plist').onchange = $('#plist').oninput;
$('#short').onclick = e => { const b = e.target.closest('[data-short]'); if (!b || b.disabled) return; setup.short = b.dataset.short === '1'; renderSetup(); sendOpts(); };
$('#roomPlayers').onclick = e => { roomBotClick(e, net, 'Bot'); };
$('#roomPlayers').onchange = e => {
  if (e.target.dataset.rsp != null) { const seat = +e.target.dataset.rsp; if (net.mode === 'host') setRoomSpecies(seat, e.target.value); else net.send({ t: 'nb-sp', s: e.target.value }); return; }
  bots.onOption(e);
};
$('#start').onclick = () => {
  try { localStorage.setItem('nebula-setup', JSON.stringify(setup)); } catch { }
  if (setupMode === 'online') return hostStart();
  const ps = setup.players.slice(0, setup.n), pool = D.speciesFor(setup.exp).filter(s => !ps.some(p => p.species === s));
  const species = ps.map(p => (p.species && p.species !== 'random' && D.speciesFor(setup.exp).includes(p.species) ? p.species : pool.splice(rng.int(pool.length), 1)[0] || 'humanos'));
  state = R.newGame({ players: ps.map(p => ({ name: p.name.trim() || 'Jugador', color: p.color })), short: setup.short, species, exp: setup.exp }, rng);
  state.botLevels = Object.fromEntries(ps.map((p, i) => [i, p.bot || null]));
  state.startedAt = Date.now();
  begin();
};
$('#resume').onclick = () => { const s = loadJSON(SAVE); if (!s) return; state = s; begin(); };
function begin() {
  $('#setup').classList.add('hidden'); for (const s of ['#top', '#players', '#me', '#act', '#log']) $(s).classList.remove('hidden');
  W.resetMap(); mode = null; rotIx = 0; moveFrom = null; animating = false; closeModal();
  const me = viewer(), a = (me / state.players.length) * Math.PI * 2; W.frame(a, R.maxRing(state));
  bots?.reset(); render(); save(); bots?.tick();
}

// ───────── online ─────────
const netMsg = t => ($('#netMsg').textContent = t || '');
function myName() { const n = $('#onName').value.trim(); if (n) try { localStorage.setItem('comarca-name', n); } catch { } return n; }
net.onStatus = netMsg;
net.onLobby = () => {
  if (!state || $('#setup').classList.contains('hidden') === false) renderSetup();
  if (state) { renderTop(); bots?.tick(); }
  if (net.mode === 'host') { if (!net.started) sendOpts(); else if (state) { net.pushState(state); save(); for (const hd of sec.hds) if (hd.active) hd.sync(state); } } // (quien volvió recibe sus llaves)
  autoSecret();
};
net.getState = () => state;
net.on('nb-opts', m => { roomOpts = m.o; renderSetup(); });
net.on('nb-sp', (m, seat) => { if (net.mode === 'host' && typeof m.s === 'string') setRoomSpecies(seat, m.s); }); // un jugador eligió su especie
// anfitrión: una jugada de un jugador (el asiento lo pone la red, no la jugada)
net.onAction = (seat, a) => { if (!state || !a || !R.allowed(state, seat, a)) return; const x = { ...a }; delete x.by; submit(seat, x); };
// cliente: llega el estado de la partida
net.onState = ({ state: st, fresh }) => {
  net.started = true;
  const prev = state; state = st;
  if (!prev || fresh || $('#setup').classList.contains('hidden') === false) begin(); else show(prev);
  autoSecret();
};
net.onWatcher = name => toast(`${name} está mirando la partida`, '#ffd166');
net.onHostLeft = () => toast('Se fue quien llevaba la partida: buscando nuevo anfitrión…', '#ffd166');
net.onBecameHost = () => { toast('Ahora llevás vos la partida', '#06d6a0'); sec.becameHost(net.hostSeat); save(); bots?.tick(); };
async function hostStart() {
  if (net.lobby.length < 2) return netMsg('Hacen falta al menos 2 jugadores en la sala.');
  net.markStarted();
  netMsg('Armando la mesa: cada jugador pone su parte del azar…');
  const all = D.speciesFor(setup.exp), chosen = roomSpeciesList(), pool = all.filter(s => !chosen.includes(s));
  const species = chosen.map(s => (s !== 'random' && all.includes(s) ? s : pool.splice(Math.floor(Math.random() * pool.length), 1)[0] || 'humanos'));
  const players = net.lobby.map(({ name, color }) => ({ name, color })), opts = { short: setup.short, exp: [...setup.exp], species };
  const st = await sec.hostStart({ opts, players }, (r, extra = {}) => R.newGame({ ...opts, players, ...extra }, r)); // con una sola persona (y bots) usa el azar de siempre
  st.startedAt = Date.now();
  netMsg(''); state = st; begin();
  net.pushState(state, true);
  for (const hd of sec.hds) if (hd.active) hd.sync(state); // lo que ya arranca en una mano (la reputación de Áureo, el descubrimiento de los Místicos)
}
$('#createRoom').onclick = () => { roomSpecies = {}; net.createRoom(myName()); };
$('#joinRoom').onclick = () => net.joinRoom(myName(), $('#joinCode').value);
$('#joinCode').onkeydown = e => { if (e.key === 'Enter') net.joinRoom(myName(), $('#joinCode').value); };
$('#resumeOnline').onclick = () => {
  const sv = loadJSON(SAVE_ON); if (!sv) return;
  const name = myName() || sv.lobby[sv.seat]?.name; if (!name) return netMsg('Poné tu nombre primero.');
  sv.lobby[sv.seat].name = name;
  net.createRoom(name, { code: sv.code, lobby: sv.lobby, seat: sv.seat });
  state = sv.state; begin();
  toast(`Sala abierta de nuevo: código ${net.code}. Cada uno entra con su mismo nombre.`, '#06d6a0');
  setTimeout(() => toast('Esta parte de la partida sigue con el azar de la compu del anfitrión (sin azar compartido).', '#ffd166'), 2800);
};
$('#copyLink').onclick = async () => {
  const url = `${location.origin}${location.pathname}?sala=${net.code}`;
  try { await navigator.clipboard.writeText(url); $('#copyLink').textContent = '¡Copiado!'; setTimeout(() => ($('#copyLink').textContent = 'Copiar link'), 1500); } catch { prompt('Copiá este link:', url); }
};
try { $('#onName').value = localStorage.getItem('comarca-name') || ''; } catch { }
{ const sala = new URLSearchParams(location.search).get('sala'); if (sala) { $('#joinCode').value = sala.toUpperCase(); setupMode = 'online'; } }

// ───────── bots ─────────
/** Lo que ve un bot: la vista de su asiento con lo que abrió la compu que lo maneja (su reputación y el descubrimiento que tiene que elegir). */
function botView(st, seat) {
  const v = nebulaGame.view(st, seat); if (!st?.mental) return v;
  v.players[seat].rep = v.players[seat].rep.map(x => (typeof x === 'object' ? repKnown(x) ?? x : x));
  if (st.pending?.kind === 'discovery' && st.cur === seat) { const c = v.map[D.key(st.pending.q, st.pending.r)], k = discKnown(st.map[D.key(st.pending.q, st.pending.r)]); if (c && k != null) c.disc = k; }
  return v;
}
bots = startBots({ view: botView, loadGame: async () => nebulaGame, getState: () => state, levelOf: seat => botLevel(seat), submit: (seat, a) => submit(seat, a), active: () => !!state && !animating && net.mode !== 'client' && $('#setup').classList.contains('hidden'), delayMs: 600 });
setInterval(() => { bots.tick(); autoSecret(); }, 1200); // (también cuando nadie toca nada: llegan llaves, se cumple la espera de un desconectado)

// ───────── loop ─────────
let last = performance.now(), t0 = last;
function loop(now) { const dt = Math.min(0.05, (now - last) / 1000); last = now; W.animate(dt, (now - t0) / 1000, state && state.phase !== 'over' ? R.actors(state)[0] : -1); requestAnimationFrame(loop); }
requestAnimationFrame(loop);
openSetup();
W.crew.setPlayers(setup.players.slice(0, setup.n));
// los modelos de las naves: cuando terminan de cargar, el mapa se vuelve a armar con ellos
preload(Object.values(MODEL_URLS)).then(() => { if (state && !animating) { W.resetMap(); render(); } });

if (new URLSearchParams(location.search).has('debug')) window.nebula = { R, D, W, net, sec, get state() { return state; }, set state(s) { state = s; render(); }, act, submit, render };

bootAfterFrames(); // cuando ya dibujó el primer cuadro, se va la pantalla de carga
