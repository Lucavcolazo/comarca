# Plan: "Nébula", el tercer juego (imperios espaciales)

Juego de imperios espaciales para 2 a 6 jugadores, inspirado en las mecánicas de **Eclipse** (Lautapelit). Nombre de trabajo: **Nébula** (otras opciones: *Confín*, *Hegemonía*, *Vacío*).

**Qué tomamos y qué no.** Copiamos ideas de reglas: explorar un mapa de hexágonos, influencia, tres recursos, diseñar naves, combate con dados, tecnologías en ramas y especies con habilidades. Las mecánicas de un juego no tienen dueño; los nombres, los textos, los dibujos y las tablas exactas sí. Por eso:

- Todo lleva nombre propio: especies, tecnologías, piezas y sectores.
- Los números los definimos y equilibramos nosotros con la liga de bots.
- Ningún gráfico sale del juego original.

**Lo que se investigó y lo que no.**

- Se leyeron las reglas de la segunda edición en Dized: rondas, fases, acciones, combate, puntaje, mesa por cantidad de jugadores y especies.
- Muchas páginas solo mostraban índices. Los números de las fichas impresas (costos de cada tecnología, valores de cada pieza) no aparecieron, y está bien: igual los íbamos a inventar.
- De las expansiones solo se confirmó qué agregan **por nombre**. Sus reglas exactas no se pudieron leer: BGG y la editorial bloquearon la lectura. Las versiones de expansión de este plan son diseño nuestro.

---

## 1. Resumen y decisiones

| Tema | Decisión |
|---|---|
| Jugadores | 2 a 6. Los asientos vacíos se completan con bots o el mapa se achica. Si alguien falta a mitad de partida, lo reemplaza un bot (como ya pasa en La Isla). |
| Duración | 8 rondas (como el original): con gente, 1,5 a 2,5 h. **Partida corta**: 6 rondas y mapa más chico, unos 60 a 75 min. |
| Partidas largas | Se pueden **guardar y seguir otro día**. En la misma compu es automático; online, el anfitrión guarda el registro y al volver se arma la sala de nuevo con los mismos asientos (sección 13). |
| Dónde se juega | Su propia página (`nebula.html`), como La Isla, con selector desde el menú de juegos. |
| Entorno | **Una estación espacial** en vez de la sala medieval: mesa holográfica, ventanales con planeta y nebulosa, tripulantes y robots en lugar de personajes medievales. |
| Online | Lo mismo que La Isla: salas por código, anfitrión que migra, azar compartido, Shamir, mazo oculto y cartas tapadas, bots en la sala. |
| IA | Fácil, medio y ultra. El medio con reglas de metas, como el nuevo de La Isla; el ultra con búsqueda sobre "planes" del turno y un simulador de combate. |

---

## 2. Cómo es una partida

Cada ronda tiene **4 fases**:

1. **Acciones.** Por turnos, cada uno hace **una acción o pasa**. Cada acción usa un **disco de influencia**, y cuantos más discos usás, más cuesta mantener tu imperio. Esa es la tensión central: hacer más este turno contra pagar más en el mantenimiento. Cuando todos pasaron, termina la fase.
2. **Combate.** Donde hay naves enemigas en el mismo sector, hay batalla. Después, las naves atacan a la población enemiga y se puede tomar el control de sectores vacíos.
3. **Mantenimiento.** Se cobran créditos, se paga el costo de la influencia usada, y se producen ciencia y metal.
4. **Limpieza.** Los discos vuelven, aparecen tecnologías nuevas en el mercado y se pasa a la ronda siguiente.

Al final de la ronda 8 gana el que tenga más puntos. El desempate es por la suma de recursos guardados.

---

## 3. El mapa

### 3.1 Forma

- **Hexágonos grandes** ("sectores") en una cuadrícula hexagonal (coordenadas axiales, como el motor de La Isla).
- **El Núcleo** en el centro: un sector fijo con su defensa automática (ver 8.3), un descubrimiento y muchos puntos.
- **Tres anillos** alrededor: **I interior** (6 lugares), **II medio** (12) y **III exterior** (18 o más, según jugadores).
- Cada anillo tiene su propia **pila de sectores boca abajo**. Los del anillo I son más ricos y peligrosos; los del III, más pobres pero seguros.
- Los **mundos de origen** de los jugadores van en el anillo II, en posiciones equidistantes, con la entrada mirando al Núcleo. Los lugares de origen vacíos se llenan con **sectores Guardián** (sector con defensor fuerte y un buen premio), salvo con 6 jugadores.

**Tamaño de las pilas según jugadores** (punto de partida, se ajusta con la liga). El original pone 5/8/14/16/18 sectores exteriores para 2 a 6 jugadores; nosotros arrancamos de ahí:

| Jugadores | Pila I | Pila II | Pila III | Mundos de origen | Guardianes |
|---|---|---|---|---|---|
| 2 | 6 | 6 | 5 | 2 enfrentados | 4 |
| 3 | 8 | 8 | 8 | 3 en triángulo | 3 |
| 4 | 8 | 10 | 14 | 4 | 2 |
| 5 | 10 | 11 | 16 | 5 | 1 |
| 6 | 10 | 11 | 18 | 6 | 0 |

**Partida corta**: se sacan sectores de la pila III y se juegan 6 rondas.

### 3.2 Qué tiene un sector

