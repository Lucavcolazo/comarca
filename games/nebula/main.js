// games/nebula/main.js — Nébula: la pantalla de inicio, el HUD, los clics sobre el holograma, los bots y el guardado.
// Partidas en la misma compu (personas y bots). El 3D está en world.js y ships3d.js; las reglas, en rules.js.
import * as R from './rules.js';
import * as D from './data.js';
import * as W from './world.js';
import { renderPicker } from '../../core/picker.js?v=1';
import { recordGameEnd, mountStatsButton } from '../../core/statsui.js?v=2';
import { levelSelect, startBots } from '../../core/ai/ui.js?v=2';
import { createRng } from '../../core/rng.js';
import { LEVEL_NAME } from '../../core/ai/bot.js?v=2';
import nebulaGame from './index.js';
import { preload } from '../../core/env/models.js';
import { MODEL_URLS } from './ships3d.js';
import { winChance } from './bots.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const PALETTE = ['#4cc9f0', '#f72585', '#ffd166', '#06d6a0', '#ff7b54', '#b388ff'];
const NAMES = ['Ana', 'Beto', 'Caro', 'Dani', 'Eli', 'Fede'];
const EM = { metal: '🟫', ciencia: '🔷', creditos: '🪙' };
const SHIP_EM = { interceptor: '🛩️', cruiser: '🚀', dreadnought: '🛳️', starbase: '🛰️' };
const DIE_EM = { y: '🟡', o: '🟠', r: '🔴' };
const SAVE = 'nebula-save-v2';
const rng = createRng();
renderPicker('nebula'); mountStatsButton('nebula');

let state = null, bots = null, mode = null, rotIx = 0, moveFrom = null, animating = false, designShip = 'interceptor', designSlot = null;
let setup = { n: 4, short: false, exp: [], players: NAMES.map((name, i) => ({ name, color: PALETTE[i], bot: i === 0 ? '' : 'medio', species: 'random' })) };
try { const s = JSON.parse(localStorage.getItem('nebula-setup') || 'null'); if (s) setup = { ...setup, ...s, players: setup.players.map((p, i) => ({ ...p, ...(s.players?.[i] || {}) })) }; } catch { }

// ───────── sonido (sintetizado, sin archivos) ─────────
let AC = null;
function beep(f = 660, d = 0.12, type = 'sine', g = 0.05, slide = 0) {
  try {
    AC ||= new AudioContext(); const o = AC.createOscillator(), v = AC.createGain(), t = AC.currentTime;
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(f * slide, t + d);
    v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(v).connect(AC.destination); o.start(t); o.stop(t + d + 0.02);
  } catch { }
}
const sfx = { click: () => beep(1200, 0.05, 'square', 0.012), explore: () => { beep(320, 0.5, 'sine', 0.04, 2.2); beep(640, 0.6, 'triangle', 0.015, 1.5); }, claim: () => beep(880, 0.25, 'triangle', 0.04, 1.3), colonize: () => { beep(520, 0.15, 'sine', 0.04); setTimeout(() => beep(780, 0.2, 'sine', 0.03), 90); }, bad: () => beep(180, 0.3, 'sawtooth', 0.025, 0.7), round: () => [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, 0.35, 'triangle', 0.03), i * 110)), build: () => { beep(200, 0.2, 'square', 0.02, 1.8); }, research: () => [700, 900, 1200].forEach((f, i) => setTimeout(() => beep(f, 0.12, 'sine', 0.025), i * 60)), laser: () => beep(1400, 0.12, 'sawtooth', 0.012, 0.4), boom: () => beep(90, 0.5, 'sawtooth', 0.04, 0.5) };
document.addEventListener('click', e => { if (e.target.closest('button')) sfx.click(); }, true);

// ───────── quién mira ─────────
const isBot = i => !!state?.botLevels?.[i];
function viewer() {
  if (!state) return 0;
  const a = R.actors(state).find(i => !isBot(i)); if (a != null) return a;
  const h = state.players.findIndex((_, i) => !isBot(i)); return h < 0 ? 0 : h;
}
const myTurn = () => state && !animating && state.phase !== 'over' && R.actors(state).includes(viewer()) && !isBot(viewer());
const allBots = () => state && state.players.every((_, i) => isBot(i));

