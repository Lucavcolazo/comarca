// games/nebula/main.js — Nébula: la pantalla de inicio, el HUD, los clics sobre el holograma, los bots y el guardado.
// Etapa 1: partidas en la misma compu (personas y bots). El 3D está en world.js; las reglas, en rules.js.
import * as R from './rules.js';
import * as D from './data.js';
import * as W from './world.js';
import { renderPicker } from '../../core/picker.js?v=1';
import { recordGameEnd, mountStatsButton } from '../../core/statsui.js?v=2';
import { levelSelect, startBots } from '../../core/ai/ui.js?v=2';
import { createRng } from '../../core/rng.js';
import { LEVEL_NAME } from '../../core/ai/bot.js?v=2';
import nebulaGame from './index.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const PALETTE = ['#4cc9f0', '#f72585', '#ffd166', '#06d6a0', '#ff7b54', '#b388ff'];
const NAMES = ['Ana', 'Beto', 'Caro', 'Dani', 'Eli', 'Fede'];
const EM = { metal: '🟫', ciencia: '🔷', creditos: '🪙' };
const SAVE = 'nebula-save-v1';
const rng = createRng();
renderPicker('nebula'); mountStatsButton('nebula');

let state = null, bots = null, mode = null, rotIx = 0, tradeGive = null;
let setup = { n: 4, short: false, players: NAMES.map((name, i) => ({ name, color: PALETTE[i], bot: i === 0 ? '' : 'medio' })) };
try { const s = JSON.parse(localStorage.getItem('nebula-setup') || 'null'); if (s) setup = { ...setup, ...s }; } catch { }

// ───────── sonido (sintetizado, sin archivos) ─────────
let AC = null;
function beep(f = 660, d = 0.12, type = 'sine', g = 0.05, slide = 0) {
  try {
    AC ||= new AudioContext(); const o = AC.createOscillator(), v = AC.createGain(), t = AC.currentTime;
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(f * slide, t + d);
    v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(v).connect(AC.destination); o.start(t); o.stop(t + d + 0.02);
  } catch { }
}
const sfx = { click: () => beep(1200, 0.05, 'square', 0.015), explore: () => { beep(320, 0.5, 'sine', 0.05, 2.2); beep(640, 0.6, 'triangle', 0.02, 1.5); }, claim: () => beep(880, 0.25, 'triangle', 0.05, 1.3), colonize: () => { beep(520, 0.15, 'sine', 0.05); setTimeout(() => beep(780, 0.2, 'sine', 0.04), 90); }, bad: () => beep(180, 0.3, 'sawtooth', 0.03, 0.7), round: () => [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, 0.35, 'triangle', 0.04), i * 110)) };
document.addEventListener('click', e => { if (e.target.closest('button')) sfx.click(); }, true);

// ───────── quién mira ─────────
const isBot = i => !!state?.botLevels?.[i];
/** La mano que se ve es la de una persona: la que tiene que jugar, o la primera persona de la mesa. */
function viewer() {
  if (!state) return 0;
  const a = R.actors(state).find(i => !isBot(i)); if (a != null) return a;
  const h = state.players.findIndex((_, i) => !isBot(i)); return h < 0 ? 0 : h;
}
const myTurn = () => state && state.phase !== 'over' && R.actors(state).includes(viewer()) && !isBot(viewer());

// ───────── jugar ─────────
function play(seat, a) {
  if (!state || state.phase === 'over' || !R.allowed(state, seat, a)) return false;
  const next = R.applyAction(state, { ...a, by: seat }, rng);
  if (next === state) { sfx.bad(); return false; }
  const prev = state; state = next; state.botLevels = prev.botLevels;
  onEvents(state.events);
  if (prev.round !== state.round) { sfx.round(); toast(state.phase === 'over' ? 'Fin de la partida' : `Ronda ${state.round}`); }
  mode = state.pending?.kind === 'explore' ? 'placing' : mode === 'placing' ? null : mode;
  if (state.pending?.kind !== 'explore') rotIx = 0;
  bots?.observe(a);
  save(); render();
  if (state.phase === 'over') setTimeout(showOver, 900);
  return true;
}
const act = a => play(viewer(), a);
function onEvents(evs) {
  for (const e of evs || []) {
    if (e.kind === 'explore') sfx.explore();
    else if (e.kind === 'claim' || (e.kind === 'place' && e.inf)) sfx.claim();
    else if (e.kind === 'colonize') sfx.colonize();
  }
}