- **Agujeros de gusano** en algunos de sus 6 lados. Dos sectores vecinos están conectados si los dos tienen agujero en el lado compartido; con una tecnología alcanza con uno. Por los agujeros se explora, se mueve y se influye.
- **Planetas**, cada uno con lugares para población de un color:
  - 🟫 **metal** (materiales para construir),
  - 🟦 **ciencia** (para investigar),
  - 🟨 **créditos** (para mantener el imperio).
  - Los lugares grises aceptan cualquiera; los **avanzados** necesitan una tecnología.
- **Puntos** (1 a 4) que vale controlarlo al final.
- A veces: un **artefacto** (puntos extra para quien lo controla), un **descubrimiento** (ficha boca abajo con premio) y **Antiguos** (naves neutrales que lo defienden).
- Un **número** de sector, que define el orden de las batallas.

### 3.3 Explorar

- Se elige un lugar vacío vecino a un sector tuyo, o a uno donde tengas una nave que no esté trabada en combate.
- Se da vuelta un sector de la pila de ese anillo.
- Lo **girás** como quieras, siempre que un agujero de gusano conecte con el sector desde donde exploraste.
- Podés colocarlo y, si querés, ponerle un disco de influencia, o descartarlo.
- **Al revelarlo, el sector "cae" en la mesa holográfica:** se arma de abajo para arriba, aparecen los planetas y, si hay Antiguos, aparecen sus naves con un salto al hiperespacio.

---

## 4. Economía

### 4.1 Tres recursos

- **Metal (materiales):** construir naves y estructuras.
- **Ciencia:** investigar.
- **Créditos:** pagar el mantenimiento de la influencia.

Cada recurso tiene su **pista de población** en el tablero del jugador, con cubos que tapan números. Cuando sacás un cubo para poblar un planeta, queda a la vista un número más alto y producís más. Producción = el número más alto visible, por ejemplo de 2 a 28. Es la misma idea del original, con números nuestros.

### 4.2 Influencia

- Arrancás con unos **13 discos** en una pista.
- **Cada acción** y **cada sector que controlás** usa un disco.
- El **costo de mantenimiento** es el número más alto que queda a la vista en la pista, y crece cada vez más rápido.
- Si no te alcanzan los créditos en el mantenimiento, hay **quiebra**: se cambian recursos al precio de cambio o se abandonan sectores (se sacan discos) hasta que alcance.

### 4.3 Naves colonia y cambio

- **Naves colonia (3 o 4 según la especie).** Se usan durante tu turno o como reacción: llevan un cubo de tu pista a un planeta de un sector tuyo. Se recuperan en la limpieza.
- **Cambio:** en cualquier momento cambiás N de un recurso por 1 de otro. N depende de la especie y suele ser 3. Con una tecnología mejora.

### 4.4 Pasar primero

El primero que pasa se lleva **2 créditos** y es el **jugador inicial** la ronda siguiente.

---

## 5. Acciones

Cada acción usa un disco. Cuántas veces se hace algo en una acción depende de la especie: por ejemplo, "Investigar: 1".

| Acción | Qué hace | Por acción (base) | Reacción (después de pasar) |
|---|---|---|---|
| **Explorar** | Revela un sector (3.3) | 1 | — |
| **Influir** | Pone o saca discos de sectores, y endereza 2 naves colonia | 2 discos | — |
| **Investigar** | Compra una tecnología del mercado con ciencia | 1 | — |
| **Mejorar** | Cambia piezas en los **planos** de tus naves (diseñador, sección 6) | 2 piezas | 1 pieza |
| **Construir** | Construye naves o estructuras en tus sectores, pagando metal | 2 | 1 |
| **Mover** | Mueve naves tantos sectores como sus motores, por agujeros de gusano | 3 movimientos | 1 |

- **Trabado:** una nave que entra a un sector con enemigos queda trabada. Para salir hay que dejar tantas naves propias como enemigas.
- **Reacciones:** después de pasar, cuando te toca podés hacer una Mejora, Construcción o Movimiento débil (un paso). Cada reacción usa un disco.

---

## 6. Naves y planos

### 6.1 Tipos

| Tipo | Cuántas por jugador | Costo (base) | Ranuras | Notas |
|---|---|---|---|---|
| **Interceptor** | 8 | 3 metal | 4 | Rápido, barato |
| **Crucero** | 4 | 5 | 6 | El caballo de batalla |
| **Acorazado** | 2 | 8 | 8 | Lento y durísimo |
| **Base estelar** | 4 | 3 (con tecnología) | 5 | No se mueve; defensa barata |
| **Orbital** (estructura) | 1 por sector | 4 (con tecnología) | — | Un lugar más de población (ciencia o créditos) |
| **Monolito** (estructura) | 1 por sector | 10 (con tecnología) | — | 3 puntos al final |

Cantidades por jugador y orden de tamaños como el original; los costos son una propuesta nuestra.

### 6.2 Piezas

Cada **plano** tiene ranuras. Cada pieza ocupa una y produce o consume energía. La suma de energía no puede quedar negativa, y toda nave necesita motor salvo la base estelar.

