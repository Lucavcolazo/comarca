// rules.js — lógica pura del juego (sin DOM). Pensada para poder correr también en un servidor
// cuando agreguemos multijugador online: todo el estado es JSON y avanza solo con applyAction().

export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // N, E, S, O
export const key = (x, y) => x + ',' + y;

// Cada lado tiene 3 segmentos, numerados en sentido horario: N=0..2 (de oeste a este), E=3..5, S=6..8, O=9..11
const N = [0, 1, 2], E = [3, 4, 5], S = [6, 7, 8], W = [9, 10, 11];
const fl = (...a) => a.flat();

function def(id, count, feats, opt = {}) {
  const segFeat = new Array(12).fill(-1);
  feats.forEach((ft, i) => {
    ft.s = ft.s || [];
    for (const g of ft.s) {
      if (segFeat[g] !== -1) throw new Error(`Ficha ${id}: segmento ${g} duplicado`);
      segFeat[g] = i;
    }
    ft.sides = [...new Set(ft.s.map(g => Math.floor(g / 3)))];
  });
  const miss = segFeat.indexOf(-1);
  if (miss !== -1) throw new Error(`Ficha ${id}: falta el segmento ${miss}`);
  // Un campo toca una ciudad si algún segmento suyo es vecino (en el anillo) de un segmento de ciudad
  feats.forEach(ft => {
    if (ft.t !== 'field') return;
    const adj = new Set();
    for (const g of ft.s) for (const d of [11, 1]) {
      const j = segFeat[(g + d) % 12];
      if (feats[j].t === 'city') adj.add(j);
    }
    ft.adj = [...adj];
  });
  return { id, count, feats, segFeat, river: feats.some(f => f.t === 'river'), ...opt };
}

// ---------- Fichas de tierra (72) ----------
export const BASE = [
  def('A', 2, [{ t: 'monastery' }, { t: 'road', s: [7] }, { t: 'field', s: fl(N, E, [6, 8], W) }]),
  def('B', 4, [{ t: 'monastery' }, { t: 'field', s: fl(N, E, S, W) }]),
  def('C', 1, [{ t: 'city', s: fl(N, E, S, W), shield: 1 }]),
  def('D', 4, [{ t: 'city', s: N }, { t: 'road', s: [4, 10] }, { t: 'field', s: [3, 11] }, { t: 'field', s: [5, 6, 7, 8, 9] }]),
  def('E', 5, [{ t: 'city', s: N }, { t: 'field', s: fl(E, S, W) }]),
  def('F', 2, [{ t: 'city', s: fl(E, W), shield: 1 }, { t: 'field', s: N }, { t: 'field', s: S }]),
  def('G', 1, [{ t: 'city', s: fl(N, S) }, { t: 'field', s: E }, { t: 'field', s: W }]),
  def('H', 3, [{ t: 'city', s: E }, { t: 'city', s: W }, { t: 'field', s: fl(N, S) }]),
  def('I', 2, [{ t: 'city', s: N }, { t: 'city', s: E }, { t: 'field', s: fl(S, W) }]),
  def('J', 3, [{ t: 'city', s: N }, { t: 'road', s: [4, 7] }, { t: 'field', s: [5, 6] }, { t: 'field', s: [3, 8, 9, 10, 11] }]),
  def('K', 3, [{ t: 'city', s: N }, { t: 'road', s: [10, 7] }, { t: 'field', s: [8, 9] }, { t: 'field', s: [3, 4, 5, 6, 11] }]),
  def('L', 3, [{ t: 'city', s: N }, { t: 'road', s: [4] }, { t: 'road', s: [7] }, { t: 'road', s: [10] }, { t: 'field', s: [3, 11] }, { t: 'field', s: [5, 6] }, { t: 'field', s: [8, 9] }]),
  def('M', 2, [{ t: 'city', s: fl(N, W), shield: 1 }, { t: 'field', s: fl(E, S) }]),
  def('N', 3, [{ t: 'city', s: fl(N, W) }, { t: 'field', s: fl(E, S) }]),
  def('O', 2, [{ t: 'city', s: fl(N, W), shield: 1 }, { t: 'road', s: [4, 7] }, { t: 'field', s: [5, 6] }, { t: 'field', s: [3, 8] }]),
  def('P', 3, [{ t: 'city', s: fl(N, W) }, { t: 'road', s: [4, 7] }, { t: 'field', s: [5, 6] }, { t: 'field', s: [3, 8] }]),
  def('Q', 1, [{ t: 'city', s: fl(N, E, W), shield: 1 }, { t: 'field', s: S }]),
  def('R', 3, [{ t: 'city', s: fl(N, E, W) }, { t: 'field', s: S }]),
  def('S', 2, [{ t: 'city', s: fl(N, E, W), shield: 1 }, { t: 'road', s: [7] }, { t: 'field', s: [6] }, { t: 'field', s: [8] }]),
  def('T', 1, [{ t: 'city', s: fl(N, E, W) }, { t: 'road', s: [7] }, { t: 'field', s: [6] }, { t: 'field', s: [8] }]),
  def('U', 8, [{ t: 'road', s: [1, 7] }, { t: 'field', s: [2, 3, 4, 5, 6] }, { t: 'field', s: [8, 9, 10, 11, 0] }]),
  def('V', 9, [{ t: 'road', s: [10, 7] }, { t: 'field', s: [8, 9] }, { t: 'field', s: [11, 0, 1, 2, 3, 4, 5, 6] }]),
  def('W', 4, [{ t: 'road', s: [4] }, { t: 'road', s: [7] }, { t: 'road', s: [10] }, { t: 'field', s: [11, 0, 1, 2, 3] }, { t: 'field', s: [5, 6] }, { t: 'field', s: [8, 9] }]),
  def('X', 1, [{ t: 'road', s: [1] }, { t: 'road', s: [4] }, { t: 'road', s: [7] }, { t: 'road', s: [10] }, { t: 'field', s: [2, 3] }, { t: 'field', s: [5, 6] }, { t: 'field', s: [8, 9] }, { t: 'field', s: [11, 0] }]),
];

