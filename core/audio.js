// core/audio.js — música de fondo, efectos sintetizados y el panel de sonido (🔊), iguales para todos los juegos.
//
// Cada juego crea su audio con createAudio() y arma sus propios efectos con tone / noise / bell (por ejemplo
// el "clac" de una ficha o el golpe de un dado). La lista de temas y los créditos son los mismos para todos.
// El panel usa los mismos ids en todas las páginas: #soundPanel, #sMusic, #sMusicVol, #sSfx, #sSfxVol, #sNow,
// #sNext, #sCredits, #btnSound y (en la pantalla de inicio) #btnSoundSetup.

// Música medieval con licencias libres (lista y créditos tomados del juego Agartha de Patoje).
export const TRACKS = [
  ['one-bard-band', 'One Bard Band', 'Alexander Nakarada', 'CC BY 4.0'],
  ['tavern-brawl', 'Tavern Brawl', 'Alexander Nakarada ft. Kevin MacLeod', 'CC BY 4.0'],
  ['forest-walk', 'Forest Walk', 'Alexander Nakarada', 'CC BY 4.0'],
  ['adventure', 'Adventure', 'Alexander Nakarada', 'CC BY 4.0'],
  ['now-we-ride', 'Now We Ride', 'Alexander Nakarada', 'CC BY 4.0'],
  ['old-tower-inn', 'Medieval: The Old Tower Inn', 'RandomMind', 'CC0'],
  ['kings-feast', "Medieval: King's Feast", 'RandomMind', 'CC0'],
  ['market-day', 'Market Day', 'RandomMind', 'CC0'],
  ['exploration', 'Medieval: Exploration', 'RandomMind', 'CC0'],
  ['rejoicing', 'Medieval: Rejoicing', 'RandomMind', 'CC0'],
  ['fireside-tales', 'Fireside Tales', 'Darren Curtis', 'CC BY 3.0'],
  ['ale-and-anecdotes', 'Ale And Anecdotes', 'Darren Curtis', 'CC BY 3.0'],
  ['a-robust-crew', 'A Robust Crew', 'Darren Curtis', 'CC BY 3.0'],
  ['minstrels-song', "Minstrel's Song", 'Keys of Moon', 'CC BY 4.0'],
  ['bustling-village', 'Bustling Village', 'PeriTune', 'CC BY 4.0'],
].map(([file, title, author, license]) => ({ file, title, author, license }));

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * @param opts.key         clave de localStorage donde se guardan los volúmenes
 * @param opts.dir         carpeta de los mp3
 * @param opts.legacyOff   clave vieja que, si vale 'off', apaga los efectos (para no perder lo que ya eligió cada uno)
 */