| Pieza | Efecto | Energía |
|---|---|---|
| Cañón de iones | 1 dado **amarillo** (1 daño) | −1 |
| Cañón de plasma (tecnología) | 1 dado **naranja** (2 daños) | −2 |
| Cañón de antimateria (tecnología) | 1 dado **rojo** (4 daños) | −4 |
| Misiles (tecnología) | 2 dados naranja, disparan **una sola vez** antes del combate | 0 |
| Computadora electrónica / de positrones / gluónica | +1 / +2 / +3 para pegar; las dos mejores suman iniciativa | −1 / −2 / −3 |
| Escudo de desvío / de fase | −1 / −2 al tiro enemigo | 0 / −1 |
| Casco / casco mejorado | +1 / +2 de vida | 0 |
| Motor nuclear / de fusión / taquiónico | +1 / +2 / +3 de movimiento e iniciativa | −1 / −2 / −3 |
| Fuente nuclear / de fusión / de punto cero | +3 / +6 / +9 de energía | + |

Arrancás con planos básicos, por ejemplo un interceptor con cañón de iones, motor nuclear y fuente nuclear. El **diseñador de naves** es una pantalla propia: arrastrás piezas a las ranuras, se ve la nave 3D girando y los números se recalculan al instante (energía, iniciativa, daño esperado).

---

## 7. Combate

Así están las reglas en el original; las adoptamos.

1. **Orden:** las batallas van de **mayor a menor número de sector**.
2. **Quién pelea:** si hay más de dos bandos, pelean de a dos, en orden inverso de llegada. El que **controla** el sector siempre defiende y pelea último. Los neutrales siempre defienden.
3. **Iniciativa:** cada tipo de nave tiene iniciativa = bono del plano + motores (+ computadoras, en nuestra versión). Los empates los gana el defensor.
4. **Misiles:** disparan una vez, por iniciativa, antes de todo.
5. **Rondas de combate:** por iniciativa, cada tipo de nave **ataca** o **se retira**. Se repite hasta que un bando queda sin naves o se retiró.
6. **Pegar:**
   - el dado más las computadoras propias, menos los escudos del blanco; con **6 o más** pega;
   - un **6 natural siempre pega** y un **1 natural siempre falla**;
   - el atacante reparte los impactos entre las naves enemigas (en el original con reglas de asignación; nosotros: lo elige el que tira, y los bots optimizan);
   - una nave se destruye cuando el daño **supera** su casco.
7. **Retirada:** solo hacia un sector vecino tuyo, conectado y sin enemigos. Al anunciarla, todavía te pueden pegar una ronda. Si te retirás con todo, perdés la ficha de reputación por participar.
8. **Atacar población:** después de las batallas, las naves que quedan tiran contra los cubos enemigos (escudo 0) y cada impacto destruye uno. Hay una tecnología que los destruye todos sin tirar. Sin población, el sector queda libre para que otro lo tome.
9. **Reputación:** cada participante saca de una bolsa:
   - 1 ficha por participar,
   - +1 por cada interceptor o base destruido,
   - +2 por cada crucero o Guardián,
   - +3 por cada acorazado o por el Núcleo;
   - máximo 5. Se queda **una** en secreto y devuelve el resto.
10. Las estructuras (orbitales y monolitos) no se destruyen; las naves dañadas se reparan al final del combate.

**Cómo se ve:** la cámara baja a una "vista de batalla" del sector. Las naves 3D se alinean por bando, los misiles dejan estela, los láseres y el plasma tienen brillo, los escudos son una burbuja con efecto Fresnel y las explosiones son de partículas. Los dados 3D ruedan en una bandeja holográfica, reusando el motor de dados de La Isla. Hay un botón para **saltear la animación**; si juegan solo bots, va en modo rápido.

---

## 8. Neutrales, descubrimientos, reputación y diplomacia

### 8.1 Antiguos

Naves neutrales en algunos sectores de los anillos I y II: 2 cañones de iones, +1 computadora y 2 de casco, como propuesta. Defienden y nunca se mueven. Destruirlos da reputación y el descubrimiento del sector.

### 8.2 Guardianes

Ocupan los mundos de origen vacíos: 3 cañones de iones, +1 computadora y 3 de casco, como propuesta. Dan buena recompensa.

### 8.3 El Núcleo y su defensa

La defensa del Núcleo es la más fuerte: 4 cañones de iones, +1 computadora y 7 de casco, como propuesta. Conquistarlo da puntos, reputación y su descubrimiento.

### 8.4 Descubrimientos

Al tomar un sector con descubrimiento elegís:

- **quedártelo boca abajo**, que vale **2 puntos**; o
- **usar su efecto**: recursos, una tecnología gratis, una pieza antigua única para un plano, una nave gratis o una mejora de población.

Solo vos sabés qué había: va al **mazo oculto** del modo online.

### 8.5 Reputación

Las fichas valen de 1 a 4 puntos, ocultas hasta el final. Se guardan en una pista de 4 a 5 lugares. Para que el anfitrión no las vea, se usan las cartas tapadas.

### 8.6 Diplomacia y embajadores (4 o más jugadores)

- Dos jugadores vecinos sin naves enemigas entre ellos pueden **intercambiar embajadores**.
- Cada uno pone un cubo de población en el tablero del otro, lo que da producción extra, y vale **1 punto** al final.
- Si después atacás a tu aliado, rompés la relación y te llevás la ficha de **Traidor** (−2 puntos).
- **Los bots negocian alianzas** con la misma lógica de metas que usan para los tratos en La Isla: aceptan si les conviene, y evitan aliarse con quien va ganando.

