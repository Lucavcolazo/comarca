// games/tictactoe/rules.js — ta-te-ti: el juego más chico posible para probar el framework.
// Reglas puras (sin DOM, sin red): el estado es JSON y avanza solo con applyAction.
export const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

/** Partida nueva: quién empieza se sortea con el rng (así queda anotado en el registro como cualquier otro azar). */
export function newGame(opts, players, rng) {
  return { v: 3, players: players.slice(0, 2).map(p => ({ name: p.name, color: p.color })), board: Array(9).fill(null), cur: rng.int(2), turn: 1, phase: 'play', winner: null, line: null, log: [], events: [] };
}
export function legalActions(st, seat) {
  if (st.phase === 'over' || seat !== st.cur) return [];
  return st.board.flatMap((c, cell) => (c === null ? [{ type: 'mark', cell }] : []));
}
export function applyAction(st, a) {
  if (st.phase === 'over' || a.type !== 'mark' || !Number.isInteger(a.cell) || st.board[a.cell] !== null || (a.by ?? st.cur) !== st.cur) return st; // jugada inválida: no cambia nada
  const s = structuredClone(st); s.events = [{ kind: 'mark', cell: a.cell, pl: s.cur }];
  s.board[a.cell] = s.cur; s.log.push(`${s.players[s.cur].name} marca la casilla ${a.cell + 1}`);
  const line = LINES.find(l => l.every(i => s.board[i] === s.cur));
  if (line) { s.phase = 'over'; s.winner = s.cur; s.line = line; s.log.push(`🏆 gana ${s.players[s.cur].name}`); }
  else if (s.board.every(c => c !== null)) { s.phase = 'over'; s.winner = 'draw'; s.log.push('Empate'); }
  else { s.cur = 1 - s.cur; s.turn++; }
  return s;
}