// ───────── dibujar ─────────
function render() {
  if (!state) return;
  const colors = state.players.map(p => p.color), me = viewer();
  W.crew.setPlayers(state.players);
  W.renderMap(state, colors);
  // el sector que se está por poner
  const p = state.pending;
  if (p?.kind === 'explore' && myTurn()) { const rots = R.validRotations(state, me, p.t, p.q, p.r); W.setGhost(p.t, p.q, p.r, rots.length ? rots[rotIx % rots.length] : 0, colors); }
  else W.setGhost(null);
  // marcas según lo que se está haciendo
  let marks = [];
  if (myTurn() && state.phase === 'actions') {
    if (mode === 'explore') marks = R.exploreTargets(state, me).map(([q, r]) => ({ q, r, kind: 'explore' }));
    if (p?.kind === 'influence' && p.left > 0 && R.discsLeft(state, me) > 0) marks = R.claimTargets(state, me).map(([q, r]) => ({ q, r, kind: 'claim', color: state.players[me].color }));
    if (mode === 'colonize') marks = [...new Set(R.colonySpots(state, me).map(s => D.key(s.q, s.r)))].map(k => { const [q, r] = D.unkey(k); return { q, r, kind: 'colony', color: '#06d6a0' }; });
  }
  if (state.phase === 'bankrupt' && R.actors(state).includes(me) && !isBot(me)) marks = R.owned(state, me).map(k => { const [q, r] = D.unkey(k); return { q, r, kind: 'abandon', color: '#ff7b54' }; });
  W.setMarks(marks);
  renderTop(); renderMe(); renderAct(); renderLog();
}
function renderTop() {
  $('#round').textContent = state.phase === 'over' ? 'FIN' : `RONDA ${state.round}/${state.rounds}`;
  $('#players').innerHTML = state.players.map((P, i) => {
    const flow = R.production(state, i).creditos - R.upkeep(state, i);
    return `<div class="pl panel ${R.actors(state).includes(i) ? 'cur' : ''}" style="--pc:${P.color}"><div class="nm"><span style="color:${P.color}">●</span> ${esc(P.name)}${isBot(i) ? ` <small class="mute">🤖 ${LEVEL_NAME[state.botLevels[i]]}</small>` : ''}${P.passed ? ' <small class="mute">· pasó</small>' : ''}</div>
      <div class="st"><span title="Puntos">★ <b>${R.vp(state, i)}</b></span><span title="Créditos">🪙 <b>${P.res.creditos}</b></span><span title="Créditos por ronda (ingreso − mantenimiento)" class="${flow < 0 ? 'warn' : ''}">${flow >= 0 ? '+' : ''}${flow}/ronda</span><span title="Discos de influencia libres">◉ <b>${R.discsLeft(state, i)}</b></span></div></div>`;
  }).join('');
}
function renderMe() {
  const i = viewer(), P = state.players[i], prod = R.production(state, i), up = R.upkeep(state, i);
  const nextUp = D.UPKEEP[Math.min(D.UPKEEP.length - 1, R.discsOut(state, i) + 1)];
  $('#me').style.setProperty('--pc', P.color);
  $('#me').innerHTML = `<h3>IMPERIO DE ${esc(P.name).toUpperCase()}</h3>
    <div class="res">${D.RES.map(r => `<div title="${D.RES_NAME[r]}: tenés ${P.res[r]} y producís ${prod[r]} por ronda (${P.k[r]} cubos en el mapa)"><small>${EM[r]} ${D.RES_NAME[r]}</small><b>${P.res[r]}</b><small>+${prod[r]}/ronda</small></div>`).join('')}</div>
    <div class="kv"><span>Mantenimiento ahora</span><b class="${up > prod.creditos ? 'warn' : ''}">${up} 🪙</b></div>
    <div class="kv"><span>Con un disco más</span><b>${nextUp} 🪙</b></div>
    <div class="kv"><span>Discos libres</span><b>${R.discsLeft(state, i)} de ${P.discs}</b></div>
    <div class="kv"><span>Naves colonia</span><b>${'🛸'.repeat(Math.max(0, P.colony - P.colonyUsed))}${'<span style="opacity:.3">🛸</span>'.repeat(P.colonyUsed)}</b></div>
    <div class="kv"><span>Descubrimientos guardados</span><b>${P.kept.length} (${P.kept.length * D.DISC_VP} ★)</b></div>`;
}
function renderAct() {
  const el = $('#act'), i = viewer(), P = state.players[i], p = state.pending;
  if (state.phase === 'over') { el.innerHTML = `<div class="hint">Terminó la partida</div><div class="btns"><button class="main" id="aOver">Ver resultados</button></div>`; return; }
  if (state.phase === 'bankrupt') {
    if (!R.actors(state).includes(i) || isBot(i)) { el.innerHTML = `<div class="hint">Quiebra: ${R.actors(state).map(x => esc(state.players[x].name)).join(', ')} tiene que pagar el mantenimiento…</div>`; return; }
    const L = R.legalActions(state, i);
    el.innerHTML = `<div class="hint"><b class="warn">¡No te alcanzan los créditos!</b> Te faltan ${-P.res.creditos} 🪙<small>Cambiá recursos por créditos o tocá un sector tuyo (naranja) para abandonarlo.</small></div><div class="btns">${L.filter(a => a.type === 'trade').map(a => `<button data-trade="${a.give}">${D.START.trade} ${EM[a.give]} → 1 🪙</button>`).join('')}${L.some(a => a.type === 'settle') ? '<button data-a="settle">Quedarse en cero</button>' : ''}</div>`;
    return;
  }
  if (!myTurn()) { const who = state.players[state.cur]; el.innerHTML = `<div class="hint">Turno de <b style="color:${who.color}">${esc(who.name)}</b>${isBot(state.cur) ? ' 🤖 pensando…' : ''}</div>`; return; }
  if (p?.kind === 'explore') {
    const S = D.SECTOR[p.t], rots = R.validRotations(state, i, p.t, p.q, p.r), canInf = !S.def && R.discsLeft(state, i) > 0;
    const what = [S.vp && `★${S.vp}`, S.sq.length && `${S.sq.length} planeta${S.sq.length > 1 ? 's' : ''}`, S.art && 'artefacto', S.disc && 'descubrimiento', S.def === 'ancient' && '<span class="warn">Antiguos (no se puede tomar todavía)</span>'].filter(Boolean).join(' · ');
    el.innerHTML = `<div class="hint">Encontraste un sector del anillo ${S.ring}: ${what}<small>${rots.length ? 'Giralo para que sus agujeros de gusano conecten con tu territorio.' : 'No hay forma de girarlo para que conecte: solo se puede descartar.'}</small></div>
      <div class="btns">${rots.length > 1 ? '<button id="rotL">⟲</button><button id="rotR">⟳</button>' : ''}${rots.length ? `<button class="main" data-place="1" ${canInf ? '' : 'disabled'} title="Lo tomás con un disco de influencia (sube el mantenimiento)">Tomarlo</button><button data-place="0">Dejarlo libre</button>` : ''}<button data-a="discardTile">Descartar</button></div>`;
    return;
  }
  if (p?.kind === 'discovery') {
    const c = state.map[D.key(p.q, p.r)], d = D.DISCOVERIES[c.disc];
    el.innerHTML = `<div class="hint">🎁 ¡Un descubrimiento! <b>${d.txt}</b><small>Podés usarlo ahora o guardarlo boca abajo: vale ${D.DISC_VP} puntos al final.</small></div><div class="btns"><button class="main" data-disc="1">Usarlo</button><button data-disc="0">Guardarlo (${D.DISC_VP} ★)</button></div>`;
    return;
  }
  const colN = R.colonySpots(state, i).length ? Math.min(P.colony - P.colonyUsed, 99) : 0;
  const trade = `<button id="aTrade" title="Cambiá ${D.START.trade} de un recurso por 1 de otro">⇄ Cambiar</button>`;
  const col = `<button id="aCol" class="${mode === 'colonize' ? 'on' : ''}" ${colN ? '' : 'disabled'} title="Llevá población de tus pistas a planetas libres de tus sectores (no gasta acción)">🛸 Colonizar</button>`;
  if (p?.kind === 'influence') {
    el.innerHTML = `<div class="hint">Influencia: te quedan ${p.left} movimiento${p.left === 1 ? '' : 's'}<small>Tocá un sector libre marcado para tomarlo, o uno tuyo para soltarlo.</small></div><div class="btns">${col}${trade}<button class="main" data-a="done">Listo</button></div>`;
    return;
  }
  const can = R.discsLeft(state, i) > 0, ex = R.exploreTargets(state, i).length;
  el.innerHTML = `<div class="hint">${mode === 'explore' ? 'Tocá un lugar marcado del mapa para explorar' : mode === 'colonize' ? 'Tocá un planeta libre de tus sectores (marcados en verde)' : 'Tu turno: elegí una acción'}<small>Cada acción usa un disco de influencia (este turno, el mantenimiento pasaría a ${D.UPKEEP[Math.min(D.UPKEEP.length - 1, R.discsOut(state, i) + 1)]} 🪙).</small></div>
    <div class="btns"><button id="aExp" class="${mode === 'explore' ? 'on' : ''}" ${can && ex ? '' : 'disabled'}>🔭 Explorar</button><button data-a="influence" ${can ? '' : 'disabled'}>📡 Influir</button>${col}${trade}<button data-a="pass">Pasar</button></div>`;
}
function renderLog() { $('#log').innerHTML = state.log.slice(-14).map(t => `<div>${esc(t)}</div>`).join(''); $('#log').scrollTop = 1e9; }