// ---------- Fichas de río (12): naciente, 10 intermedias, lago ----------
const ALL_BUT_S = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11];
export const RIVER = [
  def('R0', 1, [{ t: 'river', s: [7] }, { t: 'field', s: ALL_BUT_S }], { spring: true }),
  def('RL', 1, [{ t: 'river', s: [7] }, { t: 'field', s: ALL_BUT_S }], { lake: true }),
  def('R1', 2, [{ t: 'river', s: [1, 7] }, { t: 'field', s: [2, 3, 4, 5, 6] }, { t: 'field', s: [8, 9, 10, 11, 0] }]),
  def('R2', 2, [{ t: 'river', s: [7, 10] }, { t: 'field', s: [8, 9] }, { t: 'field', s: [11, 0, 1, 2, 3, 4, 5, 6] }]),
  def('R3', 1, [{ t: 'river', s: [1, 7] }, { t: 'road', s: [4, 10] }, { t: 'field', s: [2, 3] }, { t: 'field', s: [5, 6] }, { t: 'field', s: [8, 9] }, { t: 'field', s: [11, 0] }], { bridge: true }),
  def('R4', 1, [{ t: 'river', s: [1, 7] }, { t: 'city', s: E }, { t: 'city', s: W }, { t: 'field', s: [2, 6] }, { t: 'field', s: [8, 0] }]),
  def('R5', 1, [{ t: 'city', s: fl(N, E) }, { t: 'river', s: [7, 10] }, { t: 'field', s: [8, 9] }, { t: 'field', s: [6, 11] }]),
  def('R6', 1, [{ t: 'river', s: [1, 7] }, { t: 'monastery', pos: [0.76, 0.5] }, { t: 'field', s: [2, 3, 4, 5, 6] }, { t: 'road', s: [10], end: [0.38, 0.5] }, { t: 'field', s: [8, 9] }, { t: 'field', s: [11, 0] }]),
  def('R7', 1, [{ t: 'river', s: [1, 4] }, { t: 'road', s: [7, 10] }, { t: 'field', s: [2, 3] }, { t: 'field', s: [5, 6, 11, 0] }, { t: 'field', s: [8, 9] }]),
  def('R8', 1, [{ t: 'river', s: [4, 10] }, { t: 'city', s: S }, { t: 'field', s: [11, 0, 1, 2, 3] }, { t: 'field', s: [5, 9] }]),
];

