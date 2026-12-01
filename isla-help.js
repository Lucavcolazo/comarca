// isla-help.js — "Cómo se juega", con imágenes sacadas de los mismos objetos 3D del juego
// (cada terreno, las piezas, el bandido, los dados, los puertos) y de las cartas de la mesa.
import * as W from './isla-world.js?v=2';
import * as R from './isla-rules.js?v=2';
import * as TB from './isla-table.js?v=1';
const { THREE } = W;

// ---------- "fotos" de objetos 3D con un renderer chiquito aparte ----------
let r2 = null, sc2 = null, cam2 = null;
function shot(obj, { w = 220, h = 170, dist = 2.6, height = 1.7, look = 0.15, fov = 34 } = {}) {
  if (!r2) {
    r2 = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r2.outputColorSpace = THREE.SRGBColorSpace; r2.toneMapping = THREE.ACESFilmicToneMapping;
    sc2 = new THREE.Scene();
    sc2.add(new THREE.HemisphereLight(0xfff2dc, 0x3a2a1a, 1.4));
    const d = new THREE.DirectionalLight(0xffe2b8, 2.2); d.position.set(2, 4, 3); sc2.add(d);
    sc2.environment = W.scene.environment; sc2.environmentIntensity = 0.3;
    cam2 = new THREE.PerspectiveCamera(fov, 1, 0.01, 50);
  }
  r2.setSize(w, h, false); cam2.aspect = w / h; cam2.fov = fov; cam2.updateProjectionMatrix();
  cam2.position.set(0, height, dist); cam2.lookAt(0, look, 0);
  sc2.add(obj); r2.render(sc2, cam2); sc2.remove(obj);
  return r2.domElement.toDataURL('image/png');
}
const texImg = t => t.image.toDataURL ? t.image.toDataURL() : '';
function devCard(k) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 368; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 256, 368); gr.addColorStop(0, '#5b3d8f'); gr.addColorStop(1, '#2e1d52');
  g.fillStyle = gr; g.beginPath(); g.roundRect(0, 0, 256, 368, 22); g.fill();
  g.fillStyle = '#f3e9d2'; g.beginPath(); g.roundRect(18, 18, 220, 332, 14); g.fill();
  g.font = '96px "Segoe UI Emoji","Apple Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText({ knight: '⚔️', vp: '🏛️', road: '🛤️', plenty: '🌽', monopoly: '💰' }[k], 128, 120);
  g.fillStyle = '#2a1d12'; g.font = '700 21px Cinzel, serif';
  const words = R.DEV_NAME[k].split(' '), lines = []; let cur = '';
  for (const wd of words) { if ((cur + ' ' + wd).trim().length > 13) { lines.push(cur.trim()); cur = wd; } else cur += ' ' + wd; }
  lines.push(cur.trim()); lines.forEach((l, i) => g.fillText(l, 128, 228 + i * 28));
  return c.toDataURL();
}