// ───────── botones ─────────
$('#act').onclick = e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.id === 'aOver') return showOver();
  if (b.id === 'aExp') { mode = mode === 'explore' ? null : 'explore'; return render(); }
  if (b.id === 'aCol') { mode = mode === 'colonize' ? null : 'colonize'; return render(); }
  if (b.id === 'aTrade') return openTrade();
  if (b.id === 'rotL' || b.id === 'rotR') { rotIx += b.id === 'rotR' ? 1 : -1 + 600; return render(); }
  if (b.dataset.place) { const p = state.pending, rots = R.validRotations(state, viewer(), p.t, p.q, p.r); return act({ type: 'place', rot: rots[rotIx % rots.length], inf: b.dataset.place === '1' }); }
  if (b.dataset.disc) return act({ type: 'discovery', use: b.dataset.disc === '1' });
  if (b.dataset.trade) return act({ type: 'trade', give: b.dataset.trade, get: 'creditos' });
  if (b.dataset.a) { mode = null; return act({ type: b.dataset.a }); }
};
function openTrade() {
  const P = state.players[viewer()];
  modal(`<h2>Cambiar recursos</h2><p class="mute">${D.START.trade} de un recurso por 1 de otro, todas las veces que quieras en tu turno.</p>
    <div class="row">${D.RES.map(g => D.RES.filter(x => x !== g).map(t => `<button data-tg="${g}" data-tt="${t}" ${P.res[g] >= D.START.trade ? '' : 'disabled'}>${D.START.trade} ${EM[g]} → 1 ${EM[t]}</button>`).join('')).join('')}</div>
    <div class="row" style="justify-content:flex-end"><button data-close>Cerrar</button></div>`);
  $('#modalBox').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.close != null) return closeModal(); if (b.dataset.tg) { act({ type: 'trade', give: b.dataset.tg, get: b.dataset.tt }); openTrade(); } };
}
function modal(html) { $('#modalBox').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); }
$('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };

// ───────── clics en el mapa ─────────
let down = null;
W.canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
W.canvas.addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || !state) return; down = null;
  const hit = W.pick(e.clientX, e.clientY); if (!hit) return;
  const [q, r] = D.unkey(hit.key), me = viewer();
  if (state.phase === 'bankrupt' && !isBot(me) && R.actors(state).includes(me)) { if (state.map[hit.key]?.owner === me && confirm('¿Abandonar este sector? Se van sus cubos y baja el mantenimiento.')) act({ type: 'abandon', q, r }); return; }
  if (!myTurn()) return;
  const p = state.pending;
  if (mode === 'explore' && !p) { if (R.exploreTargets(state, me).some(([a, b]) => a === q && b === r)) { mode = null; act({ type: 'explore', q, r }); } return; }
  if (p?.kind === 'influence') {
    if (R.claimTargets(state, me).some(([a, b]) => a === q && b === r)) return act({ type: 'claim', q, r });
    if (state.map[hit.key]?.owner === me && hit.key !== state.players[me].home && confirm('¿Soltar este sector? Vuelve el disco y sus cubos.')) return act({ type: 'abandon', q, r });
  }
  if (mode === 'colonize' || (hit.kind === 'planet' && state.map[hit.key]?.owner === me)) {
    const spots = R.colonySpots(state, me).filter(s => s.q === q && s.r === r && (hit.sq == null || s.i === hit.sq));
    if (!spots.length) return;
    if (spots.length === 1 || new Set(spots.map(s => s.i)).size === 1 && spots.length === 1) return act({ type: 'colonize', ...spots[0] });
    // un planeta gris (o varios): elegir qué población llevar
    modal(`<h2>¿Qué población llevás?</h2><div class="row">${spots.map((s, k) => `<button data-k="${k}">${EM[s.res]} ${D.RES_NAME[s.res]} (planeta ${s.i + 1})</button>`).join('')}</div><div class="row" style="justify-content:flex-end"><button data-close>Cancelar</button></div>`);
    $('#modalBox').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; closeModal(); if (b.dataset.k != null) act({ type: 'colonize', ...spots[+b.dataset.k] }); };
  }
});
// tooltip de cada sector
W.canvas.addEventListener('pointermove', e => {
  const tip = $('#tip'); if (!state || e.buttons) { tip.classList.add('hidden'); return; }
  const hit = W.pick(e.clientX, e.clientY), c = hit && state.map[hit.key];
  if (!c) { tip.classList.add('hidden'); return; }
  const S = D.SECTOR[c.t], own = c.owner != null ? `<b style="color:${state.players[c.owner].color}">${esc(state.players[c.owner].name)}</b>` : 'libre';
  tip.innerHTML = `${S.core ? '<b>El Núcleo</b>' : S.home ? '<b>Mundo de origen</b>' : S.guardian ? '<b>Sector Guardián</b>' : `<b>Sector ${S.id}</b> · anillo ${S.ring}`} · ★${S.vp}${S.art ? ' · artefacto (+1 ★)' : ''}<br>${own}<br>${S.sq.map((s, j) => `${EM[s.r] || '⚪'}${s.adv ? '✦' : ''}${c.pop[j] ? '●' : '○'}`).join(' ')}${c.def ? `<br><span class="warn">Defendido (${{ ancient: 'Antiguos', guardian: 'Guardián', core: 'defensa del Núcleo' }[c.def]})</span>` : ''}${c.disc != null ? '<br>🎁 descubrimiento' : ''}`;
  tip.style.left = Math.min(innerWidth - 270, e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; tip.classList.remove('hidden');
});

// ───────── final ─────────
function showOver() {
  const res = nebulaGame.result(state);
  modal(`<h2>Resultados</h2>${res.ranking.map((x, k) => `<div class="kv" style="font-size:15px"><span><b style="color:${x.color}">${k + 1}. ${esc(x.name)}</b> <small class="mute">${Object.entries(x.breakdown).filter(([, v]) => v).map(([k2, v]) => `${k2} ${v}`).join(' · ')}</small></span><b>${x.points} ★</b></div>`).join('')}
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button id="again" class="main">Otra partida</button><button data-close>Ver el mapa</button></div>`);
  $('#modalBox').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'again') { closeModal(); openSetup(); } else closeModal(); };
  if (!state.statsSaved) { state.statsSaved = true; save(); recordGameEnd(nebulaGame, state, { opts: { short: state.short }, bots: Object.fromEntries(Object.entries(state.botLevels || {}).filter(([, v]) => v)) }).catch(() => { }); }
}
function toast(t, color = '#7af0ff') { const el = document.createElement('div'); el.className = 'toast'; el.style.setProperty('--pc', color); el.textContent = t; document.body.appendChild(el); setTimeout(() => el.remove(), 2600); }