// ---------- Expansión «Mercaderes»: ciudades con mercancías (miel, lana, sal) ----------
export const EXP_GOODS = [
  def('GM1', 2, [{ t: 'city', s: N, good: 'miel' }, { t: 'road', s: [4, 10] }, { t: 'field', s: [3, 11] }, { t: 'field', s: [5, 6, 7, 8, 9] }]),
  def('GM2', 2, [{ t: 'city', s: fl(N, W), good: 'lana' }, { t: 'road', s: [4, 7] }, { t: 'field', s: [5, 6] }, { t: 'field', s: [3, 8] }]),
  def('GM3', 2, [{ t: 'city', s: fl(E, W), good: 'sal' }, { t: 'field', s: N }, { t: 'field', s: S }]),
  def('GM4', 1, [{ t: 'city', s: fl(N, E, W), good: 'miel' }, { t: 'road', s: [7] }, { t: 'field', s: [6] }, { t: 'field', s: [8] }]),
  def('GM5', 1, [{ t: 'city', s: N, good: 'lana' }, { t: 'city', s: S, good: 'sal' }, { t: 'field', s: fl(E, W) }]),
  def('GM6', 1, [{ t: 'city', s: N, good: 'sal' }, { t: 'monastery', pos: [0.5, 0.62] }, { t: 'road', s: [7] }, { t: 'field', s: [3, 4, 5, 6, 8, 9, 10, 11] }]),
  def('GM7', 1, [{ t: 'city', s: fl(N, E), good: 'sal' }, { t: 'road', s: [10, 7] }, { t: 'field', s: [8, 9] }, { t: 'field', s: [6, 11] }]),
  def('GM8', 1, [{ t: 'city', s: fl(N, E, S, W), good: 'miel' }]),
  def('GM9', 1, [{ t: 'city', s: N, good: 'lana' }, { t: 'road', s: [4] }, { t: 'road', s: [7] }, { t: 'road', s: [10] }, { t: 'field', s: [3, 11] }, { t: 'field', s: [5, 6] }, { t: 'field', s: [8, 9] }]),
];
// ---------- Expansión «Caminos reales»: posadas, mercados y seguidor grande ----------
export const EXP_ROYAL = [
  def('CR1', 2, [{ t: 'road', s: [1, 7], inn: 1 }, { t: 'field', s: [2, 3, 4, 5, 6] }, { t: 'field', s: [8, 9, 10, 11, 0] }]),
  def('CR2', 2, [{ t: 'road', s: [10, 7], inn: 1 }, { t: 'field', s: [8, 9] }, { t: 'field', s: [11, 0, 1, 2, 3, 4, 5, 6] }]),
  def('CR3', 1, [{ t: 'road', s: [4], inn: 1 }, { t: 'road', s: [7] }, { t: 'road', s: [10] }, { t: 'field', s: [11, 0, 1, 2, 3] }, { t: 'field', s: [5, 6] }, { t: 'field', s: [8, 9] }]),
  def('CR4', 1, [{ t: 'city', s: N }, { t: 'road', s: [4, 10], inn: 1 }, { t: 'field', s: [3, 11] }, { t: 'field', s: [5, 6, 7, 8, 9] }]),
  def('CR5', 1, [{ t: 'city', s: fl(N, E, W), market: 1 }, { t: 'field', s: S }]),
  def('CR6', 1, [{ t: 'city', s: fl(N, E, S, W), market: 1 }]),
  def('CR7', 1, [{ t: 'city', s: fl(N, W), market: 1, shield: 1 }, { t: 'field', s: fl(E, S) }]),
  def('CR8', 1, [{ t: 'city', s: N }, { t: 'city', s: S }, { t: 'road', s: [4, 10] }, { t: 'field', s: [3, 11] }, { t: 'field', s: [5, 9] }]),
];
export const EXPANSIONS = { goods: EXP_GOODS, royal: EXP_ROYAL };
export const GOODS = ['miel', 'lana', 'sal'];

export const DEFS = {};
for (const d of [...BASE, ...RIVER, ...EXP_GOODS, ...EXP_ROYAL]) DEFS[d.id] = d;