---

## 9. Tecnología

- **Tres ramas:**
  - **Militar** (armas, escudos, misiles, bases estelares),
  - **Red** (energía, computadoras, motores, comercio, orbitales),
  - **Nano** (casco, robótica, nanomáquinas, terraformar, monolitos, agujeros de gusano).
- El **mercado**: al empezar y en cada limpieza salen tecnologías al azar de la bolsa (azar compartido): 5 con 2 jugadores, 6 con 3, 7 con 4, 8 con 5 y 9 con 6, como el original.
- **Costo:** cada tecnología tiene un costo en ciencia y un mínimo. Cada tecnología que ya tenés en una rama descuenta las siguientes de esa rama.
- **Puntos por rama:** 4 tecnologías → 1 punto, 5 → 2, 6 → 3, 7 → 5, como el original.
- **Tipos:** pieza de nave (se habilita para mejorar), construcción (habilita una nave o estructura), instantánea (efecto una vez) y permanente.

**Lista propuesta (24 tecnologías, 8 por rama; costos a equilibrar).**

**Militar**

| Tecnología | Tipo | Efecto |
|---|---|---|
| Escudos de desvío | Pieza | Escudo −1 |
| Cañón de plasma | Pieza | Dado naranja |
| Misiles de plasma | Pieza | Misiles |
| Base estelar | Construcción | Construir bases |
| Escudos de fase | Pieza | Escudo −2 |
| Cañón de antimateria | Pieza | Dado rojo |
| Bombas de neutrones | Permanente | Destruís toda la población sin tirar |
| Minería avanzada | Permanente | Lugares avanzados de metal |

**Red**

| Tecnología | Tipo | Efecto |
|---|---|---|
| Computadora de positrones | Pieza | +2 para pegar |
| Fuente de fusión | Pieza | +6 energía |
| Economía avanzada | Permanente | Lugares avanzados de créditos |
| Orbital | Construcción | Construir orbitales |
| Motor de fusión | Pieza | Motor +2 |
| Computadora gluónica | Pieza | +3 para pegar |
| Red cuántica | Permanente | +2 discos de influencia |
| Fuente de punto cero | Pieza | +9 energía |

**Nano**

| Tecnología | Tipo | Efecto |
|---|---|---|
| Casco mejorado | Pieza | Casco +2 |
| Laboratorios avanzados | Permanente | Lugares avanzados de ciencia |
| Robótica avanzada | Permanente | +1 disco |
| Generador de agujeros | Permanente | Alcanza un agujero de gusano para conectar |
| Monolito | Construcción | Construir monolitos |
| Metasíntesis | Permanente | Lugares grises con cualquier cubo |
| Nanorrobots | Permanente | +1 en Construir |
| Motor taquiónico | Pieza | Motor +3 |

Más **tecnologías raras** (una sola copia de cada una): son una expansión del menú (sección 11).

---

## 10. Especies (7 propias, inspiradas en las del original)

Cada especie es una ficha de datos: recursos iniciales, tecnologías de arranque, naves colonia, valor de cambio, cuántas veces hace cada acción, bonos de los planos y una regla especial.

| Especie (nombre propio) | Inspirada en | Idea |
|---|---|---|
| **Humanos de la Liga Sol** | Terran | Pareja, ideal para aprender. Hay versiones de los humanos para usar con 6 especies distintas. |
| **Imperio Áureo** | Eridani | Empieza rico en créditos y con tecnologías, pero con **2 discos menos**. Al empezar saca 2 fichas de reputación. |
| **Colectivo Hydria** | Hydran | Científicos: mucha ciencia inicial y laboratorios avanzados; investigan 2 por acción. |
| **Florecientes** (plantas) | Planta | Exploran más y suman 1 punto por sector al final; su población muere sola si hay naves enemigas. Planos con menos ranuras. |
| **Vigías de Draco** | Draco | Al explorar sacan 2 sectores y eligen uno. Conviven con los Antiguos sin pelear y suman puntos por ellos. |
| **Forja Mecánica** | Mechanema | Construyen más barato, mejoran 3 piezas por acción. |
| **Hegemonía Ónix** | Orion | Guerreros: empiezan con un crucero, mejor iniciativa, escudos y bombas. |

Cada especie tiene **su modelo de nave, su color y su "tripulante"** en la mesa (sección 14). Con la expansión de especies se suman 4 más.

---

## 11. Expansiones: menú de opciones

Igual que las mini-expansiones de Comarca: una lista de **interruptores** en la pantalla de inicio, cada uno con su explicación y un "?". Todas son **diseño nuestro**, a partir de lo que se sabe que agregan las expansiones del original:

| Interruptor | Qué agrega (nuestra versión) | Viene de |
|---|---|---|
| **Tecnologías raras** | 6 tecnologías de una sola copia en el mercado, con efectos fuertes: "teletransporte", "nubes de nanos", "cañón de distorsión", "escudo absorbente"… | Rise of the Ancients / Second Dawn (las raras están en la base de la 2.ª ed.) |
| **Portales de salto** | 3 sectores con portal: todos los sectores con portal son vecinos entre sí (cruzan el mapa). Sale un descubrimiento y una tecnología rara | Módulo *Warp Portals* (2.ª ed.) |
| **Desarrollos** | Proyectos grandes que se compran con recursos de varios tipos (puntos o habilidades): "Ascensor orbital", "Red de espionaje", "Arca de colonización" | Rise of the Ancients |
| **Alianzas** (4+ jugadores) | Equipos formales que comparten la victoria (puntaje del equipo / cantidad); traición con castigo | Rise of the Ancients |
| **Mundos antiguos** | Sectores de origen de Antiguos con naves más fuertes y un gran botín | Rise of the Ancients |
| **Anomalías** | Una entidad que se mueve sola por el mapa cada ronda y ataca lo que encuentra | Shadow of the Rift |
| **Distorsión temporal** | Sectores donde las naves ganan iniciativa o pueden "rebobinar" una tirada | Shadow of the Rift |
| **Evolución** | Mejoras de especie que se compran (camino alternativo a la tecnología) | Shadow of the Rift |
| **Supernova** | Una estrella que explota en una ronda al azar y destruye o transforma sectores vecinos | Aparece en las reglas de la 2.ª ed. (sin confirmar el detalle) |
| **Especies extra** | 4 especies nuevas con habilidades raras: nómadas sin mundo de origen, mercaderes, exiliados con naves robadas, místicos | Packs *Seekers* y *Outcasts* (2.ª ed.) y las de Rise of the Ancients |
| **Partida corta** | 6 rondas, mapa reducido | Nuestra |
| **Mapa grande** | Anillo IV para partidas épicas de 5 y 6 | Nuestra |

El original llega hasta 9 jugadores con una expansión. Nosotros nos quedamos en 6, que es lo que usan ustedes y lo que aguantan bien el 3D y la red.

---

## 12. Puntaje final

| Fuente | Puntos |
|---|---|
| Sectores controlados | Su valor (1–4) |
| Fichas de reputación | 1–4 cada una (ocultas hasta el final) |
| Embajadores | 1 cada uno |
| Monolitos | 3 cada uno |
| Descubrimientos guardados boca abajo | 2 cada uno |
| Ramas de tecnología | 4 / 5 / 6 / 7 tecnologías → 1 / 2 / 3 / 5 |
| Bonos de especie | Según cada una |
| Traidor | −2 |
| Desempate | Recursos guardados |

La pantalla final muestra el desglose por jugador, igual que la de La Isla, con una animación: los puntos vuelan desde los sectores a la tabla.

---

## 13. Online, criptografía y partidas largas

Reutilizamos todo lo hecho para La Isla:

- **Azar compartido** para los dados de combate, la bolsa de sectores de cada anillo, la bolsa de tecnologías y la bolsa de reputación. El anfitrión no puede elegir qué sale.
- **Mazo oculto** para lo secreto: el **descubrimiento** que te quedás boca abajo y las **fichas de reputación** (sacás varias, te quedás una sin que nadie sepa cuál).
- **Cartas tapadas / compromisos** para la elección de reputación: se compromete la ficha elegida y se audita al final.
- **Shamir y migración de anfitrión**, auditoría al final y "huella" de la mesa.
- **Partidas largas.** El registro de la partida ya existe y se puede repetir. Se agrega:
  - **"Guardar y salir"**: cada compu guarda el registro, la cadena y lo oculto, cifrado con su propia clave.
  - **"Continuar partida"**: el anfitrión vuelve a abrir la sala con el mismo código; cada uno entra con su nombre y su compu recupera sus secretos. Si falta alguien, juega un bot hasta que vuelva.
  - Partidas **asincrónicas de verdad** ("cada uno juega cuando puede") **necesitan un servidor**. No entran en este plan, pero el diseño las deja listas para después.

---

## 14. Gráficos, entorno e inmersión

### 14.1 El entorno: una estación espacial en vez de la sala medieval

`core/hall.js` hoy es "la sala medieval" (mesa de madera, candelabro, chimenea, personajes). Lo separamos en **entornos** (`core/env/medieval.js`, `core/env/space.js`) con la misma interfaz: mesa, luces, asientos, personajes y manos. Así cada juego elige el suyo.

**Puente de mando o sala de estrategia** de una nave capital:

- **La mesa** es una **mesa holográfica** circular, de metal oscuro con borde de luz (emisivo). El mapa flota como holograma con líneas de rejilla tenues y un leve parpadeo.
- **Ventanales** enormes detrás: un planeta gigante que gira lento (con atmósfera por shader), una nebulosa de colores y un campo de estrellas. De vez en cuando pasa una nave a lo lejos.
- **Iluminación:**
  - luz fría azulada desde arriba;
  - tiras de luz en el piso y las paredes;
  - la luz del holograma tiñe las caras de los personajes;
  - "bloom" suave para todo lo que brilla. El postprocesado ya existe.
- **Personajes** en lugar de nobles medievales: cada jugador tiene un **tripulante** según su especie (humano con traje de vuelo, androide, criatura vegetal, alienígena insectoide, guerrero acorazado). Se arman con las mismas técnicas de geometría que los personajes actuales, o con modelos CC0 low-poly. Tienen animaciones de reposo y reaccionan: festejan, se lamentan, señalan el holograma.
- **Manos** robóticas o de guante que "tocan" el holograma. Al construir, la nave se materializa con un efecto de escaneo de abajo hacia arriba.
- **Sonido:**
  - ambiente de nave (zumbido grave, ventilación, pitidos);
  - música ambient o sintetizada;
  - efectos de láser, explosión, escudo y salto. Hay bancos CC0 (sección 15) y además los sintetizamos con el motor de audio actual (`core/audio.js`), que ya hace los efectos sin archivos.
