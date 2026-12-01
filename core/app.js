// core/app.js — el shell genérico de un juego del registro (play.html?juego=<id>).
// Pone lo que todos los juegos comparten: pantalla de inicio (local u online con sala), sesión, quién juega, resultado
// y revancha. El juego solo aporta sus reglas (index.js) y su escena (scene.js). Comarca y La Isla tienen su propia página
// con HUD propio, pero usan las mismas piezas (core/net.js, core/session.js, core/audio.js).
import { gameById, visibleGames } from '../games/index.js';
import { Session } from './session.js';
import { Net, PALETTE } from './net.js';
import { defaultRng } from './rng.js';
import { recordGameEnd, mountStatsButton } from './statsui.js?v=2';

const $ = (s, r = document) => r.querySelector(s);
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const params = new URLSearchParams(location.search);
const game = gameById(params.get('juego') || 'tictactoe');
const root = $('#app');
if (!game) root.innerHTML = `<div class="card"><h2>No existe ese juego</h2><p>Juegos: ${visibleGames().map(g => `<a href="play.html?juego=${g.id}">${g.nombre}</a>`).join(' · ')}</p></div>`;
else boot();

function boot() {
  document.title = game.nombre;
  const session = new Session(game, { rng: defaultRng() });
  const net = new Net({ prefix: `${game.id}-sala-`, maxPlayers: game.jugadores[1], palette: PALETTE });
  let scene = null, hud = null, names = Array.from({ length: game.jugadores[0] }, (_, i) => `Jugador ${i + 1}`);
  window.app = { session, net, game }; // para probar desde la consola

  // ───────── quién soy y cómo juego ─────────
  const mySeat = () => (net.online ? net.seat : (session.actors()[0] ?? 0));
  function act(action) {
    if (!session.state) return;
    if (net.mode === 'client') return net.sendAction(action);
    session.submit(mySeat(), action);
  }
  net.onAction = (seat, a) => { session.submit(seat, a); };
  net.getState = () => session.state;
  net.onState = ({ state, fresh }) => { if (fresh || !scene) startScene(state, true); else session.adopt(state); };
  net.onLobby = () => { renderSetup(); renderHud(); };
  net.onStatus = t => { const n = $('#netMsg'); if (n) n.textContent = t || ''; };

  session.subscribe(ev => {
    scene?.update(ev.state, ev);
    renderHud();
    if (net.isHost && ev.kind !== 'start') net.pushState(ev.state);
  });

  // ───────── armar la partida ─────────
  function startScene(state, adopted) {
    session.t0 = Date.now(); session.statsSaved = false;
    if (adopted) session.adopt(state);
    root.querySelector('#setup')?.remove();
    if (scene) return renderHud();
    game.scene().then(m => { scene = m.mount({ el: document.body, session, mySeat, act }); renderHud(); });
  }
  function start(players) {
    session.start({}, players);
    if (net.isHost) { net.markStarted(); net.pushState(session.state, true); }
    startScene(session.state, false);
  }

  // ───────── pantalla de inicio ─────────
  let tab = 'local';
  function renderSetup() {
    let box = $('#setup'); if (!box) { if (session.state) return; box = el('<div id="setup" class="modal"><div class="card"></div></div>'); root.appendChild(box); }
    const lobby = net.inRoom;
    $('.card', box).innerHTML = `
      <h1>${esc(game.nombre)}</h1><p class="sub">${esc(game.descripcion || '')}</p>
      <div class="seg"><button data-tab="local" class="${tab === 'local' ? 'on' : ''}">En esta compu</button><button data-tab="online" class="${tab === 'online' ? 'on' : ''}">Online con amigos</button></div>
      ${tab === 'local' ? `<div id="plist">${names.map((n, i) => `<input data-i="${i}" maxlength="16" value="${esc(n)}">`).join('')}</div><button id="go" class="big">Empezar partida</button>`
        : lobby ? `<div class="room"><b>Sala ${net.code}</b> <button id="copy">Copiar link</button></div><div>${net.lobby.map((p, i) => `<div class="rp" style="--pc:${p.color}">● ${esc(p.name)}${i === net.seat ? ' (vos)' : ''}</div>`).join('')}</div>${net.isHost ? '<button id="go" class="big">Empezar con los de la sala</button>' : '<p class="sub">Esperando que quien creó la sala empiece…</p>'}`
          : `<input id="oname" maxlength="16" placeholder="Tu nombre"><button id="create" class="big">Crear sala</button><div class="row"><input id="code" maxlength="5" placeholder="CÓDIGO"><button id="join">Unirse</button></div>`}
      <p id="netMsg" class="netmsg"></p>`;
    box.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.tab) { tab = b.dataset.tab; if (tab === 'local' && net.online) net.leave(); return renderSetup(); }
      if (b.id === 'go') return start(tab === 'local' ? names.map((n, i) => ({ name: n.trim() || `Jugador ${i + 1}`, color: PALETTE[i] })) : net.lobby.map(({ name, color }) => ({ name, color })));
      if (b.id === 'create') net.createRoom($('#oname').value.trim());
      if (b.id === 'join') net.joinRoom($('#oname').value.trim(), $('#code').value);
      if (b.id === 'copy') navigator.clipboard?.writeText(`${location.origin}${location.pathname}?juego=${game.id}&sala=${net.code}`);
    };
    box.oninput = e => { if (e.target.dataset.i != null) names[+e.target.dataset.i] = e.target.value; };
  }

  // ───────── barra de arriba y resultado ─────────
  function renderHud() {
    if (!session.state) return;
    hud ||= root.appendChild(el('<div id="hud"></div>'));
    const st = session.state, who = session.actors().map(i => st.players[i]).filter(Boolean);
    const turn = session.isOver() ? 'Fin de la partida' : who.map(p => `<b style="color:${p.color}">${esc(p.name)}</b>`).join(', ') + (net.online && session.actors().includes(net.seat) ? ' (te toca)' : ' juega');
    hud.innerHTML = `<div class="top"><b>${esc(game.nombre)}</b><span>${turn}</span>${net.code ? `<small>Sala ${net.code}</small>` : ''}</div>`;
    if (session.isOver()) {
      const r = session.result();
      const card = el(`<div id="over" class="modal"><div class="card"><h2>Fin de la partida</h2><ol>${r.ranking.map(x => `<li style="--pc:${x.color}"><b>${esc(x.name)}</b> · ${x.points} ${r.winners.includes(x.seat) ? '🏆' : ''}</li>`).join('')}</ol>${net.mode === 'client' ? '<p class="sub">Quien creó la sala puede empezar otra.</p>' : '<button id="again" class="big">Nueva partida</button>'}</div></div>`);
      card.onclick = e => { if (e.target.id === 'again') start(session.seats.map(({ name, color }) => ({ name, color }))); };
      $('#over')?.remove(); root.appendChild(card);
      if (!session.statsSaved) { session.statsSaved = true; recordGameEnd(game, session.state, { durationS: (Date.now() - (session.t0 || Date.now())) / 1000 }); }
    } else $('#over')?.remove();
  }

  if (params.get('sala')) { tab = 'online'; setTimeout(() => { const c = $('#code'); if (c) c.value = params.get('sala'); }, 0); }
  mountStatsButton(game.id);
  renderSetup();
}
