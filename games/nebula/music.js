// games/nebula/music.js — la música espacial de Nébula (OpenGameArt, CC0 y CC BY) y los créditos de los efectos.
// Los temas cortos se repitieron hasta unos 2,5 minutos (con un final que se apaga) para que no cambie de tema a cada rato.
export const TRACKS = [
  ['space-graveyard', 'Space Graveyard', 'TinyWorlds', 'CC0'],
  ['outer-space', 'Outer Space Loop', 'wipics', 'CC0'],
  ['observing-the-star', 'Observing The Star', 'yd', 'CC0'],
  ['galactic-temple', 'Galactic Temple', 'yd', 'CC0'],
  ['out-there', 'Space Music: Out There', 'yd', 'CC0'],
  ['planetarium', 'Planetarium', 'Eric Matyas (soundimage.org)', 'CC BY 3.0'],
  ['spacebound-chill', 'Spacebound', 'Jan125', 'CC BY 4.0'],
  ['star-flow', 'Star Flow', 'Alexandr Zhelanov', 'CC BY 3.0'],
  ['space-theme', 'Space Theme', 'JSKNYC', 'CC BY 3.0'],
].map(([file, title, author, license]) => ({ file, title, author, license }));
export const SFX_CREDITS = 'Efectos: Kenney (www.kenney.nl), «Sci-Fi Sounds» y «Digital SFX» · CC0';