// ---------- utilidades ----------
function rand(st) {
  let t = (st.rng = (st.rng + 0x6D2B79F5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffle(st, a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand(st) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function featAt(id, rot, g) { return DEFS[id].segFeat[(g - 3 * rot + 12) % 12]; }
export function segType(id, rot, g) { return DEFS[id].feats[featAt(id, rot, g)].t; }

export function find(st, i) {
  const f = st.feats;
  while (f[i].p !== i) { f[i].p = f[f[i].p].p; i = f[i].p; }
  return i;
}
function union(st, a, b) {
  a = find(st, a); b = find(st, b);
  if (a === b) return a;
  const A = st.feats[a], B = st.feats[b];
  B.p = a;
  for (const t of B.tiles) if (!A.tiles.includes(t)) A.tiles.push(t);
  A.open += B.open; A.shields += B.shields; A.adj.push(...B.adj);
  A.done = A.done || B.done;
  A.inn = A.inn || B.inn; A.market = A.market || B.market;
  for (const g in B.goods) A.goods[g] = (A.goods[g] || 0) + B.goods[g];
  B.goods = {};
  B.tiles = []; B.adj = [];
  return a;
}
export function countAround(st, x, y) {
  let n = 0;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (st.board[key(x + dx, y + dy)]) n++;
  return n;
}
function riverOut(id, rot, inDir) {
  for (let s = 0; s < 4; s++) if (s !== inDir && segType(id, rot, s * 3 + 1) === 'river') return s;
  return -1;
}

// ---------- colocación ----------
export function canPlace(st, id, x, y, rot) {
  if (st.board[key(x, y)]) return false;
  let nbs = 0;
  for (let s = 0; s < 4; s++) {
    const nb = st.board[key(x + DIRS[s][0], y + DIRS[s][1])];
    if (!nb) continue;
    nbs++;
    for (let k = 0; k < 3; k++)
      if (segType(id, rot, s * 3 + k) !== segType(nb.id, nb.rot, ((s + 2) % 4) * 3 + 2 - k)) return false;
  }
  if (!nbs) return false;
  const d = DEFS[id];
  if (d.river && st.river) {
    const r = st.river;
    if (x !== r.x || y !== r.y) return false;
    if (segType(id, rot, r.dir * 3 + 1) !== 'river') return false;
    const out = riverOut(id, rot, r.dir);
    if (out !== -1) {
      if (st.board[key(x + DIRS[out][0], y + DIRS[out][1])]) return false;
      // El río no puede girar dos veces seguidas hacia el mismo lado (evita que se cierre sobre sí mismo)
      const turn = (out - ((r.dir + 2) % 4) + 4) % 4;
      if (turn !== 0 && turn === r.lastTurn) return false;
    }
  }
  return true;
}

export function legalSpots(st, id) {
  const d = DEFS[id];
  const cells = new Set();
  if (d.river && st.river) cells.add(key(st.river.x, st.river.y));
  else for (const k in st.board) {
    const t = st.board[k];
    for (const [dx, dy] of DIRS) { const kk = key(t.x + dx, t.y + dy); if (!st.board[kk]) cells.add(kk); }
  }
  const out = [];
  for (const c of cells) {
    const [x, y] = c.split(',').map(Number);
    const rots = [0, 1, 2, 3].filter(r => canPlace(st, id, x, y, r));
    if (rots.length) out.push({ x, y, rots });
  }
  return out;
}

function placeRaw(st, id, x, y, rot) {
  const d = DEFS[id], k = key(x, y), base = st.feats.length;
  d.feats.forEach((ft, i) => st.feats.push({
    p: base + i, t: ft.t, tiles: [k],
    open: (ft.t === 'city' || ft.t === 'road' || ft.t === 'river') ? ft.sides.length : 0,
    shields: ft.shield ? 1 : 0, adj: (ft.adj || []).map(j => base + j), done: false,
    inn: !!ft.inn, market: !!ft.market, goods: ft.good ? { [ft.good]: 1 } : {},
  }));
  st.board[k] = { id, rot, base, x, y };
  for (let s = 0; s < 4; s++) {
    const nb = st.board[key(x + DIRS[s][0], y + DIRS[s][1])];
    if (!nb) continue;
    for (let kk = 0; kk < 3; kk++) {
      const a = base + featAt(id, rot, s * 3 + kk);
      const b = nb.base + featAt(nb.id, nb.rot, ((s + 2) % 4) * 3 + 2 - kk);
      const r = union(st, a, b);
      const t = st.feats[r].t;
      if (kk === 1 && (t === 'city' || t === 'road' || t === 'river')) st.feats[r].open -= 2;
    }
  }
  if (d.river && st.river) {
    const r = st.river;
    const out = riverOut(id, rot, r.dir);
    if (out === -1) st.river = null;
    else {
      const turn = (out - ((r.dir + 2) % 4) + 4) % 4;
      st.river = { x: x + DIRS[out][0], y: y + DIRS[out][1], dir: (out + 2) % 4, lastTurn: turn || r.lastTurn };
    }
  }
}

function drawNext(st) {
  for (;;) {
    let id;
    if (st.riverDeck.length) id = st.riverDeck.shift();
    else if (st.deck.length) id = st.deck.shift();
    else { st.current = null; endGame(st); return; }
    if (legalSpots(st, id).length) { st.current = id; return; }
    st.log.push('Una ficha no encajaba en ningún lado y se descartó.');
  }
}

export function remaining(st) { return st.deck.length + st.riverDeck.length + (st.current ? 1 : 0); }

// ---------- seguidores y puntuación ----------
export function meepleOptions(st) {
  if (st.phase !== 'meeple' || !st.last) return [];
  const P = st.players[st.cur];
  if (P.meeples <= 0 && !(P.big > 0)) return [];
  const t = st.board[key(st.last.x, st.last.y)];
  const d = DEFS[t.id];
  const out = [];
  d.feats.forEach((ft, i) => {
    if (ft.t === 'river') return;
    if (ft.t === 'field' && !st.opts.farmers) return;
    const r = find(st, t.base + i);
    if (st.meeples.some(m => find(st, m.fid) === r)) return;
    out.push(i);
  });
  return out;
}

const LABEL = { city: 'Ciudad', road: 'Camino', monastery: 'Monasterio', field: 'Campo' };

function award(st, root, pts, label, final) {
  const ms = st.meeples.filter(m => find(st, m.fid) === root);
  if (!ms.length) return;
  if (pts > 0) {
    const cnt = {};
    ms.forEach(m => (cnt[m.pl] = (cnt[m.pl] || 0) + (m.big ? 2 : 1)));
    const mx = Math.max(...Object.values(cnt));
    const winners = Object.keys(cnt).filter(p => cnt[p] === mx).map(Number);
    winners.forEach(p => (st.players[p].score += pts));
    st.events.push({ at: { x: ms[0].x, y: ms[0].y, li: ms[0].li }, pts, players: winners, label });
    st.log.push(`${winners.map(p => st.players[p].name).join(' y ')} +${pts} · ${label}`);
  }
  if (!final) {
    st.meeples = st.meeples.filter(m => !ms.includes(m));
    ms.forEach(m => (m.big ? st.players[m.pl].big++ : st.players[m.pl].meeples++));
  }
}

function scoreTurn(st) {
  const { x, y } = st.last;
  const t = st.board[key(x, y)];
  const d = DEFS[t.id];
  const roots = new Set();
  d.feats.forEach((ft, i) => { if (ft.t === 'city' || ft.t === 'road') roots.add(find(st, t.base + i)); });
  for (const r of roots) {
    const g = st.feats[r];
    if (g.open === 0 && !g.done) {
      g.done = true;
      const pts = g.t === 'city' ? (g.market ? 3 : 2) * g.tiles.length + 2 * g.shields : (g.inn ? 2 : 1) * g.tiles.length;
      award(st, r, pts, LABEL[g.t] + (g.t === 'city' ? ' completa' : ' completo') + (g.market ? ' con mercado' : g.inn ? ' con posada' : ''), false);
      if (g.t === 'city') {
        const got = GOODS.filter(k => g.goods[k]).map(k => `${g.goods[k]} ${k}`);
        if (got.length) {
          const P = st.players[st.cur];
          for (const k of GOODS) if (g.goods[k]) P.goods[k] = (P.goods[k] || 0) + g.goods[k];
          st.log.push(`${P.name} cerró la ciudad y se lleva ${got.join(', ')}`);
          st.events.push({ at: { x, y, li: -1 }, pts: 0, players: [st.cur], label: got.join(' · '), goods: true });
        }
      }
    }
  }
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const tt = st.board[key(x + dx, y + dy)];
    if (!tt) continue;
    DEFS[tt.id].feats.forEach((ft, i) => {
      if (ft.t !== 'monastery') return;
      const fi = tt.base + i, g = st.feats[fi];
      if (!g.done && countAround(st, tt.x, tt.y) === 9) { g.done = true; award(st, fi, 9, 'Monasterio completo', false); }
    });
  }
}

function endGame(st) {
  st.phase = 'over';
  st.log.push('— Fin de la partida: puntuación final —');
  const seen = new Set();
  for (const m of [...st.meeples]) {
    const r = find(st, m.fid);
    if (seen.has(r)) continue;
    seen.add(r);
    const g = st.feats[r];
    if (g.done) continue;
    let pts = 0, label = '';
    if (g.t === 'road') { pts = g.inn ? 0 : g.tiles.length; label = g.inn ? 'Posada sin camino terminado' : 'Camino sin terminar'; }
    else if (g.t === 'city') { pts = g.market ? 0 : g.tiles.length + g.shields; label = g.market ? 'Mercado sin terminar' : 'Ciudad sin terminar'; }
    else if (g.t === 'monastery') { const tt = st.board[g.tiles[0]]; pts = countAround(st, tt.x, tt.y); label = 'Monasterio sin terminar'; }
    else if (g.t === 'field') {
      const cities = new Set(g.adj.map(c => find(st, c)).filter(c => st.feats[c].open === 0));
      pts = 3 * cities.size; label = `Campo (${cities.size} ciudad${cities.size === 1 ? '' : 'es'})`;
    }
    award(st, r, pts, label, true);
  }
  if (st.opts.exp && st.opts.exp.includes('goods')) for (const k of GOODS) {
    const mx = Math.max(...st.players.map(p => p.goods[k] || 0));
    if (mx <= 0) continue;
    st.players.forEach((p, i) => {
      if ((p.goods[k] || 0) === mx) {
        p.score += 10;
        st.log.push(`${p.name} +10 · más ${k}`);
        st.events.push({ at: null, pts: 10, players: [i], label: `Más ${k}` });
      }
    });
  }
}

// ---------- API ----------
export function newGame({ players, river = true, farmers = true, exp = [], size = 'full', seed = (Date.now() & 0x7fffffff) }) {
  const st = {
    v: 1, rng: seed | 0,
    players: players.map(p => ({ name: p.name, color: p.color, score: 0, meeples: 7, big: exp.includes('royal') ? 1 : 0, goods: {} })),
    cur: 0, board: {}, feats: [], meeples: [], nextId: 1,
    deck: [], riverDeck: [], current: null, phase: 'place', last: null, river: null,
    opts: { river, farmers, exp, size }, log: [], events: [], turn: 1, undo: null,
  };
  const base = [];
  for (const d of [...BASE, ...exp.flatMap(e => EXPANSIONS[e] || [])]) for (let i = 0; i < d.count; i++) base.push(d.id);
  if (river) {
    const mids = [];
    for (const d of RIVER) if (d.id !== 'R0' && d.id !== 'RL') for (let i = 0; i < d.count; i++) mids.push(d.id);
    st.riverDeck = [...shuffle(st, mids), 'RL'];
    placeRaw(st, 'R0', 0, 0, 0);
    st.river = { x: 0, y: 1, dir: 0, lastTurn: 0 };
  } else {
    base.splice(base.indexOf('D'), 1);
    placeRaw(st, 'D', 0, 0, 0);
  }
  st.deck = shuffle(st, base);
  const LIM = { medium: 50, short: 30 };
  if (LIM[size]) st.deck = st.deck.slice(0, LIM[size]);
  drawNext(st);
  st.log.push(river ? 'Empieza la partida. Primero se arma el río.' : 'Empieza la partida.');
  return st;
}

// Acciones: {type:'place',x,y,rot} | {type:'meeple',feat:índice|null} | {type:'undo'}
export function applyAction(st, a) {
  st.events = [];
  if (a.type === 'place') {
    if (st.phase !== 'place' || !st.current || !canPlace(st, st.current, a.x, a.y, a.rot)) return st;
    const snap = JSON.stringify({ ...st, undo: null, events: [] });
    placeRaw(st, st.current, a.x, a.y, a.rot);
    st.last = { x: a.x, y: a.y };
    st.current = null;
    st.phase = 'meeple';
    st.undo = snap;
    return st;
  }
  if (a.type === 'undo') {
    if (st.phase !== 'meeple' || !st.undo) return st;
    const s = JSON.parse(st.undo);
    s.events = [];
    return s;
  }
  if (a.type === 'meeple') {
    if (st.phase !== 'meeple') return st;
    if (a.feat != null) {
      if (!meepleOptions(st).includes(a.feat)) return st;
      const t = st.board[key(st.last.x, st.last.y)];
      const ft = DEFS[t.id].feats[a.feat];
      const P = st.players[st.cur];
      const big = P.big > 0 && (!!a.big || P.meeples <= 0);
      st.meeples.push({ id: st.nextId++, pl: st.cur, fid: t.base + a.feat, x: t.x, y: t.y, li: a.feat, farmer: ft.t === 'field', big });
      if (big) P.big--; else P.meeples--;
    }
    st.undo = null;
    scoreTurn(st);
    st.cur = (st.cur + 1) % st.players.length;
    st.turn++;
    st.phase = 'place';
    drawNext(st);
    return st;
  }
  return st;
}