// ───────── jugar ─────────
function play(seat, a) {
  if (!state || animating || state.phase === 'over' || !R.allowed(state, seat, a)) return false;
  const next = R.applyAction(state, { ...a, by: seat }, rng);
  if (next === state) { sfx.bad(); return false; }
  const prev = state; state = next; state.botLevels = prev.botLevels; state.startedAt = prev.startedAt;
  onEvents(state.events);
  if (state.pending?.kind !== 'explore' || state.pending.t == null) rotIx = 0;
  if (!state.pending || state.pending.kind !== 'move') moveFrom = null;
  if (state.pending?.kind !== 'upgrade') designSlot = null;
  bots?.observe(a);
  save();
  const battles = state.events.filter(e => e.kind === 'battle');
  if (battles.length) {
    // las batallas se ven sobre el mapa de antes: después se muestra el resultado
    animating = true; W.renderMap(prev, prev.players.map(p => p.color)); W.setMarks([]); W.setGhost(null); renderAct();
    toast(`⚔️ ${battles.length === 1 ? 'Hay una batalla' : `Hay ${battles.length} batallas`}`, '#ff7b54');
    W.playBattles(state.events, allBots() ? 2.5 : 1).finally(() => {
      animating = false;
      for (const b of battles) for (const [side, list] of Object.entries(b.lost)) if (side !== 'N') W.crew.react(+side, list.length ? 'sad' : 'cheer');
      afterRound(prev); render();
    });
    return true;
  }
  afterRound(prev); render();
  return true;
}
function afterRound(prev) {
  if (prev.round !== state.round || state.phase === 'over') { sfx.round(); toast(state.phase === 'over' ? 'Fin de la partida' : `Ronda ${state.round}`); }
  if (state.phase === 'over') { for (const w of state.winners || []) W.crew.react(w, 'cheer'); setTimeout(showOver, 900); }
}
const act = a => play(viewer(), a);
function onEvents(evs) {
  for (const e of evs || []) {
    if (e.kind === 'explore') sfx.explore();
    else if (e.kind === 'claim' || (e.kind === 'place' && e.inf)) sfx.claim();
    else if (e.kind === 'colonize') sfx.colonize();
    else if (e.kind === 'build') sfx.build();
    else if (e.kind === 'research') sfx.research();
    else if (e.kind === 'battle') { e.shots.forEach((s, k) => setTimeout(() => (s.kill ? sfx.boom() : sfx.laser()), 700 + k * 150)); }
    else if (e.kind === 'research' || e.kind === 'build') W.crew.react(e.pl, 'cheer');
    else if (e.kind === 'pass' && state.firstPass === e.pl) W.crew.react(e.pl, 'hello');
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
  if (state.phase === 'bankrupt' && R.actors(state).includes(me) && !isBot(me)) marks = R.owned(state, me).map(k => { const [q, r] = D.unkey(k); return { q, r, kind: 'abandon', color: '#ff7b54' }; });
  W.setMarks(marks);
  renderTop(); renderMe(); renderAct(); renderLog();
  if (p?.kind === 'research' && myTurn() && $('#modal').classList.contains('hidden')) openResearch();
  if (p?.kind === 'upgrade' && myTurn() && $('#modal').classList.contains('hidden')) openDesigner();
}
function renderTop() {
  $('#round').textContent = state.phase === 'over' ? 'FIN' : `RONDA ${state.round}/${state.rounds}`;
  $('#players').innerHTML = state.players.map((P, i) => {
    const flow = R.production(state, i).creditos - R.upkeep(state, i), ships = Object.values(state.map).reduce((a, c) => a + R.myShips(c, i).length, 0);
    return `<div class="pl panel ${R.actors(state).includes(i) ? 'cur' : ''}" style="--pc:${P.color}" title="${esc(D.SPECIES[P.species].name)}: ${esc(D.SPECIES[P.species].txt)}"><div class="nm"><span style="color:${P.color}">●</span> ${esc(P.name)}${isBot(i) ? ` <small class="mute">🤖 ${LEVEL_NAME[state.botLevels[i]]}</small>` : ''}${P.passed ? ' <small class="mute">· pasó</small>' : ''}</div>
      <div class="st"><span title="Puntos">★ <b>${R.vp(state, i)}</b></span><span title="Créditos">🪙 <b>${P.res.creditos}</b></span><span title="Créditos por ronda (ingreso − mantenimiento)" class="${flow < 0 ? 'warn' : ''}">${flow >= 0 ? '+' : ''}${flow}</span><span title="Naves">🚀 <b>${ships}</b></span><span title="Discos de influencia libres">◉ <b>${R.discsLeft(state, i)}</b></span>${(state.treaties || []).filter(t => t.includes(i)).map(t => t[0] === i ? t[1] : t[0]).map(j => `<span title="Embajadores con ${esc(state.players[j].name)}" style="color:${state.players[j].color}">🤝</span>`).join('')}${state.traitor === i ? '<span title="Traidor: −2 puntos" class="warn">⚠</span>' : ''}</div></div>`;
  }).join('');
}
function renderMe() {
  const i = viewer(), P = state.players[i], prod = R.production(state, i), up = R.upkeep(state, i);
  const nextUp = D.UPKEEP[Math.min(D.UPKEEP.length - 1, R.discsOut(state, i) + 1)];
  const fleet = D.SHIP_TYPES.map(t => [t, R.shipCount(state, i, t)]).filter(([, n]) => n).map(([t, n]) => `${SHIP_EM[t]}${n}`).join(' ') || '—';
  $('#me').style.setProperty('--pc', P.color);
  $('#me').innerHTML = `<h3>${esc(P.name).toUpperCase()} · ${esc(D.SPECIES[P.species].name)}</h3>
    <div class="res">${D.RES.map(r => `<div title="${D.RES_NAME[r]}: tenés ${P.res[r]} y producís ${prod[r]} por ronda"><small>${EM[r]} ${D.RES_NAME[r]}</small><b>${P.res[r]}</b><small>+${prod[r]}/ronda</small></div>`).join('')}</div>
    <div class="kv"><span>Mantenimiento ahora / con un disco más</span><b class="${up > prod.creditos ? 'warn' : ''}">${up} / ${nextUp} 🪙</b></div>
    <div class="kv"><span>Discos libres · naves colonia</span><b>${R.discsLeft(state, i)}/${P.discs} · ${Math.max(0, P.colony - P.colonyUsed)}/${P.colony}</b></div>
    <div class="kv"><span>Flota</span><b>${fleet}</b></div>
    <div class="kv"><span>Tecnología (militar · red · nano)</span><b>${D.BRANCHES.map(b => P.techs[b].length).join(' · ')}</b></div>
    <div class="kv"><span>Reputación · descubrimientos</span><b>${P.rep.length ? P.rep.join('+') + ' ★' : '—'} · ${P.kept.length}</b></div>
    <div class="row" style="margin:8px 0 0"><button id="seeBp" style="padding:5px 10px;font-size:13px">🛠 Ver planos</button><button id="seeTech" style="padding:5px 10px;font-size:13px">🔬 Tecnologías</button></div>`;
}
function renderAct() {
  const el = $('#act'), i = viewer(), P = state.players[i], p = state.pending;
  if (animating) { el.innerHTML = '<div class="hint">⚔️ Batalla…</div>'; return; }
  if (state.phase === 'over') { el.innerHTML = `<div class="hint">Terminó la partida</div><div class="btns"><button class="main" id="aOver">Ver resultados</button></div>`; return; }
  if (state.phase === 'bankrupt') {
    if (!R.actors(state).includes(i) || isBot(i)) { el.innerHTML = `<div class="hint">Quiebra: ${R.actors(state).map(x => esc(state.players[x].name)).join(', ')} tiene que pagar el mantenimiento…</div>`; return; }
    const L = R.legalActions(state, i), rate = D.SPECIES[P.species].trade;
    el.innerHTML = `<div class="hint"><b class="warn">¡No te alcanzan los créditos!</b> Te faltan ${-P.res.creditos} 🪙<small>Cambiá recursos por créditos o tocá un sector tuyo (naranja) para abandonarlo.</small></div><div class="btns">${L.filter(a => a.type === 'trade').map(a => `<button data-trade="${a.give}">${rate} ${EM[a.give]} → 1 🪙</button>`).join('')}${L.some(a => a.type === 'settle') ? '<button data-a="settle">Quedarse en cero</button>' : ''}</div>`;
    return;
  }
  if (!myTurn()) { const w = R.actors(state)[0], who = state.players[w]; el.innerHTML = `<div class="hint">${state.phase === 'retreat' ? 'Antes del combate: ' : state.proposal ? 'Propuesta de embajadores: ' : 'Turno de '}<b style="color:${who.color}">${esc(who.name)}</b>${isBot(w) ? ' 🤖 pensando…' : ''}</div>`; return; }
  if (state.phase === 'retreat') {
    const it = state.retreatQ[0], c = state.map[it.k], [q, r] = D.unkey(it.k);
    const mine = Object.values(D.SHIPS).length && D.SHIP_TYPES.map(t => [t, c.ships.filter(x => x.pl === i && x.type === t).length]).filter(([, n]) => n).map(([t, n]) => SHIP_EM[t] + n).join(' ');
    const foes = [...c.npc.map(n => D.NPC[n.type].name), ...[...new Set(c.ships.filter(x => x.pl !== i).map(x => x.pl))].map(pl => state.players[pl].name)].join(', ');
    const chance = Math.round(100 * winChanceAt(c, i));
    el.innerHTML = `<div class="hint">⚔️ Va a haber combate en un sector: tu flota ${mine} contra ${esc(foes)} (chance de ganar ≈ ${chance} %)<small>Podés retirarla a un sector tuyo vecino (verde): recibe un disparo al irse.</small></div><div class="btns">${R.legalActions(state, i).filter(a => a.type === 'retreat').map(a => { const k = a.to.join(','), S = D.SECTOR[state.map[k].t]; return `<button data-ret="${k}">Retirar ${k === state.players[i].home ? 'a tu mundo de origen' : S.portal ? 'al portal' : `al sector ${S.id}`}</button>`; }).join('')}<button class="main" data-a="stay">Quedarse y pelear</button></div>`;
    W.focus?.(q, r);
    return;
  }
  if (state.proposal) {
    const from = state.players[state.proposal.from];
    el.innerHTML = `<div class="hint">🤝 <b style="color:${from.color}">${esc(from.name)}</b> te propone intercambiar embajadores<small>Cada uno suma 1 punto y ${D.AMB_INCOME} créditos por ronda. Si después alguno mete naves en sectores del otro, rompe el acuerdo y queda como Traidor (−2 puntos).</small></div><div class="btns"><button class="main" data-a="treatyYes">Aceptar</button><button data-a="treatyNo">Rechazar</button></div>`;
    return;
  }
  if (P.passed && !p) {
    const L = R.legalActions(state, i), rx = w => L.some(a => a.type === 'react' && a.what === w);
    el.innerHTML = `<div class="hint">Ya pasaste: podés reaccionar una vez (con un disco) o seguir pasando<small>La ronda termina cuando pasan todos.</small></div><div class="btns"><button data-react="build" ${rx('build') ? '' : 'disabled'}>🏗 Construir 1</button><button data-react="upgrade" ${rx('upgrade') ? '' : 'disabled'}>🛠 Mejorar 1</button><button data-react="move" ${rx('move') ? '' : 'disabled'}>🚀 Mover 1</button><button class="main" data-a="pass">Seguir pasando</button></div>`;
    return;
  }
  if (p?.kind === 'explore' && p.t != null) {
    const S = D.SECTOR[p.t], rots = R.validRotations(state, i, p.t, p.q, p.r), canInf = !S.def && R.discsLeft(state, i) > 0;
    const what = [S.vp && `★${S.vp}`, S.sq.length && `${S.sq.length} planeta${S.sq.length > 1 ? 's' : ''}`, S.art && 'artefacto', S.disc && 'descubrimiento', S.def === 'ancient' && '<span class="warn">Antiguos: hay que vencerlos con naves</span>'].filter(Boolean).join(' · ');
    el.innerHTML = `<div class="hint">Encontraste un sector del anillo ${S.ring}: ${what}<small>${rots.length ? 'Giralo para que sus agujeros de gusano conecten con tu territorio.' : 'No hay forma de girarlo para que conecte: solo se puede descartar.'}</small></div>
      <div class="btns">${rots.length > 1 ? '<button id="rotL">⟲</button><button id="rotR">⟳</button>' : ''}${rots.length ? `<button class="main" data-place="1" ${canInf ? '' : 'disabled'}>Tomarlo</button><button data-place="0">Dejarlo libre</button>` : ''}<button data-a="discardTile">Descartar</button></div>`;
    return;
  }
  if (p?.kind === 'discovery') {
    const c = state.map[D.key(p.q, p.r)], d = D.DISCOVERIES[c.disc];
    el.innerHTML = `<div class="hint">🎁 ¡Un descubrimiento! <b>${d?.txt ?? ''}</b><small>Podés usarlo ahora o guardarlo boca abajo: vale ${D.DISC_VP} puntos al final.</small></div><div class="btns"><button class="main" data-disc="1">Usarlo</button><button data-disc="0">Guardarlo (${D.DISC_VP} ★)</button></div>`;
    return;
  }
  const colN = R.colonySpots(state, i).length;
  const tt = R.treatyTargets(state, i);
  const extra = `${tt.length ? '<button id="aTreaty" title="Proponer embajadores a un vecino">🤝</button>' : ''}<button id="aCol" class="${mode === 'colonize' ? 'on' : ''}" ${colN ? '' : 'disabled'} title="Llevá población de tus pistas a planetas libres de tus sectores (no gasta acción)">🛸 Colonizar</button><button id="aTrade" title="Cambiá recursos (${D.SPECIES[P.species].trade} por 1)">⇄</button>`;
  if (p) {
    const txt = {
      explore: 'Podés explorar otra vez: tocá un lugar marcado',
      influence: `Influencia: te quedan ${p.left}. Tocá un sector libre marcado para tomarlo, o uno tuyo para soltarlo.`,
      research: `Investigar: te quedan ${p.left}. Elegí en el mercado de tecnologías.`,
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
  if (b.id === 'aTreaty') { const tt = R.treatyTargets(state, viewer()); modal(`<h2>🤝 Embajadores</h2><p class="mute">Cada uno suma 1 punto y ${D.AMB_INCOME} créditos por ronda. Si alguno mete naves en sectores del otro, rompe el acuerdo y queda como Traidor (−2 puntos).</p><div class="row">${tt.map(j => `<button data-tr="${j}" style="border-color:${state.players[j].color}">Proponer a ${esc(state.players[j].name)}</button>`).join('')}</div><div class="row" style="justify-content:flex-end"><button data-close>Cancelar</button></div>`); $('#modalBox').onclick = ev => { const x = ev.target.closest('button'); if (!x) return; closeModal(); if (x.dataset.tr) act({ type: 'treaty', to: +x.dataset.tr }); }; return; }
  if (b.dataset.a) { mode = null; return act({ type: b.dataset.a }); }
};
$('#me').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'seeBp') openDesigner(true); if (b.id === 'seeTech') openResearch(true); };
function openTrade() {
  const P = state.players[viewer()], rate = D.SPECIES[P.species].trade;
  modal(`<h2>Cambiar recursos</h2><p class="mute">${rate} de un recurso por 1 de otro, todas las veces que quieras en tu turno.</p>
    <div class="row">${D.RES.map(g => D.RES.filter(x => x !== g).map(t => `<button data-tg="${g}" data-tt="${t}" ${P.res[g] >= rate ? '' : 'disabled'}>${rate} ${EM[g]} → 1 ${EM[t]}</button>`).join('')).join('')}</div>
    <div class="row" style="justify-content:flex-end"><button data-close>Cerrar</button></div>`);
  $('#modalBox').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.close != null) return closeModal(); if (b.dataset.tg) { act({ type: 'trade', give: b.dataset.tg, get: b.dataset.tt }); openTrade(); } };
}
/** El mercado de tecnologías: por rama, con el costo para vos (con descuento) y lo que ya tenés. */
function openResearch(viewOnly = false) {
  const i = viewer(), P = state.players[i], p = state.pending, can = !viewOnly && p?.kind === 'research' && p.left > 0 && myTurn();
  const opts = can ? R.researchOptions(state, i) : [];
  const count = t => state.market.filter(x => x === t).length;
  const col = b => `<div style="flex:1;min-width:150px"><h3 style="font-size:13px;color:var(--cyan)">${D.BRANCH_NAME[b]} <small class="mute">(${P.techs[b].length}/7 · ${D.BRANCH_VP[Math.min(7, P.techs[b].length)]}★)</small></h3>
    ${D.TECH_IDS.filter(t => D.TECHS[t].b === b && (count(t) || R.hasTech(P, t))).map(t => {
      const T = D.TECHS[t], own = R.hasTech(P, t), cost = R.techCost(P, t);
      return `<button data-tech="${t}" ${opts.includes(t) ? '' : 'disabled'} title="${esc(T.txt)}" style="display:block;width:100%;text-align:left;margin:4px 0;${own ? 'border-color:var(--gold)' : ''}"><b>${esc(T.name)}</b> ${own ? '✔' : `<span class="mute">${cost} 🔷${cost < T.cost ? ` (de ${T.cost})` : ''}${count(t) > 1 ? ` · ×${count(t)}` : ''}</span>`}<br><small class="mute">${esc(T.txt)}</small></button>`;
    }).join('') || '<p class="mute">Nada en el mercado</p>'}</div>`;
  modal(`<h2>🔬 Tecnologías</h2><p class="mute">Tenés ${P.res.ciencia} 🔷. Cada tecnología de una rama abarata en 1 las siguientes de esa rama (sin bajar del mínimo). Con 4, 5, 6 y 7 en una rama sumás 1, 2, 3 y 5 puntos.${can ? ` Te quedan ${p.left}.` : ''}</p>
    <div style="display:flex;gap:12px;flex-wrap:wrap;max-height:60vh;overflow:auto">${D.BRANCHES.map(col).join('')}</div>
    <div class="row" style="justify-content:flex-end">${can ? '<button class="main" data-done>Listo</button>' : ''}<button data-close>Cerrar</button></div>`, true);
  $('#modalBox').onclick = e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.close != null) return closeModal();
    if (b.dataset.done != null) { closeModal(); return act({ type: 'done' }); }
    if (b.dataset.tech) { act({ type: 'research', tech: b.dataset.tech }); if (state.pending?.kind === 'research' && state.pending.left > 0) openResearch(); else closeModal(); }
  };
}
/** El diseñador de naves: elegí un tipo, tocá una ranura y después la pieza que va ahí. */
function openDesigner(viewOnly = false) {
  const i = viewer(), P = state.players[i], p = state.pending, can = !viewOnly && p?.kind === 'upgrade' && p.left > 0 && myTurn();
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
    <div class="row" style="justify-content:flex-end">${can ? '<button class="main" data-done>Listo</button>' : ''}<button data-close>Cerrar</button></div>`, true);
  $('#modalBox').onclick = e => {
    const btn = e.target.closest('button'); if (!btn || btn.disabled) return;
    if (btn.dataset.close != null) return closeModal();
    if (btn.dataset.done != null) { closeModal(); return act({ type: 'done' }); }
    if (btn.dataset.ship) { designShip = btn.dataset.ship; designSlot = null; return openDesigner(viewOnly); }
    if (btn.dataset.slot != null) { designSlot = +btn.dataset.slot; return openDesigner(viewOnly); }
    if (btn.dataset.part != null) { act({ type: 'setPart', ship: designShip, slot: designSlot, part: btn.dataset.part || null }); designSlot = null; if (state.pending?.kind === 'upgrade' && state.pending.left > 0) openDesigner(); else closeModal(); }
  };
}
function modal(html, wide = false) { $('#modalBox').innerHTML = html; $('#modalBox').style.width = wide ? 'min(760px,100%)' : ''; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); }
$('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };

// ───────── clics en el mapa ─────────
let down = null;
W.canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
W.canvas.addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || !state) return; down = null;
  const hit = W.pick(e.clientX, e.clientY); if (!hit?.key) return;
  const [q, r] = D.unkey(hit.key), me = viewer(), c = state.map[hit.key];
  if (state.phase === 'bankrupt' && !isBot(me) && R.actors(state).includes(me)) { if (c?.owner === me && confirm('¿Abandonar este sector? Se van sus cubos y baja el mantenimiento.')) act({ type: 'abandon', q, r }); return; }
  if (!myTurn()) return;
  if (state.phase === 'retreat') { if (R.legalActions(state, me).some(a => a.type === 'retreat' && a.to[0] === q && a.to[1] === r)) act({ type: 'retreat', to: [q, r] }); return; }
  const p = state.pending;
  if ((mode === 'explore' && !p) || (p?.kind === 'explore' && p.t == null)) { if (R.exploreTargets(state, me).some(([a, b]) => a === q && b === r)) { mode = null; act({ type: 'explore', q, r }); } return; }
  if (p?.kind === 'influence') {
    if (R.claimTargets(state, me).some(([a, b]) => a === q && b === r)) return act({ type: 'claim', q, r });
    if (c?.owner === me && hit.key !== state.players[me].home && confirm('¿Soltar este sector? Vuelve el disco y sus cubos.')) return act({ type: 'abandon', q, r });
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
  tip.innerHTML = `${S.core ? '<b>El Núcleo</b>' : S.home ? '<b>Mundo de origen</b>' : S.guardian ? '<b>Sector Guardián</b>' : `<b>Sector ${S.id}</b> · anillo ${S.ring}`} · ★${S.vp}${S.art ? ' · artefacto (+1 ★)' : ''}<br>${own}<br>${S.sq.map((s, j) => `${EM[s.r] || '⚪'}${s.adv ? '✦' : ''}${c.pop[j] ? '●' : '○'}`).join(' ')}${c.orb ? ' · ⭕ orbital' : ''}${c.mono != null ? ' · 🗿 monolito' : ''}${ships ? '<br>' + ships : ''}${npc}${c.disc != null ? '<br>🎁 descubrimiento' : ''}`;
  tip.style.left = Math.min(innerWidth - 270, e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; tip.classList.remove('hidden');
});

// ───────── final ─────────
function showOver() {
  const res = nebulaGame.result(state);
  modal(`<h2>Resultados</h2>${res.ranking.map((x, k) => `<div class="kv" style="font-size:15px"><span><b style="color:${x.color}">${k + 1}. ${esc(x.name)}</b> <small class="mute">${Object.entries(x.breakdown).filter(([, v]) => v).map(([k2, v]) => `${k2} ${v}`).join(' · ')}</small></span><b>${x.points} ★</b></div>`).join('')}
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button id="again" class="main">Otra partida</button><button data-close>Ver el mapa</button></div>`);
  $('#modalBox').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'again') { closeModal(); openSetup(); } else closeModal(); };
  if (!state.statsSaved) { state.statsSaved = true; save(); recordGameEnd(nebulaGame, state, { opts: { short: state.short }, bots: Object.fromEntries(Object.entries(state.botLevels || {}).filter(([, v]) => v)), durationS: state.startedAt ? (Date.now() - state.startedAt) / 1000 : 0 }).catch(() => { }); }
}
function toast(t, color = '#7af0ff') { const el = document.createElement('div'); el.className = 'toast'; el.style.setProperty('--pc', color); el.textContent = t; document.body.appendChild(el); setTimeout(() => el.remove(), 2600); }

// ───────── ayuda ─────────
$('#btnHelp').onclick = () => modal(`<h2>Cómo se juega</h2>
  <p><b>Objetivo:</b> más puntos (★) al final: sectores, artefactos, descubrimientos guardados, reputación (batallas), monolitos, tecnología por rama y lo de tu especie.</p>
  <p><b>En tu turno</b> hacés una acción (usa un disco de influencia) o pasás: <b>🔭 Explorar</b> (dar vuelta sectores nuevos), <b>📡 Influir</b> (tomar o soltar sectores; recupera 2 naves colonia), <b>🔬 Investigar</b> (comprar tecnología con ciencia), <b>🛠 Mejorar</b> (cambiar piezas de los planos de tus naves), <b>🏗 Construir</b> (naves y estructuras con metal) y <b>🚀 Mover</b> (naves por agujeros de gusano). Gratis: <b>🛸 Colonizar</b> y <b>⇄ Cambiar</b> recursos.</p>
  <p><b>El costo:</b> cada acción y cada sector usan un disco. Al final de la ronda pagás un mantenimiento en créditos que crece con los discos usados; si no alcanza, hay quiebra.</p>
  <p><b>Combate:</b> al final de la ronda, donde hay naves enemigas (o Antiguos, Guardianes, el Núcleo) se pelea. Primero los misiles; después, por iniciativa, cada tipo de nave tira sus dados: 🟡 1 de daño, 🟠 2, 🔴 4. Pega con 6 o más (dado + computadoras − escudos); un 6 siempre pega y un 1 siempre falla. Una nave se destruye cuando el daño supera su casco. Después, las naves atacan la población enemiga; un sector sin defensa ni población lo toma quien tiene las naves ahí. Pelear da reputación.</p>
  <p><b>Después de pasar</b> seguís teniendo turno mientras otros juegan: podés <b>reaccionar</b> (construir, mejorar o mover una vez, con un disco) o seguir pasando.</p>
  <p><b>Retirada:</b> antes del combate, cada flota en un sector disputado puede irse a un sector tuyo vecino sin enemigos; recibe un disparo al irse.</p>
  <p><b>🤝 Embajadores</b> (4 o más jugadores): con un vecino sin naves en sectores del otro. Cada uno suma 1 punto y ${D.AMB_INCOME} créditos por ronda; meter naves en sectores del aliado rompe el acuerdo y deja la ficha de Traidor (−2).</p>
  <p class="mute">Mouse: arrastrá para mover, rueda para acercar, botón derecho para girar.</p>
  <div class="row" style="justify-content:flex-end"><button data-close>Cerrar</button></div>`, true);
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
const speciesSelect = (i, v) => `<select data-sp="${i}" title="Especie">${['random', ...D.SPECIES_IDS].map(s => `<option value="${s}" ${v === s ? 'selected' : ''}>${s === 'random' ? '🎲 Especie al azar' : D.SPECIES[s].name}</option>`).join('')}</select>`;
function renderSetup() {
  $('#count').innerHTML = [2, 3, 4, 5, 6].map(n => `<button data-n="${n}" class="${n === setup.n ? 'on' : ''}">${n}</button>`).join(' ');
  $('#plist').innerHTML = setup.players.slice(0, setup.n).map((p, i) => `<div class="prow" style="grid-template-columns:22px 1fr auto auto"><span class="dot" style="color:${p.color};background:${p.color}"></span><input data-name="${i}" value="${esc(p.name)}" maxlength="14">${speciesSelect(i, p.species)}${levelSelect(`data-lvl="${i}"`, p.bot)}</div>`).join('');
  $('#short').checked = setup.short;
  $('#exps').innerHTML = Object.entries(D.EXPANSIONS).map(([k, x]) => `<label class="row" title="${esc(x.txt)}"><input type="checkbox" data-exp="${k}" ${setup.exp.includes(k) ? 'checked' : ''}> ${esc(x.name)} <small class="mute">${esc(x.txt)}</small></label>`).join('');
}
$('#exps').onchange = e => { const k = e.target.dataset.exp; if (!k) return; setup.exp = e.target.checked ? [...new Set([...setup.exp, k])] : setup.exp.filter(x => x !== k); };
$('#count').onclick = e => { const b = e.target.closest('[data-n]'); if (b) { setup.n = +b.dataset.n; renderSetup(); } };
$('#plist').oninput = e => { const t = e.target; if (t.dataset.name != null) setup.players[t.dataset.name].name = t.value; if (t.dataset.lvl != null) setup.players[t.dataset.lvl].bot = t.value; if (t.dataset.sp != null) setup.players[t.dataset.sp].species = t.value; };
$('#plist').onchange = $('#plist').oninput;
$('#short').onchange = e => { setup.short = e.target.checked; };
$('#start').onclick = () => {
  try { localStorage.setItem('nebula-setup', JSON.stringify(setup)); } catch { }
  const ps = setup.players.slice(0, setup.n), pool = [...D.SPECIES_IDS].filter(s => !ps.some(p => p.species === s));
  const species = ps.map(p => (p.species && p.species !== 'random' ? p.species : pool.splice(rng.int(pool.length), 1)[0] || 'humanos'));
  state = R.newGame({ players: ps.map(p => ({ name: p.name.trim() || 'Jugador', color: p.color })), short: setup.short, species, exp: setup.exp }, rng);
  state.botLevels = Object.fromEntries(ps.map((p, i) => [i, p.bot || null]));
  state.startedAt = Date.now();
  begin();
};
$('#resume').onclick = () => { try { state = JSON.parse(localStorage.getItem(SAVE)); } catch { return; } begin(); };
function begin() {
  $('#setup').classList.add('hidden'); for (const s of ['#top', '#me', '#act', '#log']) $(s).classList.remove('hidden');
  W.resetMap(); mode = null; rotIx = 0; moveFrom = null; animating = false;
  const me = viewer(), a = (me / state.players.length) * Math.PI * 2; W.frame(a);
  bots?.reset(); render(); save();
}
bots = startBots({ loadGame: async () => nebulaGame, getState: () => state, levelOf: seat => state?.botLevels?.[seat] || null, submit: (seat, a) => play(seat, a), active: () => !!state && !animating && $('#setup').classList.contains('hidden'), delayMs: 600 });
setInterval(() => bots.tick(), 1200);

// ───────── loop ─────────
let last = performance.now(), t0 = last;
function loop(now) { const dt = Math.min(0.05, (now - last) / 1000); last = now; W.animate(dt, (now - t0) / 1000, state && state.phase !== 'over' ? R.actors(state)[0] : -1); requestAnimationFrame(loop); }
requestAnimationFrame(loop);
openSetup();
W.crew.setPlayers(setup.players.slice(0, setup.n));
// los modelos de las naves: cuando terminan de cargar, el mapa se vuelve a armar con ellos
preload(Object.values(MODEL_URLS)).then(() => { if (state && !animating) { W.resetMap(); render(); } });

if (new URLSearchParams(location.search).has('debug')) window.nebula = { R, D, W, get state() { return state; }, set state(s) { state = s; render(); }, act, play, render };