export function createAudio({ tracks = TRACKS, key = 'comarca-sonido', dir = 'music', legacyOff = 'comarca-sound' } = {}) {
  const $ = s => document.querySelector(s);
  const snd = { ctx: null, unlocked: false, music: null, queue: [], now: null, cfg: { musicOn: true, musicVol: 0.3, sfxOn: true, sfxVol: 0.7 } };
  try { Object.assign(snd.cfg, JSON.parse(localStorage.getItem(key) || '{}')); if (legacyOff && localStorage.getItem(legacyOff) === 'off') snd.cfg.sfxOn = false; } catch { }
  const save = () => { try { localStorage.setItem(key, JSON.stringify(snd.cfg)); } catch { } };

  function audio() {
    if (!snd.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; snd.ctx = new AC(); }
    if (snd.ctx.state === 'suspended') snd.ctx.resume();
    return snd.ctx;
  }
  function nextTrack() {
    if (!snd.music) return;
    if (!snd.queue.length) {
      const a = tracks.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      if (snd.now && a[0].file === snd.now.file) a.push(a.shift());
      snd.queue = a;
    }
    snd.now = snd.queue.shift();
    snd.music.src = `${dir}/${snd.now.file}.mp3`;
    if (snd.cfg.musicOn && snd.unlocked) snd.music.play().catch(() => { });
    renderPanel();
  }
  function applyMusic() {
    if (!snd.music) { snd.music = new Audio(); snd.music.preload = 'none'; snd.music.addEventListener('ended', nextTrack); snd.music.addEventListener('error', () => setTimeout(nextTrack, 1500)); }
    snd.music.volume = snd.cfg.musicVol;
    if (snd.cfg.musicOn && snd.unlocked) { if (!snd.music.src) nextTrack(); else snd.music.play().catch(() => { }); }
    else snd.music.pause();
  }
  // el navegador solo deja sonar después de que tocaste algo en la página
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { snd.unlocked = true; audio(); applyMusic(); }, { once: true, capture: true });

  // ── efectos ──
  const sfxOut = (ctx, vol) => { const g = ctx.createGain(); g.gain.value = vol * snd.cfg.sfxVol; g.connect(ctx.destination); return g; };
  function sfxReady() { if (!snd.cfg.sfxOn || !snd.unlocked) return null; const c = audio(); return c && c.state === 'running' ? c : null; }
  function tone(freq, dur, { type = 'sine', gain = 0.3, at = 0, slide = 0, attack = 0.005 } = {}) {
    const c = sfxReady(); if (!c) return;
    const t = c.currentTime + at, o = c.createOscillator(), env = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(1, t + attack); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(env).connect(sfxOut(c, gain)); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(dur, { gain = 0.4, at = 0, freq = 1200, q = 1 } = {}) {
    const c = sfxReady(); if (!c) return;
    const t = c.currentTime + at, buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
    const src = c.createBufferSource(), f = c.createBiquadFilter(); src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    src.connect(f).connect(sfxOut(c, gain)); src.start(t);
  }
  // efectos grabados (archivos): se bajan y decodifican una vez y después suenan al instante
  const bufs = new Map();
  function load(url) {
    if (!bufs.has(url)) bufs.set(url, fetch(url).then(r => r.arrayBuffer()).then(b => new Promise((ok, ko) => (audio() || ko()).decodeAudioData(b, ok, ko))).catch(() => null));
    return bufs.get(url);
  }
  /** Hace sonar un archivo de efecto (si los efectos están prendidos). `rate` cambia la altura un poco para que no suene siempre igual. */
  function sample(url, { gain = 0.6, at = 0, rate = 1 } = {}) {
    const c = sfxReady(); if (!c) { load(url); return; }
    load(url).then(buf => { if (!buf) return; const s = c.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate; s.connect(sfxOut(c, gain)); s.start(c.currentTime + at); });
  }
  // campana: fundamental + parciales inarmónicos que se apagan rápido
  function bell(t, freq, vol, dur = 1.6) {
    const ctx = sfxReady(); if (!ctx) return;
    const out = sfxOut(ctx, 1); out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(vol * snd.cfg.sfxVol, t + 0.008); out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    for (const [r, a, d] of [[1, 1, 1], [2.01, 0.45, 0.6], [2.76, 0.25, 0.4], [4.07, 0.12, 0.25]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = freq * r;
      g.gain.setValueAtTime(a, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur * d);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + dur);
    }
  }

  // ── panel de sonido ──
  function renderPanel() {
    const c = snd.cfg, el = $('#soundPanel');
    for (const b of ['#btnSound', '#btnSoundSetup']) { const e = $(b); if (e) { e.classList.toggle('muted', !c.musicOn && !c.sfxOn); if (b === '#btnSound') e.title = 'Sonido y música'; } }
    if (!el) return;
    el.querySelector('#sMusic').checked = c.musicOn; el.querySelector('#sMusicVol').value = Math.round(c.musicVol * 100);
    el.querySelector('#sSfx').checked = c.sfxOn; el.querySelector('#sSfxVol').value = Math.round(c.sfxVol * 100);
    el.querySelector('#sNow').innerHTML = snd.now ? `<b>${esc(snd.now.title)}</b><br>${esc(snd.now.author)} · ${snd.now.license}` : (c.musicOn ? 'La música arranca cuando tocás algo en la página.' : 'Música apagada');
  }
  /**
   * Conecta el panel con la página.
   * @param opts.onSfxOn      qué sonido hacer al prender los efectos
   * @param opts.onSfxVolume  qué sonido hacer al soltar el volumen de los efectos
   * @param opts.onCredits    qué hacer con el botón "Créditos" (abrir la ayuda en la sección de música)
   */
  function initPanel({ onSfxOn = () => { }, onSfxVolume = () => { }, onCredits = () => { } } = {}) {
    const toggle = e => { e.stopPropagation(); snd.unlocked = true; const el = $('#soundPanel'); el.hidden = !el.hidden; el.classList.toggle('fromSetup', !!$('#setup') && !$('#setup').hidden && !$('#setup').classList.contains('hidden')); renderPanel(); };
    $('#btnSound').onclick = toggle; if ($('#btnSoundSetup')) $('#btnSoundSetup').onclick = toggle;
    $('#sMusic').onchange = e => { snd.cfg.musicOn = e.target.checked; save(); applyMusic(); renderPanel(); };
    $('#sMusicVol').oninput = e => { snd.cfg.musicVol = e.target.value / 100; save(); if (snd.music) snd.music.volume = snd.cfg.musicVol; };
    $('#sSfx').onchange = e => { snd.cfg.sfxOn = e.target.checked; save(); renderPanel(); if (snd.cfg.sfxOn) onSfxOn(); };
    $('#sSfxVol').oninput = e => { snd.cfg.sfxVol = e.target.value / 100; save(); };
    $('#sSfxVol').onchange = () => onSfxVolume();
    $('#sNext').onclick = () => { if (!snd.cfg.musicOn) { snd.cfg.musicOn = true; save(); } snd.unlocked = true; if (!snd.music) applyMusic(); nextTrack(); };
    $('#sCredits').onclick = () => { $('#soundPanel').hidden = true; onCredits(); };
    // se cierra al tocar afuera
    document.addEventListener('pointerdown', e => { const el = $('#soundPanel'); if (!el.hidden && !el.contains(e.target) && !e.target.closest('#btnSound, #btnSoundSetup')) el.hidden = true; });
    renderPanel();
  }
  return { snd, save, audio, nextTrack, applyMusic, sfxReady, tone, noise, bell, sample, load, renderPanel, initPanel };
}
