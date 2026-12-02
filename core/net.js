// core/net.js — salas con código por PeerJS (WebRTC directo entre navegadores, sin servidor propio).
//
// El navegador de quien crea la sala es el anfitrión: valida las jugadas y reparte el estado. Si se va, otro jugador
// toma la misma sala (mismo código y link) y la partida sigue. Esto es lo de Comarca (que ya sabía migrar el
// anfitrión), pasado a una clase que no sabe nada del juego: cada juego le pasa qué hacer con las jugadas y los mensajes.
//
// Mensajes (iguales a los que ya usaba Comarca, así los dos juegos hablan el mismo idioma):
//   cliente → anfitrión: hello · action · ping · y los que cada juego defina con net.on(tipo, fn)
//   anfitrión → cliente: lobby · welcome · state · error · ping · y los que cada juego defina
// El estado completo se manda tal cual hasta la Fase 4 (después viaja una vista por asiento, ver core/crypto).

// Relay (TURN) de Metered para cuando dos casas no logran conectarse directo (routers con NAT estricto).
// Las credenciales quedan públicas: lo peor que puede pasar es que alguien gaste el cupo gratis.
const TURN = { username: '24c02eeeaadce473011d9afa', credential: 'TAAyEDRHBJz/uJok' };
export const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun.relay.metered.ca:80'] },
  { urls: 'turn:global.relay.metered.ca:80', ...TURN },
  { urls: 'turn:global.relay.metered.ca:80?transport=tcp', ...TURN },
  { urls: 'turn:global.relay.metered.ca:443', ...TURN },
  { urls: 'turns:global.relay.metered.ca:443?transport=tcp', ...TURN },
];
export const PALETTE = ['#c8372d', '#2f63c4', '#1f8f52', '#e2a521', '#2a2a30', '#8a45c2'];
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const genCode = () => Array.from({ length: 5 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join('');

export class Net {
  /**
   * @param opts.prefix       prefijo del id de la sala (cada juego el suyo, para no mezclar salas)
   * @param opts.maxPlayers   cuántos entran como mucho
   * @param opts.palette      colores que se reparten en la sala
   * @param opts.Peer         constructor de PeerJS (por defecto el global; los tests pasan uno falso)
   * @param opts.forceRelay   obliga a pasar todo por el relay (para probarlo)
   */
  constructor({ prefix, maxPlayers = 6, palette = PALETTE, Peer = globalThis.Peer, forceRelay = false } = {}) {
    Object.assign(this, { prefix, maxPlayers, palette, Peer, forceRelay });
    this.reset();
    this.handlers = {};          // mensajes propios de cada juego: net.on('react', (msg, seat) => …)
    // ── lo que cada juego engancha ──
    this.onLobby = () => { };    // cambió la sala (entra o sale alguien, color nuevo)
    this.onStatus = () => { };   // texto para mostrar ("Creando sala…", errores)
    this.onView = () => { };     // cliente: llegó SU vista de la partida ({ view, seat }): sin lo que no le corresponde ver
    this.onState = () => { };    // cliente: llegó el estado de la partida ({ state, fresh, now })
    this.onAction = () => { };   // anfitrión: un jugador mandó una jugada (seat, action)
    this.getState = () => null;  // anfitrión: el estado actual (para el que entra o se reconecta)
    this.onWatcher = () => { };  // anfitrión: alguien entró a mirar
    this.onHostLeft = () => { }; // cliente: se fue el anfitrión
    this.onBecomingHost = () => undefined; // justo antes de pasar a ser anfitrión (puede devolver algo que recibe onBecameHost)
    this.onBecameHost = () => { };// este navegador pasó a ser el anfitrión
  }
  reset() {
    Object.assign(this, { mode: null, peer: null, conns: new Map(), host: null, code: null, seat: 0, lobby: [], started: false, watching: false, migrating: false, hostSeat: 0, skew: 0, watchers: new Set(), lastSeen: 0 });
  }
  /** Registra qué hacer con un tipo de mensaje propio del juego. */
  on(type, fn) { this.handlers[type] = fn; return this; }
  get isHost() { return this.mode === 'host'; }
  get online() { return !!this.mode; }
  get inRoom() { return !!this.mode && !!this.code && (this.mode === 'host' || this.lobby.length > 0); }
  peerOptions() { return { config: { iceServers: ICE_SERVERS, ...(this.forceRelay ? { iceTransportPolicy: 'relay' } : {}) } }; }
  leave() { try { this.peer?.destroy(); } catch { } clearTimeout(this.reconnectTimer); this.stopHeartbeat(); this.reset(); this.onLobby(); }

  // ───────────── anfitrión ─────────────
  /**
   * Crea la sala. `resume` (opcional) vuelve a abrir una partida guardada: { code, lobby, seat } con el mismo código si está libre,
   * los mismos asientos (los demás entran con su nombre y recuperan el suyo) y la partida ya empezada.
   */
  createRoom(name, resume = null) {
    if (!this.Peer) return this.onStatus('No se pudo cargar la librería online (PeerJS). Revisá tu conexión.');
    if (!name) return this.onStatus('Poné tu nombre primero.');
    this.onStatus('Creando sala…');
    this.mode = 'host'; this.code = resume?.code || genCode(); this.seat = resume?.seat ?? 0;
    this.lobby = resume?.lobby ? resume.lobby.map((p, i) => ({ ...p, id: i === this.seat ? 'host' : p.bot ? 'bot:' + p.name : null, online: i === this.seat || !!p.bot })) : [{ name, color: this.palette[0], id: 'host', online: true }];
    if (resume?.lobby) this.started = true;
    const peer = (this.peer = new this.Peer(this.prefix + this.code, this.peerOptions()));
    peer.on('open', () => { peer.wasOpen = true; this.onStatus(['localhost', '127.0.0.1'].includes(location.hostname) ? 'Ojo: el juego está en localhost. Para que tus amigos entren, el juego tiene que estar publicado en una dirección pública.' : ''); this.onLobby(); });
    peer.on('error', e => {
      if (e.type === 'unavailable-id' && !peer.wasOpen) { peer.destroy(); this.mode = null; return this.createRoom(name, resume && { ...resume, code: null }); } // el código ya existía: otro
      if (e.type === 'unavailable-id' || ['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected'].includes(e.type)) return this.keepHostReachable(peer);
      this.onStatus('Error de conexión: ' + e.type);
    });
    this.hostPeerEvents(peer); this.startHeartbeat();
  }
  // Lo que hace el anfitrión con su conexión (al crear la sala y al tomar el mando si se va el anfitrión)
  hostPeerEvents(peer) {
    // Si el navegador corta la conexión con el servidor de encuentro, los que ya están siguen conectados pero nadie nuevo
    // puede encontrar la sala: se vuelve a registrar enseguida y cada vez que la pestaña vuelve.
    peer.on('disconnected', () => this.keepHostReachable(peer));
    peer.on('connection', conn => {
      conn.lastSeen = Date.now();
      conn.on('data', m => { conn.lastSeen = Date.now(); if (m.t !== 'ping') this.hostOnData(conn, m); });
      conn.on('close', () => this.dropConn(conn));
    });
  }
  keepHostReachable(peer, delay = 800) {
    if (this.mode !== 'host' || this.peer !== peer || peer.destroyed || !peer.disconnected) return;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      if (this.peer !== peer || peer.destroyed || !peer.disconnected) return;
      try { peer.reconnect(); } catch { }
      this.keepHostReachable(peer, Math.min(delay * 2, 8000)); // si sigue sin red, reintenta con espera creciente
    }, delay);
  }
  seatOf(conn) { return this.lobby.findIndex(p => p.id === conn.peer); }
  dropConn(conn) {
    if (this.conns.get(conn.peer) !== conn) return;
    const i = this.seatOf(conn);
    this.conns.delete(conn.peer); this.watchers.delete(conn.peer);
    try { conn.close(); } catch { }
    if (i < 0) return;
    if (this.started) this.lobby[i].online = false; else this.lobby.splice(i, 1);
    this.broadcastLobby();
  }
  hostOnData(conn, m) {
    if (m.t === 'hello') return this.hostHello(conn, m);
    const seat = this.seatOf(conn);
    if (m.t === 'action') { if (seat >= 0) this.onAction(seat, m.a, conn); return; }
    if (m.t === 'color') return this.cycleColor(seat);
    this.handlers[m.t]?.(m, seat, conn);
  }
  hostHello(conn, m) {
    let p = this.lobby.find(q => q.name === m.name && q.online === false);
    if (!p && this.started) { // la partida ya empezó: entra a mirar
      this.conns.set(conn.peer, conn); this.watchers.add(conn.peer);
      conn.send({ t: 'welcome', seat: -1, code: this.code, watching: true });
      const st = this.getState(); if (st) conn.send({ t: 'state', state: st, now: Date.now(), fresh: true });
      this.onWatcher(String(m.name || 'Alguien').slice(0, 16));
      return;
    }
    if (!p) {
      if (this.lobby.length >= this.maxPlayers) return conn.send({ t: 'error', msg: `La sala está llena (máximo ${this.maxPlayers}).` });
      let name = String(m.name || 'Jugador').slice(0, 16);
      while (this.lobby.some(q => q.name === name)) name += '·';
      p = { name, color: this.palette.find(c => !this.lobby.some(q => q.color === c)), id: conn.peer, online: true };
      this.lobby.push(p);
    } else { p.id = conn.peer; p.online = true; }
    this.conns.set(conn.peer, conn);
    this.broadcastLobby();
    if (this.started) { conn.send({ t: 'welcome', seat: this.lobby.indexOf(p), code: this.code }); const st = this.getState(); if (st) conn.send({ t: 'state', state: st, now: Date.now(), fresh: true }); }
  }
  /** Anfitrión, antes de empezar: suma un bot de nivel 'facil' | 'medio' | 'ultra' a la sala. Los bots no tienen conexión: los maneja el anfitrión. */
  addBot(level, label) {
    if (this.mode !== 'host' || this.started || this.lobby.length >= this.maxPlayers) return false;
    const n = this.lobby.filter(p => p.bot).length + 1; let name = `${label || 'Bot'} ${n}`; while (this.lobby.some(q => q.name === name)) name += '·';
    this.lobby.push({ name, color: this.palette.find(c => !this.lobby.some(q => q.color === c)), id: 'bot:' + name, online: true, bot: level });
    this.broadcastLobby(); return true;
  }
  removeBot(i) {
    if (this.mode !== 'host' || this.started || !this.lobby[i]?.bot) return false;
    this.lobby.splice(i, 1); this.broadcastLobby(); return true;
  }
  /** Cambiar el color en la sala: el anfitrión le asigna el siguiente color libre. */
  cycleColor(i) {
    if (this.mode !== 'host' || this.started || i < 0 || !this.lobby[i]) return;
    const used = this.lobby.map(p => p.color); let k = this.palette.indexOf(this.lobby[i].color);
    for (let t = 0; t < this.palette.length; t++) { k = (k + 1) % this.palette.length; if (!used.includes(this.palette[k])) break; }
    this.lobby[i].color = this.palette[k]; this.broadcastLobby();
  }
  broadcast(m) { for (const c of this.conns.values()) if (c.open) c.send(m); }
  /** Manda un mensaje solo a quienes están en los asientos dados (los tratos y las vistas por asiento). */
  sendToSeats(m, seats) { for (const c of this.conns.values()) if (c.open && seats.includes(this.seatOf(c))) c.send(m); }
  broadcastLobby() {
    const players = this.lobby.map(({ name, color, online, bot }) => ({ name, color, online, ...(bot ? { bot } : {}) }));
    const hostSeat = this.lobby.findIndex(p => p.id === 'host');
    for (const c of this.conns.values()) if (c.open) c.send({ t: 'lobby', players, seat: this.seatOf(c), code: this.code, hostSeat });
    this.onLobby();
  }
  /** El anfitrión marca la partida como empezada. */
  markStarted() { this.started = true; this.broadcastLobby(); }
  /** Manda el estado a todos (anfitrión). `fresh` = partida nueva: los clientes la arman de cero. */
  /** En lugar del estado completo, a cada jugador solo lo que su asiento puede ver (game.view). Es la base del juego sin confiar en el anfitrión (Fase 4). */
  pushViews(game, state, fresh = false) {
    for (const c of this.conns.values()) if (c.open) { const seat = this.seatOf(c); c.send({ t: 'view', view: game.view(state, seat < 0 ? -1 : seat), fresh }); }
  }
  pushState(state, fresh = false) { this.broadcast({ t: 'state', state, now: Date.now(), ...(fresh ? { fresh: true } : {}) }); }

  // ───────────── cliente ─────────────
  joinRoom(name, codeArg) {
    if (!this.Peer) return this.onStatus('No se pudo cargar la librería online (PeerJS). Revisá tu conexión.');
    if (!name) return this.onStatus('Poné tu nombre primero.');
    const code = String(codeArg || '').trim().toUpperCase();
    if (code.length !== 5) return this.onStatus('El código tiene 5 letras.');
    this.onStatus('Conectando…');
    this.mode = 'client'; this.code = code; this.lobby = []; this.myName = name;
    const peer = (this.peer = new this.Peer(this.peerOptions()));
    const giveUp = setTimeout(() => {
      if (this.peer !== peer || this.lobby.length) return;
      this.onStatus('No se pudo entrar a la sala. Pedile a quien la creó que vuelva a la pestaña del juego y probá de nuevo. Si sigue sin andar, puede ser tu red (datos móviles o wifi con restricciones).');
      try { peer.destroy(); } catch { }
      this.mode = null; this.code = null; this.onLobby();
    }, 15000);
    peer.on('open', () => this.connectToHost(peer, () => clearTimeout(giveUp)));
    peer.on('error', e => { this.onStatus(e.type === 'peer-unavailable' ? 'No hay ninguna sala con ese código.' : 'Error de conexión: ' + e.type); if (!this.started) this.leave(); });
    this.startHeartbeat();
  }
  connectToHost(peer, onOpen) {
    const conn = (this.host = peer.connect(this.prefix + this.code, { reliable: true }));
    conn.on('open', () => { onOpen?.(); this.migrating = false; this.lastSeen = Date.now(); conn.send({ t: 'hello', name: this.myName || this.lobby[this.seat]?.name }); });
    conn.on('data', m => this.clientOnData(m));
    conn.on('close', () => {
      if (this.host !== conn || this.mode !== 'client') return;
      if (this.started) return this.hostLeft();
      this.onStatus('Se perdió la conexión con la sala.');
    });
    return conn;
  }
  clientOnData(m) {
    this.lastSeen = Date.now();
    if (m.t === 'ping') return;
    if (m.t === 'lobby') {
      this.lobby = m.players; this.hostSeat = m.hostSeat ?? 0;
      if (m.seat >= 0) { this.seat = m.seat; this.watching = false; } else if (this.started) { this.watching = true; this.seat = -1; }
      this.onStatus(''); this.onLobby();
    } else if (m.t === 'welcome') { this.seat = m.seat; if (m.watching) this.watching = true; this.onLobby(); }
    else if (m.t === 'error') { this.onStatus(m.msg); this.leave(); }
    else if (m.t === 'view') this.onView({ view: m.view, seat: this.seat, fresh: !!m.fresh });
    else if (m.t === 'state') { if (m.now) this.skew = Date.now() - m.now; if (m.fresh || !this.started) this.started = true; this.onState({ state: m.state, fresh: !!m.fresh, now: m.now }); }
    else this.handlers[m.t]?.(m);
  }
  /** Manda al anfitrión una jugada (cliente) o la aplica directo (anfitrión: onAction con su propio asiento). */
  sendAction(a) { if (this.mode === 'host') this.onAction(this.seat, a, null); else if (this.host?.open) this.host.send({ t: 'action', a }); }
  /** Manda un mensaje propio del juego: al anfitrión si sos cliente, a todos si sos anfitrión. */
  send(m) { if (this.mode === 'host') this.broadcast(m); else if (this.host?.open) this.host.send(m); }
  sendToHost(m) { if (this.host?.open) this.host.send(m); }

  // ───────────── latido ─────────────
  // La conexión directa entre navegadores no siempre avisa cuando la otra pestaña se cierra: cada 2 s todos mandan "sigo acá".
  // Si el anfitrión calla 7 s se busca uno nuevo; si un jugador calla 10 s, el anfitrión lo marca desconectado.
  startHeartbeat() {
    if (this.hb) return;
    this.hb = setInterval(() => {
      if (this.mode === 'host') {
        this.broadcast({ t: 'ping' });
        for (const c of [...this.conns.values()]) if (Date.now() - (c.lastSeen || 0) > 10000) this.dropConn(c);
        if (this.peer) this.keepHostReachable(this.peer);
      } else if (this.mode === 'client' && this.host?.open) {
        try { this.host.send({ t: 'ping' }); } catch { }
        if (this.started && !this.migrating && Date.now() - (this.lastSeen || Date.now()) > 7000) { try { this.host.close(); } catch { } this.hostLeft(); }
      }
    }, 2000);
    if (typeof document !== 'undefined') {
      this._vis = () => { if (!document.hidden && this.peer) this.keepHostReachable(this.peer, 0); };
      document.addEventListener('visibilitychange', this._vis); addEventListener('online', this._vis);
    }
  }
  stopHeartbeat() {
    clearInterval(this.hb); this.hb = null;
    if (this._vis) { document.removeEventListener('visibilitychange', this._vis); removeEventListener('online', this._vis); this._vis = null; }
  }

  // ───────────── si se va el anfitrión, la partida sigue ─────────────
  // Todos tienen el último estado. Se elige un nuevo anfitrión siempre igual en todas las compus: el primer jugador conectado
  // (en orden de asiento) que no sea el que se fue. Ese registra la MISMA sala (mismo código y link) y los demás se vuelven
  // a conectar solos, por su nombre. Si el elegido tampoco está, a los pocos segundos lo intenta el siguiente.
  hostLeft() {
    if (this.migrating) return;
    this.migrating = true;
    const gone = this.hostSeat ?? 0;
    if (this.lobby[gone]) this.lobby[gone].online = false;
    this.onHostLeft(); this.onLobby();
    const order = this.lobby.map((p, i) => i).filter(i => i !== gone && this.lobby[i].online !== false);
    const rank = this.watching ? -1 : order.indexOf(this.seat);
    const t0 = Date.now();
    const tryJoin = () => {
      if (!this.migrating || this.mode !== 'client') return;
      if (Date.now() - t0 > 120000) { this.migrating = false; this.onStatus('No se pudo seguir la partida online'); return; }
      try { this.connectToHost(this.peer); } catch { }
      if (rank >= 0 && Date.now() - t0 >= 1500 + rank * 6000) this.claimHost();
      setTimeout(tryJoin, 2500);
    };
    setTimeout(tryJoin, 1200);
  }
  claimHost() {
    if (this.claiming || this.mode !== 'client') return;
    this.claiming = true;
    const peer = new this.Peer(this.prefix + this.code, this.peerOptions());
    peer.on('open', () => { this.claiming = false; if (this.mode === 'client' && this.migrating) this.becomeHost(peer); else peer.destroy(); });
    peer.on('error', e => { if (e.type === 'unavailable-id') { this.claiming = false; try { peer.destroy(); } catch { } } });
    setTimeout(() => { if (this.claiming) { this.claiming = false; try { peer.destroy(); } catch { } } }, 8000);
  }
  becomeHost(peer) {
    const old = this.peer, ctx = this.onBecomingHost();
    this.mode = 'host'; this.migrating = false; this.host = null; this.conns = new Map(); this.watchers = new Set();
    this.lobby = this.lobby.map((p, i) => ({ ...p, id: i === this.seat ? 'host' : null, online: i === this.seat }));
    this.peer = peer; peer.wasOpen = true;
    peer.on('error', e => { if (['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected'].includes(e.type)) this.keepHostReachable(peer); });
    this.hostPeerEvents(peer);
    try { old?.destroy(); } catch { }
    this.onBecameHost(ctx); this.broadcastLobby();
  }
}
