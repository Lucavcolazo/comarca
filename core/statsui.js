// core/statsui.js — guardar la partida al terminar y el panel de estadísticas (perfil, contra la IA, ranking, historial, archivo).
import { openStats, buildRecord, normName, MIN_RANKING, LEVELS } from './storage.js?v=2';

let _stats; export const stats = () => (_stats ||= openStats());
const NAME_KEY = 'comarca-stats-nombre';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LV = { facil: 'IA fácil', medio: 'IA media', ultra: 'IA ultra' };
export const fmtTime = s => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`);

/**
 * Guarda una partida terminada. Se puede llamar las veces que haga falta (una por compu, una por recarga):
 * la misma partida nunca cuenta dos veces. Devuelve el registro o null si no corresponde.
 */
export async function recordGameEnd(game, state, extra = {}) {
  try {
    if (!game.isOver(state)) return null;
    const rec = buildRecord(game, state, extra), added = await stats().add(rec);
    const humans = rec.jugadores.filter(j => !j.bot); if (humans.length && !localStorage.getItem(NAME_KEY)) localStorage.setItem(NAME_KEY, humans[0].nombre);
    return { rec, added };
  } catch (e) { console.warn('no se pudo guardar la estadística', e); return null; }
}

const CSS = `#statsBtn{position:fixed;left:12px;bottom:12px;z-index:30;padding:7px 12px;border-radius:10px;border:1px solid rgba(233,216,176,.25);background:rgba(26,20,15,.82);color:#f3e9d2;font:inherit;cursor:pointer}
#statsModal{position:fixed;inset:0;z-index:200;display:grid;place-items:center;background:rgba(10,7,4,.78);padding:14px;font:14px/1.4 "Alegreya Sans",system-ui,sans-serif;color:#f3e9d2}
#statsModal .sc{width:min(640px,100%);max-height:92vh;overflow:auto;padding:20px;background:linear-gradient(180deg,#2a2018,#1d1611);border:1px solid rgba(233,216,176,.16);border-radius:16px}
#statsModal h2{font-family:Cinzel,serif;color:#e9c46a;margin:0 0 8px;text-align:center}
#statsModal .tabs{display:flex;gap:4px;margin:8px 0;background:rgba(0,0,0,.25);border-radius:10px;padding:3px}
#statsModal .tabs button{flex:1;border:0;background:none;color:inherit;padding:6px;border-radius:8px;cursor:pointer;font:inherit}
#statsModal .tabs .on{background:#e9c46a;color:#2a1d0c;font-weight:700}
#statsModal input,#statsModal select{font:inherit;color:#f3e9d2;background:rgba(0,0,0,.25);border:1px solid rgba(233,216,176,.16);border-radius:8px;padding:6px 10px}
#statsModal table{width:100%;border-collapse:collapse;margin:8px 0}#statsModal td,#statsModal th{padding:4px 8px;text-align:left;border-bottom:1px solid rgba(233,216,176,.1)}
#statsModal .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:8px;margin:8px 0}#statsModal .kpi{background:rgba(255,255,255,.05);border-radius:10px;padding:8px;text-align:center}
#statsModal .kpi b{display:block;font-size:20px;color:#e9c46a}#statsModal .mute{color:#b8a98a}#statsModal button.b{font:inherit;color:inherit;border:1px solid rgba(233,216,176,.2);background:rgba(255,255,255,.06);border-radius:8px;padding:6px 10px;cursor:pointer}`;

/** Botón flotante "Estadísticas" (una vez por página). */
export function mountStatsButton(juego, getName) {
  if (document.getElementById('statsBtn')) return;
  const b = document.createElement('button'); b.id = 'statsBtn'; b.textContent = '📊 Estadísticas'; b.onclick = () => openStatsPanel({ juego, nombre: getName?.() });
  document.body.appendChild(b);
}

