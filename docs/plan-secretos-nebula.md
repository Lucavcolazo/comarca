# Plan: lo secreto de Nébula en el online

**Estado (2026-12-03): hecho.** Supernova por tirada, dos mazos en `HiddenDeck`/`SecureRoom` (con claves separadas por mazo), descubrimientos y reputación ocultos con la fase final `reveal`, `unmental`, bots y pantalla. Tests: `tests/nebula5.test.js` (reglas) y `tests/nebula-secretos.test.js` (sala con red falsa: nadie abre lo ajeno y los dos mazos se auditan). Probado en el navegador con dos pestañas y un bot.

Hoy, en una sala online de Nébula, cada compu recibe el estado completo de la partida: la pantalla no muestra lo ajeno, pero quien sepa mirar el código puede ver la reputación de los demás y qué descubrimiento hay en cada sector. La Isla ya lo resuelve con el **mazo oculto** (`core/crypto/hiddendeck.js` + `core/crypto/mental.js`): las cartas son posiciones de un mazo cifrado por todos y solo su dueño las abre. Este plan lleva lo mismo a Nébula.

## 1. Qué es secreto en Nébula (y qué no)

| Cosa | ¿Secreta? | Por qué |
|---|---|---|
| **Fichas de reputación** que tiene cada uno | **Sí** | Valen puntos y en la mesa están boca abajo hasta el final. |
| **Descubrimiento** boca abajo en un sector | **Sí** | Nadie sabe qué es hasta que alguien toma el sector. |
| **Descubrimiento guardado** (2 puntos) | **Sí** (solo su dueño sabe cuál era) | Vale 2 siempre, pero qué era no se cuenta. |
| Descubrimiento **usado** | No | Su efecto se ve: se muestra al usarlo. |
| Pilas de sectores y bolsa de tecnologías | No | Qué sale se sortea en el momento con el azar compartido: nadie lo puede saber antes, y qué queda se puede contar, como en la mesa. |
| Ronda de la supernova | Hoy sí, y se puede evitar | Hoy se sortea al empezar y queda en el estado. Se cambia por una tirada en cada ronda (desde la 3), con la misma chance total: así no hay nada guardado que espiar. |

## 2. La idea

Lo mismo que hace La Isla con las cartas de desarrollo:

- En vez de guardar en el estado **qué** es cada ficha, se guarda **una posición** de un mazo cifrado por todos (`j`).
- Cuando una ficha le llega a alguien, cada uno de los demás le manda en privado la llave de su candado para esa posición. Con todas las llaves, **solo el dueño** la abre.
- Para usarla, la jugada lleva las llaves: todos comprueban qué era.
- Al final se auditan las dos pasadas del mazo y cada ficha que se mostró.

Lo que corre las reglas (el anfitrión) **tampoco** ve las fichas ajenas, salvo las de los bots y las de quien se desconectó, que maneja él. Es igual que en La Isla.

## 3. Cambios

### 3.1 Dos mazos ocultos en vez de uno (`core/crypto/`)
`HiddenDeck` hoy maneja un solo mazo. Nébula necesita dos separados: **descubrimientos** (22) y **reputación** (34). Si fueran uno solo, la mezcla los juntaría y no se podría sacar "una de reputación".
- `SecureRoom` acepta `decks: { disc, rep }` además de `deck` (La Isla sigue igual).
- Cada mazo usa sus propios mensajes (`md-disc-*`, `md-rep-*`) y su propio armado de las dos pasadas, en paralelo.
- Las tiradas, el respaldo de Shamir y la auditoría no cambian: las claves de cada mazo salen del mismo secreto de cada persona con otra etiqueta.

### 3.2 Reglas (`games/nebula/rules.js`, modo `st.mental`)
- **Descubrimientos:** `c.disc` pasa a ser una posición del mazo de descubrimientos. Al tomar el sector, al dueño le llegan las llaves.
  - **Usarlo:** la jugada `discovery` lleva `{ j, k, keys }`. Las reglas aplican el efecto de `k` solo si la sala comprobó las llaves (`hd.verify`).
  - **Guardarlo:** queda la posición en `P.kept`. Suma 2 puntos sin mostrarse.
- **Reputación:** sacar fichas después de una batalla le da al jugador posiciones del mazo de reputación.
  - Nueva jugada `repKeep { j, drop }`: con cuál se queda y, si ya tiene 4, cuál suelta. La manda sola la compu de cada uno, eligiendo la mejor, igual que La Isla tapa la mano sola cuando roba el bandido.
  - **Cambio de regla:** las que no se queda **no vuelven a la bolsa**, se descartan boca abajo. Si volvieran, quien las vio sabría cuál es cuando otro la saque, porque es la misma posición del mazo. Para que la bolsa no se termine, pasa de 34 a unas 48 fichas, con las mismas proporciones.
- **Final:** nueva fase corta `reveal`. Cada compu muestra sola las llaves de su reputación guardada (las de los bots y los que se fueron, el anfitrión) y recién ahí se cuentan los puntos. Si alguien no responde, se recupera su secreto con Shamir, como ya se hace con las tiradas.
- **Supernova:** tirada por ronda en lugar de ronda sorteada al empezar.
- Sin mazo oculto (local, con una sola persona, o si falla el armado) todo sigue como hoy. Hace falta también `unmental()`, como en La Isla, para pasar a modo normal si se cae el respaldo a mitad de partida.

### 3.3 Pantalla (`games/nebula/main.js`)
- El descubrimiento propio se muestra con lo que la compu abrió (`hd.known`). Mientras llegan las llaves dice "Abriendo el descubrimiento…".
- Tu reputación se ve con sus valores. La ajena, como hoy, boca abajo.
- Los puntos de los demás se muestran sin su reputación hasta el final, como hoy.
- Al terminar: "Mostrando la reputación de todos…" y el resultado con la auditoría.

### 3.4 Bots
- Los maneja el anfitrión: él abre sus fichas (como en La Isla) y su vista lleva lo que abrió.
- `determinize` ya sabe inventar lo que no ve. Hay que agregarle que la reputación propia la sabe, aunque sea una posición del mazo.

### 3.5 Tests
- Reglas en modo `mental` con un `known` falso: descubrir, usar, guardar, sacar reputación, quedarse con una, tener 4 y cambiar, la fase `reveal` y que el puntaje dé igual que sin mazo oculto.
- Sala con red falsa, como `tests/hiddendeck.test.js`: 3 personas y un bot, una se va a mitad de partida, la partida termina y la auditoría da bien.
- Que una compu que pide llaves de más no pueda abrir nada que no le toca.
- Liga de bots en modo normal sin cambios de fuerza, por el cambio de bolsa de reputación.

## 4. Orden de trabajo

1. Supernova por tirada (chico, no depende del resto).
2. Dos mazos en `HiddenDeck` / `SecureRoom`, con sus tests.
3. Descubrimientos ocultos (reglas, pantalla, tests).
4. Reputación oculta con descarte y fase `reveal` (reglas, pantalla, tests).
5. Bots y `unmental`.
6. Prueba con 3 navegadores reales, más un bot y alguien que se va, y auditoría al final.

## 5. Lo que no resuelve

- El anfitrión sigue viendo lo de los bots y de quien se desconectó, porque los juega él. Es igual en La Isla.
- Si se cae el respaldo (con 2 personas no hay Shamir), la partida sigue en modo normal y lo secreto deja de serlo, con aviso. Es igual en La Isla.