// ---------- dibujos explicativos (canvas) ----------
function diagram(w, h, paint) { const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2; const g = c.getContext('2d'); g.scale(2, 2); g.fillStyle = '#2a2018'; g.beginPath(); g.roundRect(0, 0, w, h, 12); g.fill(); paint(g, w, h); return c.toDataURL(); }
function hexPath(g, cx, cy, r) { g.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k - Math.PI / 2; const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; k ? g.lineTo(x, y) : g.moveTo(x, y); } g.closePath(); }
function house(g, x, y, col, s = 1) { g.fillStyle = col; g.strokeStyle = '#1a120b'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - 8 * s, y + 7 * s); g.lineTo(x - 8 * s, y - 2 * s); g.lineTo(x, y - 10 * s); g.lineTo(x + 8 * s, y - 2 * s); g.lineTo(x + 8 * s, y + 7 * s); g.closePath(); g.fill(); g.stroke(); }
function txt(g, t, x, y, col = '#f3e9d2', size = 13) { g.fillStyle = col; g.font = `700 ${size}px "Alegreya Sans", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y); }
// regla de distancia: con una esquina libre en el medio sí; pegados no
const distImg = () => diagram(360, 150, (g, w, h) => {
  for (const [cx, ok] of [[95, true], [265, false]]) {
    const r = 46; hexPath(g, cx, 70, r); g.fillStyle = '#6aa241'; g.fill(); g.strokeStyle = '#e9d8ab'; g.lineWidth = 3; g.stroke();
    const P = k => { const a = Math.PI / 3 * k - Math.PI / 2; return [cx + Math.cos(a) * r, 70 + Math.sin(a) * r]; };
    const [a, b] = ok ? [P(5), P(1)] : [P(0), P(1)];
    house(g, a[0], a[1], '#c8372d'); house(g, b[0], b[1], '#2f63c4');
    if (ok) { const m = P(0); g.strokeStyle = '#e9c46a'; g.setLineDash([3, 3]); g.beginPath(); g.arc(m[0], m[1], 7, 0, 7); g.stroke(); g.setLineDash([]); }
    txt(g, ok ? '✔ con una esquina libre' : '✖ pegados no', cx, 136, ok ? '#7fd08a' : '#ff8a7a');
  }
});
// la fundación en serpiente: ida en el orden de juego, vuelta al revés
const snakeImg = n => diagram(360, 120, (g, w) => {
  const names = ['1º', '2º', '3º', '4º'].slice(0, n), cols = ['#c8372d', '#2f63c4', '#1f8f52', '#e2a521'];
  const x = i => 50 + i * ((w - 100) / (n - 1));
  names.forEach((t, i) => { g.fillStyle = cols[i]; g.beginPath(); g.arc(x(i), 40, 14, 0, 7); g.fill(); txt(g, t, x(i), 40, '#fff', 12); g.fillStyle = cols[i]; g.beginPath(); g.arc(x(i), 88, 14, 0, 7); g.fill(); txt(g, t, x(i), 88, '#fff', 12); });
  g.strokeStyle = '#e9c46a'; g.lineWidth = 2;
  for (let i = 0; i < n - 1; i++) { g.beginPath(); g.moveTo(x(i) + 16, 40); g.lineTo(x(i + 1) - 18, 40); g.stroke(); g.beginPath(); g.moveTo(x(i + 1) - 16, 88); g.lineTo(x(i) + 18, 88); g.stroke(); }
  g.beginPath(); g.arc(x(n - 1) + 14, 64, 24, -Math.PI / 2, Math.PI / 2); g.stroke();
  txt(g, '1ª vuelta: pueblo + camino', w / 2, 14, '#e9c46a', 12); txt(g, '2ª vuelta al revés: cobra lo que toca', w / 2, 112, '#e9c46a', 12);
});
// turno en pareja: el que juega y el que está tres lugares después
const pairImg = () => diagram(300, 200, (g, w, h) => {
  const cx = w / 2, cy = 100, R = 66, cols = ['#c8372d', '#2f63c4', '#1f8f52', '#e2a521', '#2a2a30', '#8a45c2'];
  g.strokeStyle = '#6b4a2c'; g.lineWidth = 10; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
  for (let i = 0; i < 6; i++) { const a = Math.PI * 2 * i / 6 - Math.PI / 2, x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R; g.fillStyle = cols[i]; g.beginPath(); g.arc(x, y, i === 0 || i === 3 ? 17 : 12, 0, 7); g.fill(); if (i === 0 || i === 3) { g.strokeStyle = '#e9c46a'; g.lineWidth = 3; g.stroke(); } txt(g, String(i + 1), x, y, '#fff', 12); }
  txt(g, 'juega', cx, cy - R - 28, '#e9c46a', 12); txt(g, 'turno en pareja', cx, cy + R + 28, '#e9c46a', 12);
  g.strokeStyle = '#e9c46a'; g.setLineDash([4, 4]); g.lineWidth = 2; g.beginPath(); g.moveTo(cx, cy - R + 18); g.lineTo(cx, cy + R - 18); g.stroke(); g.setLineDash([]);
});
const mouseImg = () => diagram(300, 140, (g, w) => {
  const m = (x, label, btn) => { g.fillStyle = '#d9cdb2'; g.beginPath(); g.roundRect(x - 22, 22, 44, 66, 20); g.fill(); g.fillStyle = '#e9c46a'; if (btn === 'l') { g.beginPath(); g.roundRect(x - 22, 22, 22, 30, [20, 0, 0, 0]); g.fill(); } if (btn === 'r') { g.beginPath(); g.roundRect(x, 22, 22, 30, [0, 20, 0, 0]); g.fill(); } if (btn === 'w') { g.fillRect(x - 3, 30, 6, 14); } g.strokeStyle = '#2a2018'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, 22); g.lineTo(x, 52); g.stroke(); txt(g, label, x, 112, '#f3e9d2', 12); };
  m(55, 'arrastrar: mover', 'l'); m(150, 'derecho: girar', 'r'); m(245, 'rueda: zoom', 'w');
});

let cache = null;
function images() {
  if (cache) return cache;
  const I = {};
  for (const [t, n] of [['bosque', 8], ['cerro', 5], ['pradera', 4], ['campo', 9], ['montana', 10], ['desierto', 0]]) I[t] = shot(W.tileSample(t, n, 11), { dist: 2.5, height: 1.9 });
  const col = '#c8372d';
  I.road = shot((() => { const g = new THREE.Group(); const r = W.roadObj(col); r.rotation.y = Math.PI / 2; g.add(r); return g; })(), { dist: 1.1, height: 0.7, look: 0.03 });
  I.settlement = shot(W.settlementObj(col), { dist: 1.1, height: 0.75, look: 0.15 });
  I.city = shot(W.cityObj(col), { dist: 1.5, height: 1.0, look: 0.25 });
  I.robber = shot(W.robber.clone(), { dist: 1.4, height: 0.8, look: 0.3 });
  I.dice = shot((() => { const g = new THREE.Group(); [0, 1].forEach(i => { const d = W.dice[0].clone(); d.visible = true; d.scale.setScalar(0.6); d.position.set(i ? 0.45 : -0.35, 0.3, i ? 0.1 : 0); d.rotation.set(0.3, i * 0.9 + 0.4, 0.1); g.add(d); }); return g; })(), { dist: 2.4, height: 1.6, look: 0.2 });
  I.port3 = texImg(W.harborSign('3')); I.port2 = texImg(W.harborSign('trigo'));
  for (const r of R.RES) I['res_' + r] = texImg(TB.resFace(r));
  I.costs = texImg(TB.costFace); I.army = texImg(TB.armyFace); I.longest = texImg(TB.roadFace); I.devBack = texImg(TB.devBack);
  for (const k of Object.keys(R.DEV_NAME)) I['dev_' + k] = devCard(k);
  I.dist = distImg(); I.snake = snakeImg(4); I.pair = pairImg(); I.mouse = mouseImg();
  return (cache = I);
}

export function rulesHTML(st) {
  const I = images(), img = (k, cls = '') => `<img class="hi ${cls}" src="${I[k]}" alt="">`;
  const T = R.TERRAIN, cost = k => Object.entries(R.COST[k]).map(([r, c]) => W.RES_EMOJI[r].repeat(c)).join('');
  return `
  <nav class="htoc">${[['objetivo', 'Objetivo'], ['isla', 'La isla'], ['armado', 'Preparación'], ['orden', 'Quién empieza'], ['fundacion', 'Fundación'], ['turno', 'El turno'], ['construir', 'Construir'], ['comercio', 'Comercio'], ['siete', 'El 7 y el bandido'], ['cartas', 'Cartas de desarrollo'], ['premios', 'Premios'], ['pareja', '5 y 6 jugadores'], ['ganar', 'Ganar'], ['controles', 'Controles'], ['musica', 'Música']].map(([id, t]) => `<a href="#h-${id}">${t}</a>`).join('')}</nav>

  <section id="h-objetivo"><h3>🎯 Objetivo</h3>
  <p>Ser el primero en llegar a <b>${st?.target || 10} puntos</b> <b>en tu propio turno</b>. Los puntos salen de:</p>
  <div class="hrow">${img('settlement', 'sm')}<p>Cada <b>pueblo</b>: 1 punto.</p>${img('city', 'sm')}<p>Cada <b>ciudad</b>: 2 puntos.</p></div>
  <div class="hrow">${img('longest', 'card')}<p><b>Ruta comercial más larga</b>: 2 puntos.</p>${img('army', 'card')}<p><b>Ejército más grande</b>: 2 puntos.</p>${img('dev_vp', 'card')}<p>Cartas de <b>punto de victoria</b> escondidas: 1 punto cada una.</p></div></section>

  <section id="h-isla"><h3>🏝️ La isla y los recursos</h3>
  <p>La isla tiene 6 tipos de terreno. Cada uno (menos el desierto) da un recurso:</p>
  <div class="hgrid">${['bosque', 'cerro', 'pradera', 'campo', 'montana', 'desierto'].map(t => `<figure>${img(t)}<figcaption><b>${T[t].name}</b>${T[t].res ? ` → ${W.RES_EMOJI[T[t].res]} ${R.RES_NAME[T[t].res]}` : ' → no da nada (ahí empieza el bandido)'}</figcaption></figure>`).join('')}</div>
  <p><b>Los números:</b> cada terreno tiene un número del 2 al 12. Cuando sale ese número en los dados, el terreno produce. Los puntitos abajo del número muestran qué tan seguido sale: el <b style="color:#e05a4f">6</b> y el <b style="color:#e05a4f">8</b> (en rojo) son los que más salen y nunca están pegados.</p>
  <p><b>La reserva es limitada:</b> hay ${st?.layout === 'grande' ? 24 : 19} cartas de cada recurso, en 5 pilas sobre la mesa. Si un recurso no alcanza para todos los que lo cobran, ese turno nadie lo cobra (si es uno solo, se lleva lo que queda).</p>
  <div class="hrow">${R.RES.map(r => img('res_' + r, 'card')).join('')}</div></section>

  <section id="h-armado"><h3>🧩 Preparación de la mesa</h3>
  <ol><li><b>Modo principiante:</b> una isla fija y pareja, pensada para la primera partida; al fundar, el juego marca con ⭐ las mejores esquinas (vos elegís). <b>Modo normal:</b> todo al azar.</li>
  <li>Se arma la isla: primero los terrenos, después un número en cada uno, y al final los puertos de la costa con su barquito.</li>
  <li>Se sortean los colores y cada uno recibe su <b>carta de costos</b> (es igual para todos).</li>
  <li>Van a la mesa las 5 pilas de recursos, el mazo de cartas de desarrollo boca abajo y las dos cartas de premio.</li></ol>
  <div class="hrow">${img('costs', 'card')}${img('devBack', 'card')}${img('army', 'card')}${img('longest', 'card')}</div></section>

  <section id="h-orden"><h3>🎲 Quién empieza</h3>
  <div class="hrow">${img('dice')}<p>Cada uno tira los dos dados. El que saca más empieza y el orden sigue <b>de mayor a menor</b>. Si hay empate, los empatados vuelven a tirar entre ellos.</p></div></section>

  <section id="h-fundacion"><h3>🏠 Fundación</h3>
  <p>En el orden de juego, cada uno pone <b>un pueblo y un camino pegado</b>. Después se da la vuelta: en <b>orden inverso</b> cada uno pone su segundo pueblo y camino (el último pone dos seguidos). El <b>segundo pueblo</b> ya cobra una carta de cada terreno que toca.</p>
  <div class="hrow">${img('snake', 'wide')}${img('road', 'sm')}${img('settlement', 'sm')}</div>
  <p><b>Regla de distancia:</b> un pueblo nunca puede quedar pegado a otro: siempre tiene que haber una esquina libre entre los dos.</p>
  <div class="hrow">${img('dist', 'wide')}</div></section>

  <section id="h-turno"><h3>🔁 El turno</h3>
  <ol><li><b>Tirar los dados</b> (con el vaso). Todos los terrenos con ese número producen para <b>todos</b> los que tengan un pueblo (1 carta) o una ciudad (2 cartas) en sus esquinas. Las cartas vuelan de la pila a cada jugador.</li>
  <li><b>Comerciar:</b> con la reserva (comercio marítimo) o con otro jugador (trueque).</li>
  <li><b>Construir</b> lo que puedas pagar y <b>terminar el turno</b>.</li></ol>
  <div class="hrow">${img('dice')}${R.RES.map(r => img('res_' + r, 'card')).join('')}${img('costs', 'card')}</div>
  <p>Un caballero se puede jugar en cualquier momento del turno, incluso antes de tirar.</p></section>

  <section id="h-construir"><h3>🔨 Construir</h3>
  <div class="hcost">
    <figure>${img('road', 'sm')}<figcaption><b>Camino</b> ${cost('road')}<br>Sale de tus pueblos o caminos. Un pueblo ajeno corta el paso. <b>15 por jugador.</b></figcaption></figure>
    <figure>${img('settlement', 'sm')}<figcaption><b>Pueblo</b> ${cost('settlement')}<br>En una esquina libre unida a tu camino. 1 punto, cobra 1 carta. <b>5 por jugador.</b></figcaption></figure>
    <figure>${img('city', 'sm')}<figcaption><b>Ciudad</b> ${cost('city')}<br>Solo se hace <b>mejorando uno de tus pueblos</b> (el pueblo vuelve a tu reserva). 2 puntos y cobra <b>el doble</b>. <b>4 por jugador.</b></figcaption></figure>
    <figure>${img('devBack', 'card')}<figcaption><b>Carta de desarrollo</b> ${cost('dev')}<br>Se saca del mazo boca abajo. Nadie más ve cuál te tocó.</figcaption></figure>
  </div>
  <p>Solo se puede construir con las piezas que tenés: si se te acaban los pueblos, primero tenés que convertir alguno en ciudad.</p></section>

  <section id="h-comercio"><h3>⚖️ Comercio</h3>
  <div class="hrow">${img('port3', 'port')}<p><b>Comercio marítimo</b>: siempre podés cambiar <b>4 cartas iguales por 1</b> de la reserva. Si tenés un pueblo o ciudad en las dos esquinas de un puerto <b>3:1</b>, cambiás 3 iguales por 1.</p>${img('port2', 'port')}<p>En un puerto de un recurso (acá 🌾 <b>2:1</b>), ese recurso va <b>2 por 1</b>.</p></div>
  <p><b>Trueque</b>: en tu turno podés proponerle un trato a cualquier otro jugador. <b>Solo ustedes dos lo ven</b>. Los demás solo se enteran de que empezó un trato entre ustedes y de si llegaron o no a un acuerdo, pero no de qué se ofrece ni qué se cambia. El otro puede <b>aceptar</b>, <b>rechazar</b> o hacer una <b>contraoferta</b>, y así hasta que se pongan de acuerdo. Aceptar y rechazar piden confirmación. Los demás jugadores no pueden comerciar entre ellos: siempre es con el del turno.</p></section>

  <section id="h-siete"><h3>7️⃣ El 7 y el bandido</h3>
  <div class="hrow">${img('robber')}<p>Cuando sale <b>7</b>, nadie cobra. Todos los que tengan <b>más de 7 cartas</b> (8 o más) devuelven <b>la mitad, redondeando para abajo</b>, a la reserva. Después el que tiró mueve al <b>bandido</b> a otro terreno: ese terreno <b>no produce mientras el bandido esté ahí</b>. Además le roba una carta al azar a un jugador con un pueblo o ciudad en ese terreno; si hay varios, <b>elige a quién</b>.</p></div></section>

  <section id="h-cartas"><h3>📜 Cartas de desarrollo</h3>
  <p>Se compran en tu turno y quedan escondidas. Se puede jugar <b>una por turno</b> y <b>nunca la que compraste en ese mismo turno</b>.</p>
  <div class="hdevs">${Object.keys(R.DEV_NAME).map(k => `<figure>${img('dev_' + k, 'card')}<figcaption><b>${R.DEV_NAME[k]}</b><br>${R.DEV_TEXT[k]}</figcaption></figure>`).join('')}</div>
  <p>Las cartas de <b>progreso</b> son el Constructor de caminos, la Buena cosecha y el Monopolio.</p></section>

  <section id="h-premios"><h3>🏆 Premios</h3>
  <div class="hrow">${img('longest', 'card')}<p><b>Ruta comercial más larga</b>: el primero que tenga <b>5 caminos seguidos</b> o más (sin contar ramas) se lleva la carta: 2 puntos. Si otro hace una más larga, se la saca. Un pueblo ajeno en el medio corta la ruta.</p></div>
  <div class="hrow">${img('army', 'card')}<p><b>Ejército más grande</b>: el primero con <b>3 caballeros jugados</b> se lleva la carta: 2 puntos. Si otro juega más caballeros, se la saca.</p></div></section>

  <section id="h-pareja"><h3>👥 Ampliación para 5 y 6 jugadores</h3>
  <p>Con 5 o 6 jugadores (o si elegís la ampliación) la isla tiene <b>30 terrenos y 11 puertos</b>, hay <b>24 cartas de cada recurso</b> y <b>34 cartas de desarrollo</b> (20 caballeros, 5 puntos, y 3 de cada carta de progreso).</p>
  <div class="hrow">${img('pair', 'wide')}</div>
  <p>Se juega con el <b>turno en pareja</b>, la regla oficial actual (reemplazó a la vieja "fase especial de construcción"). Después del turno de un jugador juega el que está <b>tres lugares más adelante</b> en el orden. En ese turno puede:</p>
  <ul><li>cambiar con la reserva (comercio marítimo);</li><li>construir;</li><li>jugar una carta de desarrollo.</li></ul>
  <p>Lo que <b>no</b> puede hacer es tirar los dados ni comerciar con jugadores: el trueque entre personas es solo en el turno normal (así lo dice la regla oficial, para que el turno en pareja sea rápido). Después la pareja avanza un lugar.</p></section>

  <section id="h-ganar"><h3>👑 Ganar</h3>
  <div class="hrow">${img('city', 'sm')}${img('dev_vp', 'card')}${img('army', 'card')}${img('longest', 'card')}</div>
  <p>Gana el primero que llega a ${st?.target || 10} puntos <b>en su turno</b> (también en el turno en pareja). Las cartas de punto escondidas cuentan: se dan vuelta al ganar. Si los puntos se completan fuera de tu turno, ganás al empezar tu turno.</p></section>

  <section id="h-musica"><h3>🎵 Música</h3>
  <p>Temas medievales con licencias libres:</p>
  <ul class="credits">
    <li>Alexander Nakarada: <i>One Bard Band</i>, <i>Tavern Brawl</i> (con Kevin MacLeod), <i>Forest Walk</i>, <i>Adventure</i>, <i>Now We Ride</i> · CC BY 4.0</li>
    <li>RandomMind: <i>The Old Tower Inn</i>, <i>King's Feast</i>, <i>Market Day</i>, <i>Exploration</i>, <i>Rejoicing</i> · CC0</li>
    <li>Darren Curtis: <i>Fireside Tales</i>, <i>Ale And Anecdotes</i>, <i>A Robust Crew</i> · CC BY 3.0</li>
    <li>Keys of Moon: <i>Minstrel's Song</i> · CC BY 4.0</li>
    <li>PeriTune: <i>Bustling Village</i> · CC BY 4.0</li>
  </ul>
  <p>El panel 🔊 (arriba en la partida, o arriba a la izquierda en la pantalla de inicio) prende y apaga la música y los efectos, cambia el volumen y pasa al siguiente tema.</p></section>

  <section id="h-controles"><h3>🖱️ Controles</h3>
  <div class="hrow">${img('mouse', 'wide')}</div>
  <p>Arrastrar o WASD: mover la vista · clic derecho: girar · rueda: zoom · <b>clic sostenido sobre la mesa</b>: agarrar el vaso y tirar · <b>Espacio</b>: tirar sin agitar o terminar el turno · <b>Esc</b>: cancelar · <b>C</b>: ver la isla · <b>V</b>: ver a los jugadores.</p></section>`;
}
