<h1 align="center">Seguimiento de entregas en vivo · Faro</h1>

<p align="center">
  Un panel de despacho con el mapa en vivo, la app del repartidor y un enlace público para quien espera el pedido.
  Las posiciones no se pierden aunque el teléfono se quede sin señal.
</p>

<p align="center">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-Fastify%205-0F1A17?logo=nodedotjs&logoColor=white">
  <img alt="Socket.IO" src="https://img.shields.io/badge/Socket.IO-4.8-0F1A17?logo=socketdotio&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-16%20%C2%B7%20pg--boss-336791?logo=postgresql&logoColor=white">
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-16-111111?logo=nextdotjs&logoColor=white">
  <img alt="Expo" src="https://img.shields.io/badge/Expo-SDK%2058-111111?logo=expo&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white">
  <img alt="MIT" src="https://img.shields.io/badge/licencia-MIT-13A06B">
</p>

<p align="center"><b>Español</b> · <a href="#english">English</a></p>

![Panel de despacho con los repartidores del simulador en movimiento](docs/screenshots/panel-live.gif)

## Qué es

«Jacarandá Envíos» es una mensajería inventada de Buenos Aires. El despachante crea los pedidos y los asigna sobre un
mapa en vivo; cada repartidor comparte su ubicación desde la app y lleva el pedido por sus estados; quien lo espera lo
sigue desde un enlace, sin cuenta, y recibe el código que le dicta al repartidor en la puerta.

| | Para quién | Qué hace | Stack |
|---|---|---|---|
| [`api/`](api/) | Los tres clientes | REST bajo `/api/v1`, tiempo real por Socket.IO, colas de trabajo, simulador | Node.js, Fastify 5, Socket.IO 4, Drizzle, pg-boss, PostgreSQL 16 |
| [`web/`](web/) | Despachante y destinatario | **Panel** de despacho y **página pública** de seguimiento | Next.js 16, MapLibre GL, OpenFreeMap, next-intl, Tailwind 4 |
| [`mobile/`](mobile/) | Repartidor | Turno, ubicación, entregas, código de entrega, historial | Expo SDK 58, Expo Router, Redux Toolkit, react-native-maps |
| [`packages/contracts/`](packages/contracts/) | Todos | Esquemas Zod, eventos y códigos de error compartidos | Zod 4 |

La interfaz está en **español** con inglés opcional, en **modo claro u oscuro**, con identidad propia: verde señal
sobre tinta casi negra, Manrope para el texto y JetBrains Mono para códigos y horas.

## Capturas

| Despacho en vivo | Pedido en camino |
|:-:|:-:|
| <img src="docs/screenshots/panel-light.png" width="420"> | <img src="docs/screenshots/order-detail-in-transit.png" width="420"> |
| **Nuevo pedido con candidatos** | **Repartidor sin señal (gris, a los 60 s)** |
| <img src="docs/screenshots/new-order-candidates.png" width="420"> | <img src="docs/screenshots/panel-no-signal.png" width="420"> |

| Seguimiento público | Inglés, oscuro | App: entregas | App: código | App: sin señal |
|:-:|:-:|:-:|:-:|:-:|
| <img src="docs/screenshots/tracking-in-transit.png" width="160"> | <img src="docs/screenshots/tracking-in-transit-english-dark.png" width="160"> | <img src="docs/screenshots/app-deliveries.png" width="160"> | <img src="docs/screenshots/app-delivery-code.png" width="160"> | <img src="docs/screenshots/app-no-signal.png" width="160"> |

Más: [panel oscuro](docs/screenshots/panel-dark.png), [panel en inglés](docs/screenshots/panel-english-dark.png),
[detalle en la app](docs/screenshots/app-order-detail-map.png). Bocetos previos al código: [docs/design](docs/design/).

## Lo que vale la pena mirar

**Tiempo real que sobrevive a un corte**

- **Ninguna posición se pierde ni se duplica.** Cada posición lleva un número de secuencia por repartidor; la app la
  guarda en una cola local antes de enviarla, la reenvía hasta recibir el ack y la base la descarta si ya la tiene
  (`UNIQUE (driver_id, seq)`). Medido: cinco cortes de 10 a 25 s con ocho repartidores, cero huecos y cero filas
  duplicadas ([ADR 0007](docs/decisions/0007-lossless-reconnection-with-sequence-numbers.md)).
