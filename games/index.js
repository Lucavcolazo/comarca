// games/index.js — el registro de juegos. El selector de la pantalla de inicio sale de acá.
// Sumar un juego = escribir sus reglas (games/<id>/rules.js + index.js con el contrato) y su escena, y agregarlo a esta lista.
import comarca from './comarca/index.js';
import isla from './isla/index.js';
import nebula from './nebula/index.js';
import tictactoe from './tictactoe/index.js';

export const GAMES = [comarca, isla, nebula, tictactoe];
export const gameById = id => GAMES.find(g => g.id === id) || null;
/** Los que se muestran en el selector (los de prueba, como el ta-te-ti, no). */
export const visibleGames = () => GAMES.filter(g => !g.hidden);
