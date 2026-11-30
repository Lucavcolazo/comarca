# Comarca

Juego de fichas en 3D (Three.js) para 2 a 5 jugadores: primero se arma el río y después ciudades, caminos, ermitas y campos.

## Jugar en tu compu

Hay que servir la carpeta (no abrir el HTML con doble clic):

```bash
python3 -m http.server 8123
```

Y abrir http://localhost:8123

## Jugar online con amigos

1. Alguien abre el juego, elige **Online con amigos**, pone su nombre y toca **Crear sala**.
2. Comparte el código de 5 letras o el link (`?sala=CÓDIGO`).
3. Los demás ponen su nombre y el código, y tocan **Unirse**.
4. Quien creó la sala elige las opciones y toca **Empezar partida**.

La conexión es directa entre navegadores (WebRTC con [PeerJS](https://peerjs.com)). El navegador de quien crea la sala es el que manda: valida las jugadas y reparte el estado. PeerJS usa su servidor público solo para que los navegadores se encuentren.

**Importante:** para que tus amigos entren, el juego tiene que estar publicado en una dirección pública (por ejemplo GitHub Pages, Netlify o Vercel). Con `localhost` solo funciona en tu propia máquina.

Si alguien se desconecta en medio de la partida, puede volver a entrar con el mismo nombre y el mismo código.

## Archivos

- `rules.js`: reglas puras (fichas, río, expansiones, puntuación). Todo el estado es JSON y cambia solo con `applyAction`.
- `main.js`: render 3D, interfaz, tablero vivo y modo online.
- `index.html`: interfaz y estilos.

## Opciones

- **Duración:** completa (todas las fichas), media (50) o corta (30).
- **Mercaderes:** ciudades con miel, lana y sal. Quien cierra la ciudad se lleva la mercancía; al final, +10 por cada mercancía en la que tengas más.
- **Caminos reales:** posadas (camino ×2, 0 si queda sin terminar), mercados (ciudad ×3, 0 si queda sin terminar) y un capataz que cuenta como dos aldeanos.
