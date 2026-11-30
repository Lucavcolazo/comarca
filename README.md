# Comarca

**Jugar:** https://lucavcolazo.github.io/comarca/

Juego de fichas en 3D (Three.js) para 2 a 5 jugadores: primero se arma el río y después ciudades, caminos, monasterios y campos.

## Jugar en tu compu

Hay que servir la carpeta (no abrir el HTML con doble clic):

```bash
python3 serve.py
```

Y abrir http://localhost:8123

## Jugar online con amigos

1. Alguien abre el juego, elige **Online con amigos**, pone su nombre y toca **Crear sala**.
2. Comparte el código de 5 letras o el link (`?sala=CÓDIGO`).
3. Los demás ponen su nombre y el código, y tocan **Unirse**.
4. Quien creó la sala elige las opciones y toca **Empezar partida**.

La conexión es directa entre navegadores (WebRTC con [PeerJS](https://peerjs.com)). El navegador de quien crea la sala es el que manda: valida las jugadas y reparte el estado. PeerJS usa su servidor público solo para que los navegadores se encuentren.

El juego está publicado con GitHub Pages en https://lucavcolazo.github.io/comarca/ y se actualiza solo con cada push a `main`. Con `localhost` el online solo funciona en tu propia máquina.

Quien crea la sala es quien lleva la partida: si cierra la pestaña, se corta para todos. En redes muy cerradas (algunos datos móviles o redes de oficina) la conexión directa puede fallar; en ese caso habría que sumar un servidor TURN.

Si alguien se desconecta en medio de la partida, puede volver a entrar con el mismo nombre y el mismo código. Si alguien entra con un nombre nuevo cuando la partida ya empezó, la mira como espectador.

Todas las fichas, con qué tienen y cómo puntúan, están en la galería: agregá `#losetas` al final del link.

## En la partida

- **Música y efectos:** el botón de parlante (arriba en la partida, y arriba a la izquierda en la pantalla de inicio) prende o apaga la música y los efectos, cada uno con su volumen. Al empezar una partida una voz dice "Bienvenido a la comarca" (usa el volumen de los efectos).
- **Pausa:** con reloj por turno, quien lleva la partida puede pausar con ⏸ o la tecla **P**. Mientras está en pausa el reloj se congela y no se puede jugar.
- **Reacciones rápidas:** la barra de emojis de abajo; aparecen sobre tu personaje en la mesa y en tu tarjeta, para todos.
- **Fin de la partida:** desglose de puntos de cada jugador (ciudades, caminos, monasterios, jardines, campos, mercancías, Rey y Ladrón, hada).
- **Revancha:** todos tocan **¡Revancha!**; si aceptan todos arranca enseguida, y si no, al minuto arranca con los que aceptaron (los demás quedan mirando). Mismas opciones y mismos colores.
- **Si se va quien creó la sala, la partida sigue:** todos tienen el último estado. Cada 2 segundos las compus se avisan que siguen conectadas; si el anfitrión deja de responder, el siguiente jugador conectado registra la misma sala (mismo código y link) y los demás se reconectan solos. Si a quien le toca está desconectado, el nuevo anfitrión puede pasarle el turno. Quien se fue puede volver con el mismo nombre y el mismo link.

## Tests

```bash
npm test
```

Usan el corredor de tests de Node (no hay que instalar nada): puntuación de ciudades, caminos, monasterios, mayorías, seguidor grande, granjeros, posadas y catedrales, turnos de 5 jugadores, tiempo agotado y 120 partidas al azar con todas las combinaciones de expansiones (verifican que terminan y que el desglose suma el total).

Para probar el online sin jugar una partida entera, con `?debug` en el link el anfitrión puede cargar un estado desde la consola: `comarca.load(estado)`.

## Archivos

- `rules.js`: reglas puras (fichas, río, expansiones, puntuación con desglose). Todo el estado es JSON y cambia solo con `applyAction`.
- `tests/rules.test.js`: tests del motor de reglas.
- `main.js`: render 3D, interfaz, tablero vivo y modo online.
- `index.html`: interfaz y estilos.

## Opciones

- **Duración:** completa (todas las fichas), media (50) o corta (30). De 2 a 6 jugadores.
- **Reloj por turno:** sin reloj, o en vivo con 30 s, 1, 2 o 5 minutos. Si se acaba el tiempo, la ficha se coloca sola en un lugar válido y pasa el turno.
- **El río** (12 fichas), **granjeros**, **el Abad** (monasterios y jardines) y **seguidor grande**.
- **Posadas y Catedrales** (18 fichas): posadas (camino ×2, 0 si queda abierto) y catedrales (ciudad ×3, 0 si queda abierta).
- **Comerciantes y Constructores** (24 fichas): vino, trigo y tela (+10 al que más tenga de cada una), constructor (turno doble) y cerdo (granjero cobra 4 por ciudad).
- **Rey y Ladrón** (5 fichas): el Rey para quien cierra la ciudad más grande y el Ladrón para el camino más largo; al final suman 1 por cada ciudad o camino terminado.
- **La Princesa y el Dragón** (30 fichas): volcanes, dragón que se mueve 6 casillas y se come las figuras, hada, princesa y portales mágicos.
- **Abadía y Alcalde** (12 fichas + una abadía por jugador): alcalde (cuenta por los escudos), carreta (se muda al puntuar) y granero (cobra los campos; versión simplificada: va en un campo de la ficha que ponés).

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
