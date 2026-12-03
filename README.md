# Comarca

**Jugar:** https://lucavcolazo.github.io/comarca/

Juego de fichas en 3D (Three.js) para 2 a 5 jugadores: primero se arma el río y después ciudades, caminos, monasterios y campos.

## Jugar en tu compu

Hay que servir la carpeta (no abrir el HTML con doble clic):

```bash
python3 serve.py
```

Y abrir http://localhost:8123

## En el celular y como app

Los dos juegos se adaptan al celular: en vertical los jugadores quedan en una tira arriba, la mano y las acciones (o la ficha) en un panel abajo y la cámara encuadra el tablero en el hueco que queda libre; en horizontal los paneles se corren a los costados. Respetan el notch y la barra de gestos, y con el dedo no hay "pasar por arriba": en La Isla el primer toque marca el lugar y el segundo, en el mismo lugar, lo confirma (Comarca ya pedía confirmación). El bot ultra que piensa en los turnos ajenos viene apagado en celulares para cuidar la batería.

Se puede **instalar como app** (`manifest.webmanifest`, `sw.js`, `core/pwa.js`): en Chrome/Edge/Android aparece **📲 Instalar como app** en la pantalla de inicio; en iPhone, Compartir → *Añadir a pantalla de inicio*. Una vez abierto el juego con conexión, las partidas en la misma compu (con o sin bots) siguen andando sin conexión; la música y el online sí la necesitan. Los archivos del sitio se piden primero a la red (siempre llega la última versión) y, si no hay, se usa lo guardado.

## Jugar online con amigos

1. Alguien abre el juego, elige **Online con amigos**, pone su nombre y toca **Crear sala**.
2. Comparte el código de 5 letras o el link (`?sala=CÓDIGO`).
3. Los demás ponen su nombre y el código, y tocan **Unirse**.
4. Quien creó la sala elige las opciones y toca **Empezar partida**.