- **Transición:** al elegir Nébula en el menú, la sala medieval "se apaga" y aparece el puente de mando, con una animación de salto al hiperespacio.

### 14.2 El tablero (holograma)

- **Sectores:** hexágonos de vidrio o holograma con el borde del color del dueño. Adentro, **planetas 3D chiquitos** con textura de superficie y atmósfera (rocoso para metal, océano o hielo para ciencia, gaseoso o dorado para créditos, cristal brillante para los avanzados).
- **Agujeros de gusano:** portales giratorios (anillo con shader de remolino) en los lados del hexágono.
- **Naves:** modelos 3D low-poly con estilo, uno por tipo y especie, coloreados por jugador, flotando con un leve bamboleo y estela de motor. Con muchas naves se usa instanciado.
- **Cubos de población** como luces sobre los planetas; **discos de influencia** como banderas holográficas.
- **Vista libre**: órbita, zoom y movimiento con WASD, igual que La Isla; con la vista en celular adaptada.

### 14.3 Recursos gráficos de acceso libre (licencias a confirmar antes de usar)

| Qué | Recurso | Licencia |
|---|---|---|
| Naves y estación (low-poly) | **Kenney – Space Kit** (más de 150 modelos, glTF) y **Space Station Kit** | **CC0** |
| Naves, mechas, planetas | **Quaternius – Ultimate Space Kit** (más de 90 modelos, glTF) y **LowPoly Spaceships** | El autor lo publica como **CC0**; en Sketchfab figura CC-BY: bajar de quaternius.com |
| Texturas de planetas | **Screaming Brain Studios – Planet Texture Pack** (150 texturas) | **CC0** |
| Texturas de planetas | **vektorDex – Planetary textures 2048×1024** (OpenGameArt) | **CC0** |
| Texturas del sistema solar (Tierra, Júpiter, etc.) | **Solar System Scope** | **CC BY 4.0** (hay que dar crédito) |
| Cielos | **Screaming Brain Studios – skyboxes**; o **nebulosa y estrellas procedurales** por shader (sin archivos, recomendado) | CC0 / propio |
| Metales, paneles, pisos de la estación | **Poly Haven** y **ambientCG** (texturas PBR) | **CC0** |
| Sonidos | Bancos CC0 de OpenGameArt / Kenney (Sci-fi Sounds), más los que sintetizamos | CC0 |

La regla de siempre: se guarda cada recurso en `assets/nebula/` con un `CREDITOS.md` (de dónde salió y su licencia) y se achica a lo que haga falta (texturas de 1K a 2K).

### 14.4 Efectos

- **Shaders propios:**
  - nebulosa (ruido fractal),
  - atmósferas (Fresnel),
  - escudos (burbuja con ondas al recibir impacto),
  - portales (remolino),
  - holograma (líneas de barrido y parpadeo).
- **Partículas:** explosiones, estelas de motor, chispas de impacto.
- **Rendimiento:** calidad adaptable (ya existe `W.adaptQuality`), instanciado de naves, niveles de detalle para planetas y menos partículas en el celular.

---

## 15. Pantallas y experiencia

- **Tablero de especie** (panel 2D sobre el 3D): pistas de población, pista de influencia con el costo de mantenimiento a la vista, recursos guardados, naves colonia, tecnologías por rama y planos de naves.
- **Barra de acciones** con las 6 acciones. Cada una avisa lo que va a costar en mantenimiento ("esta acción sube tu costo de 4 a 5").
- **Diseñador de naves** (sección 6.2).
- **Mercado de tecnologías** como una vidriera holográfica con descuentos marcados.
- **Pronóstico de combate:** antes de mover a un sector con enemigos, muestra la probabilidad de ganar, calculada con el simulador de los bots.
- **Tutorial guiado** para la primera partida: 2 rondas cortas contra un bot fácil, con flechas y explicación de cada fase. La ayuda con "?" en cada parte, como en La Isla.
- **Registro** de la partida y **repetición** al final.
- **Celular:** misma idea de La Isla (barra arriba, panel abajo, toque para marcar y confirmar). El diseñador de naves en pantalla completa.

---

## 16. Bots

- **Fácil:** casi azar con algo de sentido. Explora, coloniza y construye lo que puede.
- **Medio:** reglas de metas, como el nuevo bot de La Isla:
  - **economía:** que el costo de mantenimiento no supere los ingresos, y poblar planetas;
  - **expansión:** explorar hacia los sectores de más valor;
  - **tecnología:** comprar lo que completa su plan y aprovecha descuentos;
  - **flota:** diseñar naves contra lo que tiene el vecino; atacar solo si el **simulador de combate** da más del 65 % de ganar;
  - **diplomacia:** aliarse con vecinos que no van ganando.
- **Ultra:** búsqueda (ISMCTS) sobre **planes de turno**: "explorar hacia X", "construir 2 cruceros", "atacar Y", en vez de jugadas sueltas, porque el árbol de jugadas sueltas es enorme. Usa:
  - el plan del medio como primera opinión,
  - el simulador de combate para evaluar,
  - y piensa en el turno ajeno.
