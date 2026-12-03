# Modelos 3D de Nébula

Todos con licencia **CC0 1.0** (dominio público: se pueden usar, cambiar y publicar sin pedir permiso ni dar crédito; igual lo damos).

| Archivo (en `models/`) | Uso en el juego | Origen |
|---|---|---|
| `spaceship.glb` | Interceptor | Quaternius, *Ultimate Space Kit* (OpenGameArt: https://opengameart.org/content/ultimate-space-kit-by-quaternius) |
| `spaceship-jqfed124pq.glb` | Crucero | ídem |
| `spaceship-u105myhlhu.glb` | Acorazado | ídem |
| `enemy_flying.glb` | Antiguos (y tripulación de los Vigías de Draco) | ídem |
| `enemy_large.glb` | Guardián (y tripulación de la Hegemonía Ónix) | ídem |
| `enemy_small.glb` | Tripulación de los Florecientes | ídem |
| `astronaut.glb`, `astronaut-0d54w8yfra.glb`, `astronaut-ogesh89nmx.glb` | Tripulación (humanos, Imperio Áureo, Colectivo Hydria) | ídem |
| `mech.glb` | Tripulación de la Forja Mecánica | ídem |

Los modelos se tiñen con el color de cada jugador en el juego (la textura original se conserva debajo).
La base estelar, la defensa del Núcleo, los planetas, el entorno y los efectos son geometría y shaders propios.

## Música (`music/nebula/`)

Bajada de OpenGameArt.org. Los temas cortos se repitieron hasta unos 2,5 minutos (con un final que se apaga) y se pasaron a mp3.

| Archivo | Tema | Autor | Licencia |
|---|---|---|---|
| space-graveyard.mp3 | Space Graveyard | TinyWorlds | CC0 |
| outer-space.mp3 | Outer Space Loop | wipics | CC0 |
| observing-the-star.mp3 | Another space background track (Observing The Star) | yd | CC0 |
| galactic-temple.mp3 | Galactic Temple | yd | CC0 |
| out-there.mp3 | Space Music: Out There | yd | CC0 |
| planetarium.mp3 | Planetarium (Looping) | Eric Matyas, www.soundimage.org | CC BY 3.0 |
| spacebound-chill.mp3 | Spacebound | Jan125 | CC BY 4.0 |
| star-flow.mp3 | Star Flow | Alexandr Zhelanov | CC BY 3.0 |
| space-theme.mp3 | Space Theme | JSKNYC | CC BY 3.0 |

## Efectos de sonido (`assets/nebula/sfx/`)

Kenney (www.kenney.nl), packs «Sci-Fi Sounds» y «Digital SFX», CC0: láseres, explosiones, campo de fuerza, impactos, propulsores, saltos y tonos. Recortados y pasados a mp3.


Los modelos están comprimidos con meshopt (gltf-transform, `gltf-transform meshopt`): pesan alrededor de un cuarto (3,9 MB → 1 MB). Se ven igual; el juego los descomprime al cargarlos.