export async function openStatsPanel({ juego, nombre } = {}) {
  document.getElementById('statsModal')?.remove();
  if (!document.getElementById('statsCss')) { const s = document.createElement('style'); s.id = 'statsCss'; s.textContent = CSS; document.head.appendChild(s); }
  const m = document.createElement('div'); m.id = 'statsModal'; document.body.appendChild(m);
  let tab = 'perfil', name = nombre || localStorage.getItem(NAME_KEY) || '', msg = '';
  const all = await stats().all(), games = [...new Set(all.map(p => p.juego))];
  if (!juego || !games.includes(juego)) juego = juego || games[0] || '';
  const nameList = () => [...new Map(all.filter(p => p.juego === juego).flatMap(p => p.jugadores.filter(j => !j.bot).map(j => [normName(j.nombre), j.nombre]))).values()];
  async function render() {
    const body = { perfil: perfilHtml, ia: iaHtml, ranking: rankingHtml, historial: historialHtml, archivo: archivoHtml }[tab];
    m.innerHTML = `<div class="sc"><h2>Estadísticas</h2>
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
        <select id="sj">${(games.length ? games : [juego]).map(g => `<option value="${g}" ${g === juego ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>
        <input id="sn" list="sl" placeholder="Tu nombre" value="${esc(name)}" maxlength="16"><datalist id="sl">${nameList().map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>
      <div class="tabs">${[['perfil', 'Perfil'], ['ia', 'Contra la IA'], ['ranking', 'Ranking'], ['historial', 'Historial'], ['archivo', 'Archivo']].map(([k, t]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${t}</button>`).join('')}</div>
      <div id="sb">${await body()}</div><p class="mute" id="sm">${esc(msg)}</p><div style="text-align:center"><button class="b" data-close>Cerrar</button></div></div>`;
  }
  const kpi = (v, t) => `<div class="kpi"><b>${v}</b>${t}</div>`;
  const pct = x => Math.round(x * 100) + ' %';
  async function perfilHtml() {
    if (!name) return '<p class="mute">Escribí tu nombre para ver tus números. No hace falta cuenta: el nombre es tu identidad (sin importar mayúsculas, tildes ni espacios).</p>';
    const p = await stats().profile(name, juego);
    if (!p.partidas) return `<p class="mute">Todavía no hay partidas de “${esc(name)}” en este juego.</p>`;
    return `<div class="kpis">${kpi(p.partidas, 'partidas')}${kpi(p.victorias, 'victorias')}${kpi(pct(p.porcentaje), 'ganadas')}${kpi(p.promedio.toFixed(1), 'puntos promedio')}${kpi(p.mejor, 'mejor puntaje')}${kpi(p.mejorRacha, 'mejor racha')}</div>
      <p class="mute">Duración media: ${fmtTime(p.duracionMedia_s)} · racha actual: ${p.rachaActual}</p>
      ${Object.keys(p.desglose).length ? `<table><tr><th>De dónde salen tus puntos</th><th>Promedio</th></tr>${Object.entries(p.desglose).map(([c, v]) => `<tr><td>${esc(c)}</td><td>${v.toFixed(1)}</td></tr>`).join('')}</table>` : ''}`;
  }
  async function iaHtml() {
    if (!name) return '<p class="mute">Escribí tu nombre.</p>';
    const v = await stats().vsAI(name, juego);
    return `<table><tr><th>Rival</th><th>Partidas</th><th>Ganadas</th><th></th></tr>${LEVELS.map(l => `<tr><td>${LV[l]}</td><td>${v[l].partidas}</td><td>${v[l].victorias}</td><td>${v[l].partidas ? pct(v[l].victorias / v[l].partidas) : '·'}</td></tr>`).join('')}</table><p class="mute">Cuenta las partidas en las que había un bot de ese nivel en la mesa.</p>`;
  }
  async function rankingHtml() {
    const r = await stats().ranking(juego);
    return r.length ? `<table><tr><th>#</th><th>Jugador</th><th>Partidas</th><th>Ganadas</th><th>Promedio</th></tr>${r.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.nombre)}</td><td>${x.partidas}</td><td>${pct(x.porcentaje)}</td><td>${x.promedio.toFixed(1)}</td></tr>`).join('')}</table>` : `<p class="mute">Para entrar al ranking hacen falta ${MIN_RANKING} partidas en este juego.</p>`;
  }
  async function historialHtml() {
    if (!name) return '<p class="mute">Escribí tu nombre.</p>';
    const h = await stats().history(name, juego);
    return h.length ? `<table><tr><th>Fecha</th><th></th><th>Puntos</th><th>Contra</th><th>Duró</th></tr>${h.slice(0, 50).map(x => `<tr><td>${new Date(x.fecha).toLocaleDateString()}</td><td>${x.gano ? '🏆' : ''}</td><td>${x.puntos}</td><td>${x.rivales.map(r => esc(r.nombre) + (r.bot ? ` (${LV[r.bot]})` : '') + ' ' + r.puntos).join(', ')}</td><td>${fmtTime(x.duracion_s)}</td></tr>`).join('')}</table>` : '<p class="mute">Sin partidas.</p>';
  }
  async function archivoHtml() {
    return `<p class="mute">Llevate tus estadísticas a otra compu, o sumá las de un archivo. Las partidas que ya estén no se cuentan dos veces.</p>
      <p><button class="b" id="exp">Descargar archivo</button> <button class="b" id="imp">Importar archivo…</button> <input type="file" id="fi" accept=".json" hidden></p>`;
  }
  m.onclick = async e => {
    const t = e.target;
    if (t === m || t.dataset.close != null) return m.remove();
    if (t.dataset.t) { tab = t.dataset.t; msg = ''; return render(); }
    if (t.id === 'exp') {
      const url = URL.createObjectURL(new Blob([await stats().exportJSON()], { type: 'application/json' })), a = document.createElement('a');
      a.href = url; a.download = 'estadisticas-comarca.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    if (t.id === 'imp') m.querySelector('#fi').click();
  };
  m.onchange = async e => {
    if (e.target.id === 'sj') { juego = e.target.value; return render(); }
    if (e.target.id === 'sn') { name = e.target.value.trim(); localStorage.setItem(NAME_KEY, name); return render(); }
    if (e.target.id === 'fi' && e.target.files[0]) {
      try { const r = await stats().importJSON(await e.target.files[0].text()); msg = `Se sumaron ${r.nuevas} partidas (${r.repetidas} ya estaban, ${r.invalidas} inválidas).`; all.length = 0; all.push(...await stats().all()); }
      catch (err) { msg = 'No se pudo importar: ' + err.message; }
      render();
    }
  };
  render();
}