- **Al reconectar, primero el estado.** Un socket reconectado es una conexión nueva: pierde sus salas y lo que se
  emitió mientras no estaba. Por eso cada cliente pide `state:sync` en cada conexión y el servidor asigna las salas
  según la identidad, nunca el cliente ([flujo de reconexión](docs/flows.md#5-reconnection-without-loss)).
- **Un socket que miente.** Sin red, Socket.IO puede seguir diciendo «conectado» hasta el próximo ping. La app lo
  detecta por la falta de ack a los 10 s y fuerza la reconexión.
- **Latencia medida** en una PC, hasta el socket del panel: p95 **17 ms** con 8 repartidores y **116 ms** con 50
  ([mediciones](docs/realtime.md)).

**Estados que no se pisan**

- **Una sola tabla de transiciones**, dentro de una transacción con la fila bloqueada; un índice único parcial
  garantiza un solo pedido activo por repartidor aunque dos despachantes asignen a la vez
  ([ADR 0008](docs/decisions/0008-order-state-machine-with-row-locks.md)).
- **Un bloqueo mutuo encontrado midiendo.** El simulador entregaba un pedido mientras el mismo repartidor subía
  posiciones y PostgreSQL abortaba una de las dos. La causa: la clave foránea pedía `KEY SHARE` sobre el pedido que
  la transición tenía con `FOR UPDATE`. Se cambió a `FOR NO KEY UPDATE`: de 1 falla en 2 rondas a 0 en 25.
- **La cola de asignación, también medida.** Con los valores por defecto de pg-boss, 30 pedidos creados con un
  segundo de diferencia esperaban hasta 30 s; con el worker ajustado, p95 de 455 ms.

**El enlace público no filtra nada**

- **Token de 32 bytes**; la base guarda sólo su SHA-256. Un enlace inválido o vencido responde siempre lo mismo.
- **Cada estado muestra lo justo:** antes del retiro no hay mapa; en camino, la posición, la hora estimada «aprox.» y
  el código; terminado, ni posición ni código ([ADR 0009](docs/decisions/0009-public-tracking-link-and-delivery-code.md)).
- **Tres intentos** de código incorrecto bloquean la entrega; queda la salida «no entregado» con motivo.

## Arquitectura

```mermaid
flowchart LR
    APP["mobile/ · app del repartidor<br/>Expo · cola local"] -- "posiciones · Socket.IO" --> API
    PANEL["web/ · panel de despacho<br/>Next.js · MapLibre"] -- "REST · Socket.IO" --> API
    PUB["web/ · seguimiento público"] -- "token · Socket.IO" --> API
    SIM["simulador<br/>rutas OSRM guardadas"] -- "como la app" --> API
    API["api/ · Fastify + Socket.IO<br/>/api/v1"] --> DB[("PostgreSQL 16<br/>seguimiento_entregas")]
    API --> Q["pg-boss<br/>asignación · señal · avisos"]
    Q --> DB
```

Una posición: el teléfono la numera y la guarda → la envía por el socket → la API la inserta sin duplicar, en la misma
transacción que la última posición del repartidor → después del commit la emite a la sala `dispatch` y a la del pedido
→ el panel la dibuja si su número es mayor que el último. Detalle en [arquitectura](docs/architecture.md),
[flujos](docs/flows.md), [API](docs/api.md) y [base de datos](docs/database.md).

## Cómo correrlo

Sin Docker: Node 22 o posterior, PostgreSQL 16 instalado (sin PostGIS) y, para la app, Expo Go en un emulador Android o
un teléfono. Paso a paso en [docs/development.md](docs/development.md).

```bash
npm install
npm run db:init        # cluster propio de PostgreSQL en .pgdata/, puerto 5440; escribe api/.env
npm run migrate
npm run seed           # día de demo de «Jacarandá Envíos»; imprime los enlaces de seguimiento
npm run dev:api        # http://localhost:4100/api/v1/health
npm run dev:web        # http://localhost:3100
npm run simulate       # siete repartidores recorriendo calles reales
npm run dev:mobile     # app del repartidor en Expo Go
```

Usuarios demo: `dispatcher@example.com` y `admin@example.com` en el panel, `driver1@example.com` … `driver8@example.com`
en la app, todos con la contraseña de `SEED_PASSWORD` en `api/.env` (la genera `db:init`).

## Calidad

`npm run check` corre todo en un comando: lint, tipos de los cuatro paquetes, tests y el build del panel.

| Parte | Qué corre | Tests |
|---|---|---|
| `api/` | Vitest contra la base `seguimiento_entregas_test`: transiciones, concurrencia, permisos, enlace público, tiempo real, colas, simulador | 62 |
| `web/` | Vitest: estado en vivo, formulario, página pública por estado, recorrido | 54 |
| `mobile/` | Jest: cola de posiciones, envío, lectura de ubicación, acciones por estado, código | 57 |
| `.claude/hooks/` | Tests del hook de guardia | 24 |

La última corrida completa está en [docs/development.md](docs/development.md#last-full-run). No hay CI alojado:
el chequeo se corre antes de cada push ([ADR 0012](docs/decisions/0012-local-checks-instead-of-hosted-ci.md)).

## Documentación

| | |
|---|---|
| [Arquitectura](docs/architecture.md) | Piezas, el camino de una posición, qué garantiza y qué no |
| [Flujos](docs/flows.md) | Ingreso, asignación, turno, entrega con código, reconexión, sin señal, enlace público, simulador |
| [API](docs/api.md) | Endpoints, eventos de socket, salas, errores y sus códigos |
| [Base de datos](docs/database.md) | Tablas, índices, estados y bloqueos |
| [Tiempo real](docs/realtime.md) | Latencia, cortes y cola de asignación, medidos y con sus límites |
| [Decisiones](docs/decisions/) | 12 ADR: qué se eligió, por qué y qué se descartó |
| [Diseño](docs/design/) · [Referencias](docs/references.md) | Bocetos y los productos públicos que sirvieron de referencia |
| [Desarrollo](docs/development.md) | Instalación, base local, usuarios demo y chequeo |

El repositorio se trabaja con Claude Code: [CLAUDE.md](CLAUDE.md) y [`.claude/`](.claude/) traen las reglas, agentes
por área (API, web, app y un revisor de solo lectura), skills como `simulate` y `measure-latency`, y un hook que
bloquea los archivos `.env`, el cluster local y cualquier base que no sea del proyecto.

Rutas del simulador: datos © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL),
calculadas con [OSRM](https://project-osrm.org/). Mapas: [OpenFreeMap](https://openfreemap.org/) y OpenMapTiles.

## Qué haría distinto en producción

- **Ubicación en segundo plano** con un build propio (Expo Go sólo la permite con la app abierta) y la prueba en
  teléfonos reales, que acá se hizo en un emulador.
- **Socket.IO con adaptador de Redis** para correr más de una instancia de la API; hoy las salas viven en memoria.
- **Hora estimada con ruteo real** en lugar de línea recta por velocidad media, y la medición de latencia con red real
  y el pintado del navegador incluido.
- **Avisos reales** al destinatario (hoy se guardan, no se envían) y límite de intentos también en la conexión por
  enlace público.

## Licencia

[MIT](LICENSE) · Rigoberto Meneses. Todos los datos son ficticios.

---

<a id="english"></a>

<h2 align="center">English</h2>

## What it is

«Jacarandá Envíos» is a fictitious courier in Buenos Aires. The dispatcher creates orders and assigns them on a live
map; each driver shares their location from the app and moves the order through its states; the recipient follows it
from a link, without an account, and gets the code they read out to the driver at the door.

| | For | What it does | Stack |
|---|---|---|---|
| [`api/`](api/) | The three clients | REST under `/api/v1`, real time over Socket.IO, job queues, simulator | Node.js, Fastify 5, Socket.IO 4, Drizzle, pg-boss, PostgreSQL 16 |
| [`web/`](web/) | Dispatcher and recipient | Dispatch **panel** and public **tracking page** | Next.js 16, MapLibre GL, OpenFreeMap, next-intl, Tailwind 4 |
| [`mobile/`](mobile/) | Driver | Shift, location, deliveries, delivery code, history | Expo SDK 58, Expo Router, Redux Toolkit, react-native-maps |
| [`packages/contracts/`](packages/contracts/) | Everyone | Shared Zod schemas, events and error codes | Zod 4 |

The interface is in **Spanish** with optional English, in **light or dark mode**. Screenshots are
[above](#capturas).

## Worth a look

- **No position is lost or stored twice.** Every position carries a per-driver sequence number; the app keeps it in a
  local queue before sending, resends until acknowledged, and the database drops what it already has
  (`UNIQUE (driver_id, seq)`). Measured: five cuts of 10 to 25 s with eight drivers, zero gaps and zero duplicate rows.
- **State first on every reconnection.** A reconnected socket is a new connection that lost its rooms, so every client
  asks `state:sync` on each connect and the server assigns rooms from the identity, never the client.
- **A socket that lies.** Without a network Socket.IO can still report «connected» until the next ping; the app
  notices the missing ack after 10 s and forces a reconnection.
- **Measured latency** on one machine, to the panel's socket: p95 **17 ms** with 8 drivers and **116 ms** with 50
  ([measurements](docs/realtime.md)).
- **Order states that do not collide:** one transition table, a row lock and a partial unique index (one active order
  per driver). Measuring found a deadlock between a delivery and a position upload, caused by the foreign key's
  `KEY SHARE` against `FOR UPDATE`; `FOR NO KEY UPDATE` fixed it (from 1 failure in 2 rounds to 0 in 25).
- **The assignment queue, measured too:** with pg-boss defaults 30 orders a second apart waited up to 30 s; the tuned
  worker assigns each with a p95 of 455 ms.
- **A public link that leaks nothing:** a 32-byte token stored only as SHA-256, the same answer for every invalid or
  expired link, and each state showing only what it should.

## Run it

No Docker: Node 22 or later, PostgreSQL 16 (no PostGIS) and, for the app, Expo Go on an Android emulator or a phone.
The commands are [in the Spanish section](#cómo-correrlo); step by step in [docs/development.md](docs/development.md).

## Quality

`npm run check` runs lint, types of the four packages, the tests (API 62, panel 54, app 57)
and the panel build. There is no hosted CI: the check runs before every push.

## What I would do differently in production

- **Background location** with a custom build (Expo Go only allows it with the app open), tested on real phones;
  here it ran on an emulator.
- **Socket.IO with a Redis adapter** to run more than one API instance; rooms live in memory today.
- **Arrival time from real routing** instead of a straight line at average speed, and latency measured over a real
  network including the browser's paint.
- **Real notices** to the recipient (stored today, not sent) and a rate limit on the public link's socket too.

## License

[MIT](LICENSE) · Rigoberto Meneses. All data is fictitious.
