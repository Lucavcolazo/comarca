// games/catalog.js — los datos de cada juego (sin importar sus reglas). El selector de las pantallas de inicio sale de acá.
// tests/contract.test.js verifica que coincida con el registro real (games/index.js).
export const CATALOG = [
  { id: 'comarca', nombre: 'Comarca', lema: 'fichas', page: 'index.html' },
  { id: 'isla', nombre: 'La Isla', lema: 'hexágonos', page: 'isla.html' },
  { id: 'nebula', nombre: 'Nébula', lema: 'galaxia', page: 'nebula.html' },
  { id: 'tictactoe', nombre: 'Ta-te-ti', lema: 'prueba', page: 'play.html?juego=tictactoe', hidden: true },
];
