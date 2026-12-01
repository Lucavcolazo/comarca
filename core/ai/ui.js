// core/ai/ui.js — piezas de pantalla y de conexión para los bots, compartidas por todos los juegos:
// el selector de nivel, el "Agregar bot" de la sala, el tiempo del nivel ultra y qué bot juega por cada asiento.
import { createBotDriver, } from './driver.js?v=1';
import { LEVEL_NAME, LEVELS, DEFAULT_ULTRA_MS } from './bot.js?v=1';

const SEL = 'font:inherit;color:inherit;background:rgba(0,0,0,.25);border:1px solid rgba(233,216,176,.2);border-radius:8px;padding:5px 8px';
export const levelSelect = (attrs, value = '') => `<select ${attrs} style="${SEL}" title="Quién juega este asiento"><option value="">Persona</option>${LEVELS.map(l => `<option value="${l}" ${value === l ? 'selected' : ''}>Bot ${LEVEL_NAME[l]}</option>`).join('')}</select>`;
export const botBadge = level => (level ? ` <span class="youtag" style="--pc:#6b5b95">🤖 ${LEVEL_NAME[level]}</span>` : '');

const MS_KEY = 'ia-ultra-ms';
export const loadUltraMs = () => { const v = +localStorage.getItem(MS_KEY); return v >= 5000 && v <= 10000 ? v : DEFAULT_ULTRA_MS; };
/** Cuánto puede pensar el bot ultra por jugada (5 a 10 segundos). */
export const ultraTimeHTML = () => `<label style="display:flex;gap:8px;align-items:center;margin:8px 0">Tiempo del bot ultra <select id="ultraMs" style="${SEL}">${[5, 8, 10].map(s => `<option value="${s * 1000}" ${loadUltraMs() === s * 1000 ? 'selected' : ''}>${s} s por jugada</option>`).join('')}</select></label>`;
export const saveUltraMs = ms => localStorage.setItem(MS_KEY, String(ms));

/** "Agregar bot" de la sala (solo el anfitrión, antes de empezar). Devuelve el HTML. */
export const roomBotAdd = () => `<div class="botadd" style="display:flex;gap:6px;margin:8px 0">${`<select id="botLevel" style="${SEL};flex:1">${LEVELS.map(l => `<option value="${l}" ${l === 'medio' ? 'selected' : ''}>Bot ${LEVEL_NAME[l]}</option>`).join('')}</select>`}<button id="botAdd" type="button" class="ghostbtn">+ Agregar bot</button></div>${ultraTimeHTML()}`;

/** Pone insignias y "✕" a las filas de bots de la sala y el botón de agregar (si corresponde). Llamarla después de dibujar la lista. */
export function decorateRoom(container, net) {
  const rows = [...container.querySelectorAll('.rp')];
  rows.forEach((row, i) => {
    const p = net.lobby[i]; if (!p?.bot) return;
    row.querySelector('.nm')?.insertAdjacentHTML('beforeend', botBadge(p.bot));
    if (net.mode === 'host' && !net.started) row.insertAdjacentHTML('beforeend', `<button type="button" data-rmbot="${i}" class="ghostbtn" style="padding:2px 8px;margin-left:auto" title="Sacar el bot">✕</button>`);
  });
  container.querySelector('.botadd')?.remove(); container.querySelector('#ultraMs')?.closest('label')?.remove();
  if (net.mode === 'host' && !net.started && net.lobby.length < net.maxPlayers) container.insertAdjacentHTML('beforeend', roomBotAdd());
}
/** Clicks de la sala: agregar y sacar bots, y el tiempo del ultra. Devuelve true si lo atendió. */
export function roomBotClick(e, net, label = 'Bot') {
  if (e.target.id === 'botAdd') { net.addBot(document.getElementById('botLevel').value, `${label} ${LEVEL_NAME[document.getElementById('botLevel').value]}`); return true; }
  const rm = e.target.closest('[data-rmbot]'); if (rm) { net.removeBot(+rm.dataset.rmbot); return true; }
  return false;
}

/**
 * Qué bot juega por cada asiento: un bot de la sala o de la partida local, o (online) una persona que lleva desconectada
 * `graceMs` o más: la reemplaza un bot medio hasta que vuelva (con la reconexión el asiento es suyo otra vez).
 * La gracia evita que un corte corto, o el cambio de anfitrión, le pase la mesa a un bot.
 */
export function createSeatBots({ net, getLocal, graceMs = 20000, replaceLevel = 'medio', now = () => Date.now() }) {
  const since = new Map();
  const seatLevel = seat => {
    if (!net.mode) return getLocal()?.[seat] || null;
    const p = net.lobby[seat]; if (!p) return null;
    if (p.bot) return p.bot;
    if (!net.started || p.online !== false) { since.delete(seat); return null; }
    if (!since.has(seat)) since.set(seat, now());
    return now() - since.get(seat) >= graceMs ? replaceLevel : null;
  };
  /** Solo los bots de verdad (no los reemplazos), para las estadísticas. */
  const realBots = n => { const out = {}; for (let i = 0; i < n; i++) { const l = net.mode ? net.lobby[i]?.bot : getLocal()?.[i]; if (l) out[i] = l; } return out; };
  return { seatLevel, realBots };
}

/** Conecta el conductor de bots a un juego con su estado y su "aplicar jugada". Devuelve { tick }; tick se llama tras cada cambio. */
export function startBots({ loadGame, getState, levelOf, submit, active, delayMs = 1200 }) {
  let drv = null;
  loadGame().then(game => { drv = createBotDriver({ game, getState, levelOf, submit, active, maxMs: loadUltraMs(), delayMs }); drv.tick(); });
  return { tick: () => drv?.tick(), setMaxMs: ms => { saveUltraMs(ms); drv?.setMaxMs(ms); }, stop: () => drv?.stop() };
}