// ───────── ayuda ─────────
$('#btnHelp').onclick = () => modal(`<h2>Cómo se juega</h2>
  <p><b>Objetivo:</b> tener más puntos (★) al final de la última ronda: cada sector que controlás vale su ★, los artefactos +1 y los descubrimientos guardados ${D.DISC_VP}.</p>
  <p><b>En tu turno</b> hacés una acción o pasás. <b>🔭 Explorar</b>: das vuelta un sector nuevo al lado de uno tuyo (por un lado con agujero de gusano), lo girás para que conecte y decidís si lo tomás. <b>📡 Influir</b>: hasta 2 veces, tomás un sector libre conectado a los tuyos o soltás uno; además recuperás 2 naves colonia.</p>
  <p><b>🛸 Colonizar</b> (gratis): llevás un cubo de población a un planeta libre de tus sectores. Cada cubo que sale de su pista hace que produzcas más de ese recurso.</p>
  <p><b>El costo:</b> cada acción y cada sector usan un disco de influencia. Al final de la ronda pagás un mantenimiento en créditos que crece con los discos usados. Si no te alcanza, entrás en quiebra y tenés que cambiar recursos o abandonar sectores.</p>
  <p><b>Pasar:</b> el primero que pasa cobra ${D.PASS_BONUS} 🪙 y empieza la ronda siguiente.</p>
  <p class="mute">Los sectores con Antiguos, Guardianes y el Núcleo están defendidos: se van a poder conquistar cuando lleguen las naves y el combate (etapa 2).</p>
  <p class="mute">Mouse: arrastrá para mover, rueda para acercar, botón derecho para girar.</p>
  <div class="row" style="justify-content:flex-end"><button data-close>Cerrar</button></div>`);