La conexión es directa entre navegadores (WebRTC con [PeerJS](https://peerjs.com)). El navegador de quien crea la sala es el que manda: valida las jugadas y reparte el estado. PeerJS usa su servidor público solo para que los navegadores se encuentren. Con 2 o más personas, **los dados y los mazos no los sortea el anfitrión**: salen de lo que revela cada jugador (ver *Azar compartido* más abajo).

El juego está publicado con GitHub Pages en https://lucavcolazo.github.io/comarca/ y se actualiza solo con cada push a `main`. Con `localhost` el online solo funciona en tu propia máquina.

Quien crea la sala es quien lleva la partida: si cierra la pestaña, se corta para todos. En redes muy cerradas (algunos datos móviles o redes de oficina) la conexión directa puede fallar; en ese caso habría que sumar un servidor TURN.

Si alguien se desconecta en medio de la partida, puede volver a entrar con el mismo nombre y el mismo código. Si alguien entra con un nombre nuevo cuando la partida ya empezó, la mira como espectador.

Todas las fichas, con qué tienen y cómo puntúan, están en la galería: agregá `#losetas` al final del link.

## En la partida

- **Música y efectos:** el botón de parlante (arriba en la partida, y arriba a la izquierda en la pantalla de inicio) prende o apaga la música y los efectos, cada uno con su volumen. Al empezar una partida una voz dice "Bienvenido a la comarca" (usa el volumen de los efectos).
- **Pausa:** con reloj por turno, quien lleva la partida puede pausar con ⏸ o la tecla **P**. Mientras está en pausa el reloj se congela y no se puede jugar.
- **Tablero siempre centrado:** el mapa se corre solo para quedar en el medio de la mesa aunque crezca para un lado, y si ya no entra se achica de a poco para que nunca se salga.
- **Tarjetas que se explican solas:** pasando el mouse (o tocando en el celular) cada figura, premio, etiqueta y mercancía de la tarjeta de un jugador dice qué es y cómo puntúa. Cuando podés poner el cerdo o el constructor, el panel lo avisa y resalta el botón. El premio del camino más largo se llama **Barón ladrón** para no confundirlo con los ladrones (seguidores en caminos).
- **Flechitas:** sobre cada figura puesta flota una flechita del color de su jugador (se ve a través de las casas). Se prenden y apagan con el botón ▼ de arriba o la tecla **F**.
- **Reloj de partida:** arriba se ve cuánto lleva la partida (sin contar las pausas), y al final cuánto duró.
- **Dragón con su propio reloj:** con reloj por turno, mover el dragón no gasta el tiempo de quien puso la ficha. Cada paso le da 20 s a quien lo mueve (si se le acaba, el dragón da un paso al azar) y al terminar, quien jugó la ficha recupera el tiempo que le quedaba.
- **Reacciones rápidas:** la barra de emojis de abajo; aparecen sobre tu personaje en la mesa y en tu tarjeta, para todos.
- **Fin de la partida:** desglose de puntos de cada jugador (ciudades, caminos, monasterios, jardines, campos, mercancías, Rey y Ladrón, hada).
- **Revancha:** todos tocan **¡Revancha!**; si aceptan todos arranca enseguida, y si no, al minuto arranca con los que aceptaron (los demás quedan mirando). Mismas opciones y mismos colores.
- **Si se va quien creó la sala, la partida sigue:** todos tienen el último estado. Cada 2 segundos las compus se avisan que siguen conectadas; si el anfitrión deja de responder, el siguiente jugador conectado registra la misma sala (mismo código y link) y los demás se reconectan solos. Si a quien le toca está desconectado, el nuevo anfitrión puede pasarle el turno. Quien se fue puede volver con el mismo nombre y el mismo link.

## La Isla (segundo juego)

En el menú de inicio hay un selector **Comarca · fichas / La Isla · hexágonos** (o directo en `isla.html`). La Isla es un juego de colonizar una isla de hexágonos, de 2 a 6 jugadores, con las reglas del juego de mesa clásico de este estilo, en la misma sala, mesa y con los mismos personajes de Comarca.

**Preparación (animada, como en la mesa de verdad):**
- **Modo principiante:** una isla fija y pareja, pensada para la primera partida; al fundar, el juego marca con ⭐ las esquinas que conviene (cada uno elige). **Modo normal:** todo al azar.
- Caen los terrenos uno por uno, después un número en cada uno (sin 6 ni 8 pegados) y al final los puertos de la costa con su barquito.
- Se sortean los colores y cada uno recibe su carta de costos; a la mesa van las 5 pilas de recursos, el mazo de desarrollo boca abajo y las cartas de Ejército más grande y Ruta comercial más larga.
- Todos tiran los dados: el orden de juego va de mayor a menor (los empatados vuelven a tirar). La fundación va en ese orden y la segunda vuelta al revés; el segundo pueblo ya cobra.

**El juego:**
- **Dados de verdad:** con el clic apretado sobre la mesa se agarra el vaso y se agita; al soltar, los dados ruedan con física ([cannon-es](https://github.com/pmndrs/cannon-es)), rebotan y tiran las piezas que tocan; cuando paran, todo vuelve a su lugar y los dados quedan a la vista. El número lo decide siempre el anfitrión.
- **Reserva limitada:** 19 cartas de cada recurso (24 con la ampliación). Al cobrar, las cartas vuelan de la pila a cada jugador; al pagar vuelven a la pila; en los tratos van de un jugador al otro.
- **Comercio marítimo:** 4:1 siempre; 3:1 con un puerto genérico; 2:1 del recurso de su puerto.
- **Trueque:** el del turno le propone un trato a otro jugador; solo lo ven los dos. Se puede aceptar, rechazar o contraofertar, y aceptar o rechazar piden confirmación.
- **Piezas limitadas:** 15 caminos, 5 pueblos y 4 ciudades por jugador. La ciudad se hace mejorando un pueblo y cobra el doble.
- **El 7:** quien tiene más de 7 cartas devuelve la mitad (para abajo); el bandido bloquea el terreno y el que lo mueve elige a quién robarle.
- **Cartas de desarrollo:** escondidas; una por turno y nunca la del mismo turno. Caballero (en cualquier momento del turno, incluso antes de tirar), cartas de punto (escondidas, cuentan para ganar) y las de progreso: constructor de caminos, buena cosecha y monopolio.
- **Premios:** Ruta comercial más larga (5+) y Ejército más grande (3+), que pasan a quien supere al que los tiene.
- **Ampliación 5-6 jugadores** (opcional con 3-4, siempre con 5-6): isla de 30 terrenos y 11 puertos, 24 cartas por recurso, 34 de desarrollo y el **turno en pareja** (la regla oficial actual, que reemplazó a la "fase especial de construcción"): después de cada turno juega el que está tres lugares más adelante, que puede cambiar con la reserva, construir y jugar una carta, pero no tira ni comercia con jugadores.
- **Ayuda (?)** con imágenes de todo (terrenos, piezas, bandido, dados, puertos, cartas) sacadas de los mismos objetos del juego; cada panel tiene su "?" que abre la parte que corresponde.

Cada hexágono es una ficha con borde claro y relieve propio, con el paisaje hecho a mano con geometría de Three.js. Las texturas de pasto, bosque, arcilla, piedra y arena son fotos CC0 de [Poly Haven](https://polyhaven.com) (en `assets/isla`, achicadas a 512 px y teñidas para que combinen) y el mapa de olas del agua viene de los ejemplos de three.js (MIT).

## Nébula (tercer juego, en construcción)

Imperios espaciales para 2 a 6 jugadores, inspirado en las mecánicas de los juegos de exploración espacial (juego propio: nombres, números y gráficos nuestros). El plan completo está en [docs/plan-galaxia.md](docs/plan-galaxia.md). Se abre en `nebula.html`.

**Hecho (etapas 0 a 3 y el comienzo de la 4):**
- **Mapa y economía:** hexágonos en tres anillos alrededor del Núcleo (las pilas dependen de cuántos son), explorar girando el sector para que sus agujeros de gusano conecten, influir, colonizar, tres recursos con pistas de población, discos de influencia con mantenimiento que crece, quiebra (el mundo de origen no se pierde por deudas), descubrimientos y 8 rondas (6 en la partida corta).
- **Naves y combate (el metal):** interceptor, crucero, acorazado y base estelar, con planos de piezas (cañones de 1, 2 y 4 de daño, misiles, computadoras, escudos, cascos, motores y fuentes de energía; la energía no puede quedar negativa). Construir, mejorar (diseñador de naves) y mover por agujeros de gusano, quedando trabado donde hay enemigos. Combate al final de la ronda: misiles, iniciativa, un 6 siempre pega y un 1 siempre falla, dado + computadoras − escudos ≥ 6, se destruye cuando el daño supera el casco; ataque a la población, conquista de sectores y fichas de reputación. Los sectores defendidos (Antiguos, Guardianes, el Núcleo) se conquistan peleando.
- **Tecnología (la ciencia):** mercado de 24 tecnologías en tres ramas, descuento por rama con mínimo, puntos por rama, piezas nuevas, población avanzada, orbitales y monolitos, discos de más.
- **7 especies** con recursos, tecnologías, acciones y reglas propias.
- **Reacciones, retirada y diplomacia:** después de pasar se sigue teniendo turno para reaccionar (construir, mejorar o mover una vez); antes del combate cada flota puede retirarse a un sector propio vecino recibiendo un disparo al irse (la pantalla muestra la chance de ganar); con 4 o más jugadores, embajadores entre vecinos (1 punto y 2 créditos por ronda cada uno) y ficha de Traidor (−2) para quien meta naves en sectores de un aliado.
- **Descubrimientos:** recursos, naves colonia, discos, un crucero gratis, una tecnología gratis o una pieza antigua para los planos (o guardarlos por 2 puntos).
- **Expansiones (menú de inicio, todas combinables; diseño nuestro):**
  - Tecnologías raras (6 de una sola copia) y Portales de salto (sectores conectados aunque estén lejos).
  - Desarrollos: proyectos que se compran con recursos de varios tipos al investigar (ascensor orbital, astilleros, red de espionaje, museo…).
  - Evolución: mejoras de especie como alternativa a la tecnología (casco, iniciativa, discos, naves colonia, producción, puntos).
  - Alianzas (4 o más): dos con embajadores se alían, suman el promedio y ganan juntos; traicionar la rompe.
  - Mundos antiguos: sectores con una nave madre y escolta, difíciles pero con mucho botín.
  - Anomalías: una entidad que se mueve sola cada ronda, destruye población y pelea con las naves.
  - Distorsión temporal: sectores donde las naves del dueño tienen más iniciativa y repiten los dados que fallan.
  - Supernova: en una ronda al azar explota una estrella y deja un remanente.
  - Especies extra (Nómadas del Vacío, Gremio Mercader, Exiliados de Kor, Místicos de Vel) y Mapa grande (anillo IV).
- **Online:** salas con código o link (como La Isla): el que crea la sala lleva la partida y puede sumar bots; con 2 o más personas el azar es compartido (nadie elige los dados) y se audita al final; si se va el anfitrión, otro toma la sala; quien se desconecta vuelve a entrar con su nombre (mientras tanto juega un bot por él), y la partida se puede guardar y volver a abrir otro día con "Seguir la partida online guardada". Lo secreto viaja oculto de verdad, con el mismo mazo oculto que La Isla (`core/crypto/hiddendeck.js`) pero con dos mazos: los descubrimientos y la reputación son posiciones cifradas por todos y solo las abre quien las tiene (ni el anfitrión, salvo las de los bots). Usar un descubrimiento lo muestra con las llaves; la reputación se muestra al final y recién ahí se cuentan los puntos; al terminar se auditan los dos mazos. Con mazo oculto, las fichas de reputación que no te quedás se descartan (la bolsa tiene 48 en vez de 34). Ver `docs/plan-secretos-nebula.md`.
- **Bots:** fácil, medio (usa un simulador de combate para decidir a quién atacar y si retirarse; gana 80 % contra el fácil) y ultra (la búsqueda elige la acción y adentro decide como el medio; gana 75 % contra el medio con 1,5 s por jugada).
- **Gráficos:** naves, Antiguos, Guardián y tripulación con modelos 3D de Quaternius (CC0, teñidos con el color de cada jugador; la tripulación está animada y festeja o se lamenta según lo que pasa), con la versión de geometría propia de respaldo; planetas con textura, batallas animadas (rayos del color de cada dado, chispas y explosiones) y un entorno con menos neón. Créditos en `assets/nebula/CREDITOS.md`.

**El entorno espacial (`core/env/space.js`):** en lugar de la sala medieval, la cubierta de observación de una nave con una mesa holográfica; afuera, una nebulosa y estrellas hechas con shaders, un gigante gaseoso con anillos y atmósfera, una luna y una estrella lejana; tripulantes con casco alrededor de la mesa. Todo es geometría y shaders propios (no se descarga nada). `core/env/medieval.js` es la puerta de entrada al entorno medieval (core/hall.js) para los juegos nuevos.

- **Ayuda (?):** reglas completas por secciones, con fotos de las naves, los neutrales y los sectores sacadas del mismo 3D, dibujos explicativos (la ronda, el mantenimiento, el dado, los agujeros de gusano) y animaciones (naves girando, una nave cruzando agujeros de gusano y una batalla).
- **Sonido:** música espacial (OpenGameArt, CC0 y CC BY) y efectos grabados de Kenney (CC0), con el mismo panel 🔊 que los otros juegos. Créditos en `assets/nebula/CREDITOS.md`.

**Falta:** tutorial guiado.

**Carga rápida:** cada página pide de entrada todos sus módulos (`<link rel="modulepreload">`, lista que escribe `npm run preload`; un test avisa si quedó vieja) en lugar de descubrirlos de a uno, y muestra una pantalla de carga con el nombre del juego (`core/boot.js`) hasta que el 3D dibujó su primer cuadro. Al cambiar de juego la pantalla se funde a negro.

**Carteles de confirmación:** los tres juegos usan el mismo cartel (`core/dialog.js`) en lugar del del navegador, cada uno con sus colores.

## Tests

```bash
npm test
```

Usan el corredor de tests de Node (no hay que instalar nada): puntuación de ciudades, caminos, monasterios, mayorías, seguidor grande, granjeros, posadas y catedrales, turnos de 5 jugadores, tiempo agotado, las 7 mini-expansiones (`tests/minis.test.js`) y 160 partidas al azar con todas las combinaciones de expansiones (verifican que terminan y que el desglose suma el total). `tests/contract.test.js` corre la misma suite sobre todo juego registrado, `tests/storage.test.js` las estadísticas, `tests/ai.test.js` la IA, `tests/crypto.test.js` la criptografía, `tests/room.test.js` y `tests/hiddendeck.test.js` la sala con azar compartido y mazo oculto, `tests/migration.test.js` que si se va el anfitrión otro toma la sala y los bots terminan la partida (con un PeerJS falso en memoria), y `tests/base.test.js` el azar y el registro. `tests/isla.test.js` prueba La Isla: tableros, orden por dados con desempate, modo principiante, fundación, producción, el 7 y el bandido, costos, ruta más larga, cartas de desarrollo, comercio y trueque con contraoferta, el turno en pareja de la ampliación y partidas al azar de 2 a 6 jugadores que tienen que terminar sin que se pierda ninguna carta.

Para probar el online sin jugar una partida entera, con `?debug` en el link el anfitrión puede cargar un estado desde la consola: `comarca.load(estado)`.

## Archivos

- `core/`: lo que comparten todos los juegos, sin saber de ninguno: `rng.js` (el azar entra por parámetro), `hash.js` (SHA-256 y hash de estados), `replay.js` (registro de la partida y reproducción exacta), `session.js` (toda jugada pasa por acá), `net.js` (sala online, anfitrión, migración, espectadores, bots en la sala), `audio.js`, `pwa.js` (instalar como app), `hall.js` (la sala medieval en 3D), `picker.js`, `app.js` + `play.html` (pantalla genérica para cualquier juego), `storage.js` y `statsui.js` (estadísticas), `ai/` (bots) y `crypto/` (azar y cartas sin confiar en el anfitrión).
- `games/<juego>/`: `rules.js` (reglas puras: el estado es JSON y cambia solo con `applyAction`), `index.js` (el contrato de juego), `bots.js` (lo que la IA sabe del juego) y `main.js` (3D e interfaz). Hay tres: `comarca`, `isla` y `tictactoe` (83 líneas, la prueba de que un juego nuevo no toca `core/`).
- `games/index.js` es el registro de juegos y `games/catalog.js` los datos livianos del selector de las pantallas de inicio.
- `index.html`, `isla.html`, `play.html`: las pantallas; `manifest.webmanifest` y `sw.js`: la app instalable. `scripts/arena.js` y `scripts/liga.js`: las arenas de bots. `tests/`: los tests.

## Un juego nuevo

Se crea `games/<id>/` con `rules.js`, `index.js` (newGame, legalActions, applyAction, actors, canAct, isOver, view, result, scene), se suma a `games/index.js` y a `games/catalog.js`, y `tests/contract.test.js` le corre automáticamente la misma suite que a los demás. Para que juegue la IA se le agrega `bots.js` (`determinize`, `evaluate`, `policy`).

## Estadísticas

Sin cuentas: el nombre es la identidad (sin importar mayúsculas, tildes ni espacios). Al terminar, cada compu guarda en su navegador (IndexedDB `comarca-stats`) la partida con su resultado; el id sale del contenido de la partida, así la misma partida nunca cuenta dos veces. Botón **📊 Estadísticas**: perfil por juego, récord contra cada nivel de IA, ranking (5 partidas o más), historial y exportar/importar un archivo para llevarlas a otra compu.

## IA

Tres niveles, que deciden solo con lo que el asiento ve (`view`), sin trampas (hay un test que lo comprueba): **fácil** (casi azar: 3 de cada 10 jugadas son un error), **medio** (la mejor jugada de un paso con una función de evaluación) y **ultra** (búsqueda Monte Carlo con información oculta en un Web Worker; hasta 5–10 s por jugada, configurable, y menos cuando hay pocas opciones). En el modo local se elige un bot por asiento; online, el anfitrión usa **+ Agregar bot** en la sala. Un bot medio reemplaza a quien lleva 20 s desconectado.

**Tratos entre bots (La Isla).** Los bots medio y ultra miran qué les conviene construir (su meta), qué les falta y qué les sobra. Con eso le proponen tratos a quien más produce lo que les falta (hasta 2 propuestas por turno, sin repetir la misma), cambian con la reserva cuando así completan la meta en el turno, y responden los tratos que les ofrecen (bots o personas): aceptan si los acerca a su meta, contraofertan una vez pidiendo lo que les falta, y nunca le dan nada a quien está a 2 puntos de ganar. El fácil acepta o rechaza al azar y no propone.

`npm run liga -- --game isla --games 40 --compact 1` juega muchas partidas en paralelo y cuenta victorias y jugadas de cada nivel (tratos propuestos, aceptados, contraofertas, cambios con la reserva, descartes…); `--mix ultra,medio --ultra-ms 2000` arma una mesa a medida. Lo medido (pocas decenas de partidas: ±10 puntos):

| | antes | ahora |
|---|---|---|
| La Isla, 4 medios: partidas que no terminaban (de 40) | 6 | 0–1 |
| La Isla, 4 medios: turnos por partida | ~95 | ~23 |
| La Isla, medio: descartes por salir 7 (por partida) | 40 | 4 |
| La Isla, medio: tratos con otros jugadores (propuestos / cerrados, por partida) | 0 / 0 | ~34–50 / ~3–5 |
| La Isla, ultra vs medio, 2 jugadores (1,5 s / 4 s / 8 s por jugada) | — | 50 % / 59 % / 50 % |
| Comarca, ultra vs medio, 2 jugadores (2 s por jugada, 44 partidas) | 50 % | 67 % |

El medio de La Isla mejoró tanto (antes se trababa juntando cartas que no podía usar) que **hoy el ultra de La Isla no le saca una ventaja clara**: con 1,5 s y con 8 s empata y con 4 s gana 59 %, todo dentro del margen de error de 20 partidas. Hacer que la búsqueda le gane a la regla de metas es trabajo pendiente. Para eso arranca su búsqueda con la jugada del medio como primera opinión y responde los tratos con la misma regla de metas. En Comarca el ultra ahora mira a fondo solo las 8 mejores jugadas de la raíz (`rootWidth`) y simula más rápido (unas 2 veces más simulaciones por segundo).

**El ultra piensa mientras juegan los demás.** En el turno ajeno el bot ultra sigue buscando en su Web Worker; cuando alguien juega, se queda con la rama de esa jugada (con menos peso, porque ahora sabe más) y, al tocarle, solo piensa lo que falta del tiempo. Cuánto se conserva lo define cada juego (`reuse` en su `bots.js`): en La Isla casi todo es público y se conserva bastante (0,6); en Comarca, entre una jugada y la otra sale una ficha al azar que cambia lo que se puede hacer, así que se conserva poco (0,1) y ahí casi no ayuda. Se puede apagar en el panel de bots ("El bot ultra piensa en el turno de los demás"). **No se midió en la arena cuánto mejora el nivel**: lo que hay son tests de que el árbol se reutiliza y de que el conductor lo avanza con cada jugada.

Ninguno de los dos ultra llega a la meta original de 80 % contra el medio.

## Azar compartido, respaldo de Shamir y auditoría (`core/crypto/`)

**En las salas online con 2 o más personas** (Comarca y La Isla), `core/crypto/room.js` cambia de dónde sale el azar:

- **Los dados y los mazos salen de las revelaciones de todos.** Cada jugador arma una cadena de hashes y publica el ancla; para cada jugada que pide azar el anfitrión pide la revelación siguiente de cada uno y de ahí sale una semilla (una sola tirada por jugada, aunque la jugada necesite muchos números, como armar el mazo). Cada compu verifica la tirada que se gasta; si el anfitrión puso otro número, se ve en el momento. Un cliente solo revela la tirada que sigue a la última que el anfitrión contó: no se pueden pedir por adelantado los dados que vienen.
- **Respaldo de Shamir.** Al empezar, cada jugador reparte su secreto en partes y le da una (cifrada, ECDH + AES-GCM) a cada uno de los demás; hacen falta las de todos los demás para recuperarlo. Si alguien se va o recarga la página, los que quedan juntan las partes, la cadena se reconstruye y se comprueba contra el ancla que había publicado, y la mesa sigue. Un cliente solo entrega su parte si la sala ya marca desconectado a ese jugador.
- **Auditoría al terminar.** Todos vuelven a correr la partida desde el registro y comprueban tiradas, jugadas y resultado final. Una insignia (🔒 Azar compartido, con la huella de las claves de la mesa) y los avisos lo cuentan; si algo no cierra, dice qué tirada.
- **Si el anfitrión se va**, quien toma la sala sigue con el espejo que ya tenía y recupera por Shamir la cadena del que se fue. Si justo en ese momento los demás todavía se están reconectando, el pedido de partes se repite durante unos segundos (antes se perdía y la sala quedaba sin verificar).
- **Cartas de desarrollo ocultas en La Isla (también para el anfitrión).** En las salas con 2 o más personas el mazo de cartas de desarrollo es un mazo de póker mental (`mental.js` + `hiddendeck.js`): cada persona lo cifra y lo mezcla, y después le pone a cada posición un candado propio. El estado de la partida solo dice "la posición 7 está en la mano de Ana"; para abrirla, cada una de las demás le manda a Ana (cifrada, por su canal) la llave de *su* candado de esa posición. Nadie más la ve: ni los otros clientes ni el anfitrión. Al jugarla, la jugada lleva todas las llaves de esa posición y cualquiera comprueba qué carta era (y cada persona, que su propia llave es la verdadera). Las cartas de punto se muestran solas cuando con ellas se llega a ganar. Las claves salen del secreto de la cadena, así que si alguien se va los demás recuperan sus llaves por Shamir y la partida sigue (sus cartas pasan al anfitrión, que juega por esa persona). Al terminar, todos muestran su secreto y cualquiera repite las mezclas y comprueba cada carta jugada.
- **El robo del bandido sin que se sepa qué carta fue (La Isla).** En el modo oculto, cuando el bandido le roba a alguien, la víctima "tapa" toda su mano: cada carta pasa a ser un compromiso H(id, recurso, nonce) que el estado publica sin decir qué es, y recién después el azar compartido elige cuál se lleva el ladrón (así la víctima no puede elegir qué dar). La víctima le abre esa carta en privado al ladrón por su canal; nadie más la sabe, ni el anfitrión. Cada uno destapa sus cartas tapadas cuando las usa (al pagar, ofrecer, descartar): la jugada trae la apertura y las reglas la comprueban. En un Monopolio, los que tienen cartas tapadas muestran las de ese recurso. Todo esto lo hace la compu sola (no hay que tocar nada). El nonce sale del secreto de quien tapó, así que si alguien se va se recupera por Shamir; al terminar, con los secretos de todos, se repite la partida y se comprueba que cada mano tapada era la que había y que nadie escondió cartas en un Monopolio.

Límites que hay que decir en voz alta:

- **El anfitrión sigue corriendo las reglas con el estado público.** Ese estado ya no tiene las cartas de desarrollo de nadie ni qué carta se robó con el bandido; las cartas de recursos que se cobran, se cambian o se pagan a la vista siguen siendo públicas (como en la mesa, donde quien lleva la cuenta las sabe). Los tratos entre dos jugadores viajan en el estado (la pantalla no los muestra a los demás, pero están en los datos), igual que en la mesa, donde todos ven los tratos.
- **Hacer trampa con una carta tapada se descubre al final, no en el momento.** Si alguien tapa una mano que no es la suya (para que le roben otra cosa) o esconde cartas en un Monopolio, la auditoría final lo dice con nombre; mientras se juega, las reglas no lo pueden saber.
- **Las cartas de los bots las ve el anfitrión** (los bots corren en su compu), y las de quien se fue también, porque las sigue jugando él.
- **Con 2 personas, si una se va no hay respaldo**: el mazo oculto se deja y se sigue con el de siempre (las cartas que no se sabían se sortean de las que faltan) y la partida queda "verificada hasta ahí".
- **Con 2 personas no hay respaldo** (cada una vería las tiradas futuras de la otra): si una se va, la otra sigue y la partida queda "verificada hasta ahí".
- **Un anfitrión malicioso puede declarar desconectado a alguien** y, si todos los demás le dan su parte, recuperar la cadena de esa persona. No le alcanza para predecir las tiradas mientras haya al menos otro jugador honesto cuya cadena no se recupere.
- El último en revelar puede negarse a hacerlo (abandono): se resuelve con Shamir, no es una trampa que se pueda ocultar.
- Los bots no tienen cadena: solo cuentan las personas. Quien tiene la huella distinta o ve "⚠ Azar sospechoso" debería salir de la sala.
- Probado con la clase `Net` real y conexiones falsas (`tests/room.test.js`, `tests/hiddendeck.test.js`): 3 personas juegan una partida entera y las tres auditan; una se va a mitad de partida y se recupera; con 2 personas se degrada y se avisa; un dado cambiado en el camino o en el registro se detecta; con el mazo oculto, en una partida de 3 personas y un bot ninguna compu sabe la carta de otra persona (el anfitrión solo las del bot), una carta jugada con una llave falsa o diciendo que es otra se rechaza, y la auditoría del mazo da bien; con robos del bandido, el anfitrión no sabe las cartas robadas entre otras personas y una mano tapada falsa se descubre en la auditoría (`tests/tokens.test.js` prueba las reglas: robo tapado, destapar al pagar, Monopolio). También se probó con tres navegadores de verdad por PeerJS: cartas que solo ve su dueño, el anfitrión que cierra la pestaña y otro que sigue la partida con los bots.

Las piezas sueltas siguen disponibles: compromisos y manos comprometidas para el robo del bandido (`commit.js`), mazo de cartas ocultas con cifrado conmutativo SRA sobre BigInt (`sra.js`), `shamir.js` (reparto sobre el primo 2^521 − 1) y `audit.js`. `Net.pushViews` manda a cada asiento solo su `view`.

No hecho: las partidas asíncronas (necesitan un servidor).

## Opciones

- **Duración:** completa (todas las fichas), media (50) o corta (30). De 2 a 6 jugadores.
- **Reloj por turno:** sin reloj, o en vivo con 30 s, 1, 2 o 5 minutos. Si se acaba el tiempo, la ficha se coloca sola en un lugar válido y pasa el turno.
- **El río** (12 fichas), **granjeros**, **el Abad** (monasterios y jardines) y **seguidor grande**.
- **Posadas y Catedrales** (18 fichas): posadas (camino ×2, 0 si queda abierto) y catedrales (ciudad ×3, 0 si queda abierta).
- **Comerciantes y Constructores** (24 fichas): vino, trigo y tela (+10 al que más tenga de cada una), constructor (turno doble) y cerdo (granjero cobra 4 por ciudad).
- **Rey y Ladrón** (5 fichas): el Rey para quien cierra la ciudad más grande y el Barón ladrón para el camino más largo; al final suman 1 por cada ciudad o camino terminado.
- **La Princesa y el Dragón** (30 fichas): volcanes, dragón que se mueve 6 casillas y se come las figuras, hada, princesa y portales mágicos.
- **Abadía y Alcalde** (12 fichas + una abadía por jugador): alcalde (cuenta por los escudos), carreta (se muda al puntuar) y granero (cobra los campos; versión simplificada: va en un campo de la ficha que ponés).
- **Mini-expansiones de la Big Box** (se activan sueltas):
  - **Máquinas voladoras** (8 fichas): en vez de poner un seguidor, lo lanzás; se tira un dado de 1 a 3 y vuela en la dirección del aparato. Aterriza en cualquier construcción sin terminar de esa ficha (aunque tenga dueño); si no hay lugar, vuelve a la mano.
  - **Mensajes** (sin fichas): si en tu turno tu marcador cae en un múltiplo de 5, sacás un mensaje (8 distintos: puntuar el camino o la ciudad más chica, contar el monasterio, el doble de tu próximo cierre, puntuar tu granjero, etc.) o tomás 2 puntos.
  - **Transbordadores** (8 fichas de lago): al poner un lago elegís qué dos muelles une la balsa.
  - **Minas de oro** (8 fichas): pone un lingote en la ficha y otro en una vecina; quien gana una construcción se lleva los lingotes de sus fichas. Al final: 1 punto por lingote (1-3), 2 (4-6), 3 (7-9) o 4 (10+).
  - **Mago y bruja** (8 fichas): al poner una ficha con sombrero movés el mago (+1 por ficha) o la bruja (la construcción vale la mitad) a una construcción abierta.
  - **Ladrones** (8 fichas con bolsa): ponés tu ladrón sobre otro jugador; la próxima vez que cobre te llevás la mitad (para arriba). Si sigue puesto al final, +3.
  - **Círculos en el trigo** (6 fichas): según el símbolo (camino, campo o ciudad) todos agregan un seguidor donde ya tienen uno de ese tipo o sacan uno.

  Simplificaciones: en Mensajes la figura que avanza se elige sola y hay un mensaje por turno; las balsas no se reubican; el ladrón apunta a un jugador (no a una casilla del marcador); en los círculos cada jugador agrega o saca automáticamente donde más le conviene; si mago y bruja caen en la misma construcción, la bruja vuelve a la caja.

## Créditos

- Las fichas oficiales del río, el base con jardines y las dos expansiones, y la lista de música, vienen del juego [Agartha](https://github.com/Patoje/Agartha) de Patoje.
- Las fichas de Rey y Ladrón, La Princesa y el Dragón y Abadía y Alcalde se convirtieron de las definiciones de [JCloisterZone](https://github.com/farin/JCloisterZone-Client).
- Música descargada de chosic.com, con licencias libres:
  - Alexander Nakarada: One Bard Band, Tavern Brawl (ft. Kevin MacLeod), Forest Walk, Adventure, Now We Ride (CC BY 4.0)
  - RandomMind: The Old Tower Inn, King's Feast, Market Day, Exploration, Rejoicing (CC0)
  - Darren Curtis: Fireside Tales, Ale And Anecdotes, A Robust Crew (CC BY 3.0)
  - Keys of Moon: Minstrel's Song (CC BY 4.0)
  - PeriTune: Bustling Village (CC BY 4.0)
- Licencias: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) · [CC0](https://creativecommons.org/publicdomain/zero/1.0/)