- **Simulador de combate:** resuelve miles de batallas por segundo para estimar probabilidades. Lo usan los bots y el pronóstico de la pantalla.
- **Liga:** `npm run liga -- --game nebula` mide los niveles. Meta: el medio le gana al fácil más del 80 % de las veces y el ultra al medio más del 60 %. También sirve para **equilibrar las especies**: ninguna debería ganar más del 20 % en partidas de 6 bots iguales.

---

## 17. Archivos

```
nebula.html                     la página (como isla.html)
games/nebula/
  index.js                      contrato del juego (newGame, legalActions, applyAction, actors, view, result…)
  rules.js                      reglas puras (sin DOM): rondas, fases, acciones, mantenimiento
  map.js                        cuadrícula hexagonal, anillos, rotación de sectores, conexiones por agujeros
  combat.js                     combate puro + simulador rápido (sin DOM)
  data/sectors.js               los sectores de cada anillo (planetas, agujeros, puntos, extras)
  data/techs.js                 tecnologías (rama, costo, mínimo, tipo, efecto)
  data/parts.js                 piezas de nave
  data/species.js               especies
  data/expansions.js            qué agrega cada interruptor del menú
  bots.js                       determinize, evaluate, policy, metas, planes
  main.js                       pantalla, HUD, red (como games/isla/main.js)
  world.js                      el holograma 3D: sectores, planetas, naves, portales
  battle.js                     la vista de batalla 3D
  designer.js                   el diseñador de naves
  help.js                       reglas y ayuda
core/env/
  medieval.js                   lo que hoy es core/hall.js (sala, mesa, personajes, manos)
  space.js                      el puente de mando
  index.js                      interfaz común
core/fx/                        shaders compartidos: nebulosa, atmósfera, escudo, portal, holograma
assets/nebula/                  modelos y texturas libres (+ CREDITOS.md)
tests/nebula*.test.js           reglas, combate, mapa, mantenimiento, especies, expansiones, red
```

El **contrato de juego** (`tests/contract.test.js`) le corre automáticamente las mismas pruebas que a Comarca y La Isla.

---

## 18. Etapas

**Estado (2026-12-02, al final del día):** etapas 0 a 3, 5 (online: salas, azar compartido, migración del anfitrión, reconexión por nombre, guardar y volver a abrir la sala) y 7 (todas las expansiones del menú) hechas; la 4 avanzada (modelos CC0). Falta: tutorial, sonido propio y el mazo oculto para descubrimientos y reputación en el online (hoy cada compu recibe el estado completo, como La Isla, y la pantalla muestra solo lo propio). Antes, **(2026-12-02, más tarde):** etapas 0 a 3 completas (con reacciones, retirada, embajadores y traición), parte de la 4 (modelos CC0 de Quaternius para naves, neutrales y tripulación animada) y de la 7 (Tecnologías raras y Portales). Falta: online (5), tutorial y el resto de las expansiones. Antes: naves, planos, construir, mejorar, mover, combate, reputación, tecnología, 7 especies, naves 3D por geometría y batallas animadas. Pendiente de la 2: retirada y reacciones después de pasar. Antes: `core/env/space.js` (cubierta espacial con mesa holográfica, nebulosa y estrellas por shader, gigante gaseoso, tripulación) y `games/nebula/` con mapa, explorar, influir, colonizar, economía, quiebra, rondas, puntaje y bots fácil y medio. En la etapa 0 no se movió `core/hall.js` (Comarca y La Isla lo siguen usando igual); `core/env/medieval.js` lo reexporta para los juegos nuevos.


Cada etapa termina con algo jugable, tests y la liga corriendo. Los tiempos son estimados de trabajo efectivo y pueden variar.

| Etapa | Qué incluye | Cuándo está lista |
|---|---|---|
| **0. Entornos** | Separar `core/hall.js` en `core/env/medieval.js`; primer `space.js` con mesa holográfica, ventanal, nebulosa y estrellas procedurales | Comarca y La Isla se ven igual que hoy; una página de prueba muestra el puente de mando |
| **1. Mapa y economía** | Cuadrícula, anillos y pilas por jugadores; explorar con rotación, influir, colonizar; pistas de población e influencia, mantenimiento, cambio y quiebra; 8 rondas; puntaje por sectores | Se juega una partida completa **sin combate** (2 a 6, local), con bots fácil y medio |
| **2. Naves y combate** | Planos, piezas y energía; construir, mejorar y mover (trabado, retiradas); combate completo, ataque a población, reputación; Antiguos, Guardianes y Núcleo; simulador | Partidas completas con combate; tests de cada regla de combate; pronóstico de batalla |
| **3. Tecnología y especies** | Mercado y bolsa, descuentos, las 24 tecnologías, puntos por rama; las 7 especies; descubrimientos | Liga de 6 bots con especies equilibradas (ninguna gana más del 20 %) |
| **4. Gráficos de verdad** | Modelos de naves por especie (CC0), planetas con texturas y atmósfera, portales, efectos de batalla, dados 3D, tripulantes, sonido y música; celular | Se ve "de juego terminado"; corre fluido en una compu común y aceptable en un celular |
| **5. Online** | Salas, azar compartido, mazo oculto para descubrimientos y reputación, Shamir, migración, auditoría; guardar y continuar | Partida de 3 navegadores reales con bots, migración y auditoría bien |
| **6. Diplomacia y ultra** | Embajadores y traición; bots que negocian alianzas; ultra con planes de turno; diseñador de naves pulido; tutorial | El ultra le gana al medio más del 60 %; tutorial completo |
| **7. Expansiones** | Interruptores del menú: tecnologías raras, portales, desarrollos, alianzas, mundos antiguos, anomalías, distorsión temporal, evolución, supernova, especies extra, partida corta y mapa grande | Cada una con su test y su "?"; liga con cada combinación |