$('#modalBox').addEventListener('click', e => { if (e.target.closest('[data-close]') && !e.target.closest('#again')) closeModal(); });
$('#btnMenu').onclick = () => { if (confirm('¿Volver al inicio? La partida queda guardada.')) openSetup(); };

// ───────── inicio y guardado ─────────
function save() { try { localStorage.setItem(SAVE, JSON.stringify(state)); } catch { } }
function openSetup() {
  $('#setup').classList.remove('hidden'); for (const s of ['#top', '#me', '#act', '#log']) $(s).classList.add('hidden');
  let saved = null; try { saved = JSON.parse(localStorage.getItem(SAVE) || 'null'); } catch { }
  $('#resume').classList.toggle('hidden', !saved || saved.phase === 'over');
  renderSetup();
}
function renderSetup() {
  $('#count').innerHTML = [2, 3, 4, 5, 6].map(n => `<button data-n="${n}" class="${n === setup.n ? 'on' : ''}">${n}</button>`).join(' ');
  $('#plist').innerHTML = setup.players.slice(0, setup.n).map((p, i) => `<div class="prow"><span class="dot" style="color:${p.color};background:${p.color}"></span><input data-name="${i}" value="${esc(p.name)}" maxlength="14">${levelSelect(`data-lvl="${i}"`, p.bot)}</div>`).join('');
  $('#short').checked = setup.short;
}
$('#count').onclick = e => { const b = e.target.closest('[data-n]'); if (b) { setup.n = +b.dataset.n; renderSetup(); } };
$('#plist').oninput = e => { const i = e.target.dataset.name ?? e.target.dataset.lvl; if (i == null) return; if (e.target.dataset.name != null) setup.players[i].name = e.target.value; else setup.players[i].bot = e.target.value; };
$('#plist').onchange = $('#plist').oninput;
$('#short').onchange = e => { setup.short = e.target.checked; };
$('#start').onclick = () => {
  try { localStorage.setItem('nebula-setup', JSON.stringify(setup)); } catch { }
  const ps = setup.players.slice(0, setup.n).map(p => ({ name: p.name.trim() || 'Jugador', color: p.color }));
  state = R.newGame({ players: ps, short: setup.short }, rng);
  state.botLevels = Object.fromEntries(setup.players.slice(0, setup.n).map((p, i) => [i, p.bot || null]));
  state.startedAt = Date.now();
  begin();
};
$('#resume').onclick = () => { try { state = JSON.parse(localStorage.getItem(SAVE)); } catch { return; } begin(); };
function begin() {
  $('#setup').classList.add('hidden'); for (const s of ['#top', '#me', '#act', '#log']) $(s).classList.remove('hidden');
  W.resetMap(); mode = null; rotIx = 0;
  const me = viewer(), a = (me / state.players.length) * Math.PI * 2; W.frame(a);
  bots?.reset(); render(); save();
}
bots = startBots({ loadGame: async () => nebulaGame, getState: () => state, levelOf: seat => state?.botLevels?.[seat] || null, submit: (seat, a) => play(seat, a), active: () => !!state && $('#setup').classList.contains('hidden'), delayMs: 600 });
setInterval(() => bots.tick(), 1200);

// ───────── loop ─────────
let last = performance.now(), t0 = last;
function loop(now) { const dt = Math.min(0.05, (now - last) / 1000); last = now; W.animate(dt, (now - t0) / 1000, state && state.phase !== 'over' ? R.actors(state)[0] : -1); requestAnimationFrame(loop); }
requestAnimationFrame(loop);
openSetup();
W.crew.setPlayers(setup.players.slice(0, setup.n));

// para probar desde la consola con ?debug
if (new URLSearchParams(location.search).has('debug')) window.nebula = { R, D, W, get state() { return state; }, set state(s) { state = s; render(); }, act, play, render };