Las etapas 0 a 3 son el corazón del juego. Recién con la 4 se ve lindo, pero conviene jugarlo feo antes para saber si es divertido.

---

## 19. Riesgos y decisiones abiertas

- **Es el proyecto más grande hasta ahora:** muchas reglas, el diseñador de naves, el combate y la IA. Por eso va por etapas jugables.
- **Duración:** 8 rondas con 6 personas puede ser larga. La partida corta y "guardar y continuar" lo mitigan.
- **Equilibrio:** con números propios hay que probar mucho. La liga de bots es la herramienta, pero hay que jugarlo con gente.
- **IA en un juego tan abierto:** el medio va a ser bueno rápido; que el ultra sea claramente mejor costó en La Isla y acá puede costar más.
- **Peso de los modelos 3D** en el celular: hay que elegir modelos low-poly e instanciar.
- **Licencias:** confirmar cada recurso en su página de descarga antes de usarlo (Quaternius en especial).
- **Nombre:** ¿Nébula? (o *Confín*, *Hegemonía*, *Vacío*).

---

## 20. Fuentes consultadas

- Reglas de *Eclipse: Second Dawn for the Galaxy* en Dized: [índice](https://rules.dized.com/eclipse-second-dawn-for-the-galaxy/rule/overview/category-overview), [fases de la ronda](https://rules.dized.com/game/dS7ANw3JR-O-HIg-7k5qVA/Ydp_YSmOQaeAeqM9CoFKIw/game-round-overview), [acciones](https://rules.dized.com/game/dS7ANw3JR-O-HIg-7k5qVA/hrIinAtlTe2NX2xVic0M2A/action-phase-overview), [combate](https://rules.dized.com/game/dS7ANw3JR-O-HIg-7k5qVA/o5QSRVT3QmqK_6tGubrTxg/combat-phase-overview), [pegar](https://rules.dized.com/game/dS7ANw3JR-O-HIg-7k5qVA/vB4RCvZxQYiwYR71YglbYA/hitting), [retirada](https://rules.dized.com/game/dS7ANw3JR-O-HIg-7k5qVA/2E-kB9tIRaOZSQgqjk0maQ/retreat), [armado del mapa](https://rules.dized.com/game/dS7ANw3JR-O-HIg-7k5qVA/kiQflaZoQaehrBIVgWap0Q/2-sector-setup), [limpieza](https://rules.dized.com/game/dS7ANw3JR-O-HIg-7k5qVA/-C8KxVgjT_a87sskofXx_g/cleanup-phase), [fin y puntaje](https://rules.dized.com/game/dS7ANw3JR-O-HIg-7k5qVA/4wKy3e_QT52RDwePcesXzw/game-end), [naves](https://rules.dized.com/game/dS7ANw3JR-O-HIg-7k5qVA/8O0JGlcSSgS7bL0ZIaAa6w/ships), [especies](https://rules.dized.com/eclipse-second-dawn-for-the-galaxy/rule/alien-species/category-alien-species), [portales](https://rules.dized.com/game/dS7ANw3JR-O-HIg-7k5qVA/StdgE5rdTcmgynp1Py06NQ/warp-portals), [tecnologías raras](https://rules.dized.com/game/dS7ANw3JR-O-HIg-7k5qVA/FUDV_cx3Sp6WL-FAc-lq7Q/rare-techs)
- [Eclipse en Wikipedia](https://en.wikipedia.org/wiki/Eclipse_(board_game)) (expansiones de la 1.ª edición, jugadores)
- [Shadow of the Rift (Pegasus)](https://pegasus.de/en/Eclipse-Shadow-of-the-Rift-Expansion/LAU00020), [Ship Pack One](https://www.board-game.co.uk/product/ship-pack-1-eclipse-expansion/), [Rise of the Ancients](https://www.nobleknight.com/P/2147483498/Eclipse---Rise-of-the-Ancients-Expansion), [Seekers](https://asmodee.co.uk/products/lau921-eclipse-2nd-dawn-for-the-galaxy-seekers-species-pack), [Outcasts](https://asmodee.co.uk/products/lau922-eclipse-2nd-dawn-for-the-galaxy-outcasts-species-pack)
- Recursos: [Kenney Space Kit](https://kenney.nl/assets/space-kit), [Kenney Space Station Kit](https://kenney-assets.itch.io/space-station-kit), [Quaternius Ultimate Space Kit](https://opengameart.org/content/ultimate-space-kit-by-quaternius), [Quaternius LowPoly Spaceships](https://opengameart.org/content/lowpoly-spaceships-pack), [Screaming Brain Studios – planetas](https://screamingbrainstudios.itch.io/planet-texture-pack-1), [vektorDex – planetas](https://opengameart.org/content/planetary-textures-2048x1024), [Solar System Scope (CC BY 4.0)](https://doc.qt.io/qt-6/qt3d-attribution-solar-system-scope.html), [Poly Haven](https://polyhaven.com), [ambientCG](https://ambientcg.com)
