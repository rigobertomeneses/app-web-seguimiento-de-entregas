# Architecture

## Overview

Faro tracks deliveries live for «Jacarandá Envíos», a fictitious courier. A dispatcher creates orders and assigns them
on a live map, drivers share their position from a phone and move each order through its states, and the recipient
follows the order from a public link without an account. Everything a client sees comes from one API process that
stores positions and order changes in PostgreSQL and pushes them through Socket.IO.

| Folder | What | Stack |
|---|---|---|
| `packages/contracts/` | The contract in code: Zod schemas, Socket.IO event types, room names, error codes and shared constants | TypeScript, Zod 4 |
| `api/` | REST API `/api/v1`, Socket.IO server, background jobs, the simulator (`npm run simulate`) | Node.js, Fastify 5, Socket.IO 4, Drizzle, pg-boss 12 |
| `web/` | The dispatch panel (`/[locale]`, `/[locale]/ingresar`) and the public tracking page (`/[locale]/seguimiento/[token]`) | Next.js 16, React 19, MapLibre GL, next-intl, Tailwind 4 |
| `mobile/` | The driver app | Expo SDK 58, Expo Router, Redux Toolkit, react-native-maps |

The contract is written first in [api.md](api.md) and then in `packages/contracts/src/index.ts`; tables and order
states are in [database.md](database.md); each path a person takes, step by step, is in [flows.md](flows.md).

```mermaid
flowchart LR
  subgraph clients[Clients]
    P["Dispatch panel<br/>Next.js"]
    T["Public tracking page<br/>Next.js, no account"]
    M["Driver app<br/>Expo"]
    S["Simulator<br/>npm run simulate"]
  end
  subgraph api["API process (Fastify 5)"]
    R["REST /api/v1"]
    IO["Socket.IO 4<br/>rooms by identity"]
    B["Bus<br/>the only emitter"]
    W["pg-boss workers<br/>assign-order, driver-heartbeat, notify"]
  end
  DB[("PostgreSQL 16<br/>seguimiento_entregas")]
  TILES["OpenFreeMap tiles"]

  P -- "REST + socket (JWT)" --> R
  P --- IO
  T -- "GET /tracking/{token} + socket (trackingToken)" --> R
  T --- IO
  M -- "REST + socket (JWT)" --> R
  M --- IO
  S -- "same REST and socket as the app" --> R
  S --- IO
  R --> DB
  IO --> DB
  W --> DB
  R -- "after commit" --> B
  IO -- "after commit" --> B
  W -- "after commit" --> B
  B --> IO
  P -. "map tiles" .-> TILES
  T -. "map tiles" .-> TILES
```

pg-boss keeps its jobs in the same database (its own `pgboss` schema), so the whole system needs one PostgreSQL and
nothing else.

## Why each piece

| Piece | Why | Decision |
|---|---|---|
| Fastify and Socket.IO in one Node.js process | One language with the panel and the app; rooms, acknowledgements and reconnection on top of WebSocket; authentication at the handshake | [ADR 0001](decisions/0001-node-fastify-and-socket-io.md) |
| pg-boss on PostgreSQL | Retries, singleton jobs and a cron without a second service | [ADR 0002](decisions/0002-queues-with-pg-boss-on-postgresql.md) |
| Next.js, MapLibre GL and OpenFreeMap | One web app for the panel and the public page; vector maps without an API key | [ADR 0003](decisions/0003-nextjs-maplibre-and-openfreemap.md) |
| PostgreSQL without PostGIS | Distances of a few kilometres in one city; straight-line distance is enough for «nearest» | [ADR 0004](decisions/0004-postgresql-without-postgis.md) |
| Monorepo with a shared Zod package | The API, the panel and the app import the same shapes and event names instead of copying them | [ADR 0005](decisions/0005-monorepo-with-shared-zod-contracts.md) |
| Driver app in Expo Go, foreground location | Runs on a phone without a native build; background location is not available there | [ADR 0006](decisions/0006-driver-app-in-expo-go-foreground-location.md) |
| Numbered positions and `state:sync` | A reconnected socket loses its rooms and the events it missed; numbers make resending safe | [ADR 0007](decisions/0007-lossless-reconnection-with-sequence-numbers.md) |
| One transition table and row locks | Order states cannot be skipped and two dispatchers cannot give one driver two orders | [ADR 0008](decisions/0008-order-state-machine-with-row-locks.md) |
| Unguessable public link and a delivery code | The recipient follows the order without an account; the code proves the driver was at the door | [ADR 0009](decisions/0009-public-tracking-link-and-delivery-code.md) |
| ETA as an approximation | No routing engine or traffic data; the screens say «aprox.» | [ADR 0010](decisions/0010-eta-as-an-approximation.md) |
| Simulator routes precomputed with OSRM | Drivers on real streets, offline and repeatable | [ADR 0011](decisions/0011-simulator-routes-precomputed-with-osrm.md) |
| Local checks | `npm run check` instead of a hosted pipeline | [ADR 0012](decisions/0012-local-checks-instead-of-hosted-ci.md) |

## The API

`api/src/server.ts` reads the configuration, opens the database pool, starts pg-boss and its workers (unless
`JOBS_ENABLED=false`) and calls `buildApp` (`api/src/app.ts`), which registers CORS, rate limiting, JWT, the routes
under `/api/v1` and the Socket.IO server on the same HTTP server. Every module receives one `Ctx`
(`api/src/context.ts`: configuration, database, `Bus`, pg-boss or `null`, clock), so tests build their own with a test
database and a fixed clock.

| Folder (`api/src/`) | What |
|---|---|
| `config.ts` | Environment parsed with Zod. `assertDatabaseName` refuses any database whose name is not `seguimiento_entregas` or `seguimiento_entregas_<suffix>`; `db/client.ts` calls it again before opening the pool |
| `auth/` | `POST /auth/login` (rate limited: 5 per minute per IP and email), `GET /auth/me`, `requireRole` (an `admin` passes wherever a `dispatcher` does) |
| `orders/` | `states.ts` is the transition table; `service.ts` is the only code that writes `orders.status`; `routes.ts` parses, checks the role and shapes the answer; `tracking-view.ts` builds what the public page may see; `eta.ts` the estimate |
| `locations/` | Shift (`POST /me/shift`) and positions: `ingestPositions`, used by the socket event and by its REST fallback `POST /me/positions` |
| `tracking/tokens.ts` | Public links: 32 random bytes, only the SHA-256 is stored |
| `realtime/` | `server.ts` (handshake and rooms), `handlers.ts` (client events, every one answers its ack), `bus.ts` (every emit to clients) |
| `jobs/` | Queue settings and workers; each handler is a plain function over `Ctx`, so tests call it without a queue |
| `simulator/` | `npm run simulate`: drivers that log in and drive through the real API ([flows §8](flows.md#8-simulator)) |
| `http/` | The error shape `{ message, code, errors? }` and `GET /health` (database and queue status) |

### Background jobs

| Queue | Started by | What it does | Settings (`jobs/queues.ts`) |
|---|---|---|---|
| `assign-order` | `POST /orders` with automatic assignment, `POST /orders/{id}/auto-assign` | Takes the nearest eligible driver (straight line); on a lost race tries the next one; with nobody left the order stays `created` and `dispatch` gets `assignment:failed` | `exclusive` policy with the order id as singleton key: two clicks, one search. 3 retries |
| `driver-heartbeat` | Cron every 15 s | On-shift drivers silent for more than 60 s go `offline`; rows locked by a position batch are skipped, never waited for | `stately`, no retries (the next tick is the retry) |
| `notify` | Every change to `assigned`, `in_transit`, `delivered` or `failed` | Writes one simulated notice in `notifications` with the order code and status, never the link. Nothing is sent | 5 retries; idempotent per order, status and time |

## The path of a position

From the phone's GPS to the marker on the panel and on the public page. The simulator follows the same path with
one position per second instead of three.

```mermaid
sequenceDiagram
  participant G as GPS (app)
  participant O as Outbox (AsyncStorage)
  participant A as API (Socket.IO handler)
  participant D as PostgreSQL
  participant B as Bus
  participant P as Panel (dispatch)
  participant T as Tracking page (order:{id})
  G->>O: reading every 3 s, next seq
  O->>A: driver:positions [oldest first, up to 500]
  A->>D: tx: lock driver, insert ON CONFLICT (driver_id, seq) DO NOTHING, update last_*
  D-->>A: commit
  A->>B: driverMoved(newest), driverStatus if it came back
  B-->>P: driver:moved (with driverId)
  B-->>T: driver:moved (without driverId), only while picked_up or in_transit
  A-->>O: ack { accepted, duplicates, lastSeq }
  O->>O: delete up to lastSeq
```

1. **Reading.** `mobile/src/core/positions/tracker.ts` watches the GPS while the app is open and the driver is on
   shift, and samples it every `POSITION_INTERVAL_MS` (3 s), so a driver standing still still sends positions.
2. **Outbox.** `outbox.ts` gives each reading the next `seq` and appends it; `outboxStore.ts` writes the counter and
   the queue together in AsyncStorage, one pair of keys per driver. The queue is capped at `OUTBOX_LIMIT` (2 000);
   past it the oldest are dropped.
3. **Sending.** `sender.ts` sends the oldest positions first, one batch at a time, up to `MAX_POSITIONS_PER_BATCH`
   (500). `realtime/realtime.ts` sends through the socket only once it is connected **and** has answered `state:sync`;
   if the socket has been down for 15 s it uses `POST /me/positions` instead. A batch without an ack in 10 s on a
   socket that still looks connected closes the transport, so the reconnection starts now and not at the next ping.
4. **Storing.** `api/src/realtime/handlers.ts` accepts `driver:positions` only from a driver socket and validates it
   with `PositionsBatch`. `ingestPositions` (`api/src/locations/service.ts`) runs one transaction: it locks the driver
   row, refuses a driver off shift (`driver_off_shift`), links the positions to the active order only while it is
   `picked_up` or `in_transit`, inserts into `driver_locations` with `ON CONFLICT (driver_id, seq) DO NOTHING`, moves
   the driver's `last_*` columns only when the batch is newer than `last_seq`, and brings an `offline` driver back to
   `available` or `busy`.
5. **Broadcasting.** After the commit, `Bus.driverMoved` sends **only the newest position of the batch**, and only if
   its `seq` is newer than `last_broadcast_seq`: a late batch fills the route in the database but never moves the
   marker backwards.
6. **Acknowledging.** The ack carries `accepted`, `duplicates` and `lastSeq`; the app deletes from the outbox only what
   it confirmed. A batch the API can never accept (`driver_off_shift`, `validation_failed`) is dropped and counted,
   so it cannot block the queue.
7. **Drawing.** The panel's reducer (`web/src/features/live/state.ts`) ignores a `driver:moved` whose `seq` is not
   newer than the last one applied, and records `now − recordedAt` for the latency p95 shown in the header
   (`latency.ts`). The tracking page (`web/src/features/orders/tracking.ts`) ignores a position older than the one it
   shows and any position once the order is no longer on its way. The order detail draws the travelled route from
   `driver_locations` (`GET /orders/{id}`), which includes the positions that arrived late in one batch.

## Rooms and who receives what

The server decides the rooms from the verified identity on **every** connection (`api/src/realtime/server.ts`): a
reconnected socket has a new id and none of its old rooms, so nothing depends on the client re-joining. Room names
come from `rooms` in `@faro/contracts`.

| Room | Who is in it | How | Receives |
|---|---|---|---|
| `dispatch` | Sockets with a JWT of role `admin` or `dispatcher` | On connection | `driver:moved` (with `driverId`), `driver:status`, `order:updated`, `assignment:failed` |
| `driver:{id}` | The driver's own socket (JWT of role `driver`) | On connection | `order:updated`, `order:assigned`, `order:unassigned` for that driver's orders |
| `order:{id}` | A tracking page (`auth: { trackingToken }`); a staff socket that sent `order:watch` | On connection; `order:watch` / `order:unwatch` | `tracking:updated` on every state change; `driver:moved` **without** `driverId` while the order is on its way, never to sockets that are also in `dispatch` |

Every client asks `state:sync` on every `connect` and replaces its state with the answer: staff get drivers and open
orders, a driver gets their own driver, open orders and `lastSeq`, a tracking page gets the `TrackingView`. Every
client event answers through its ack, also on failure (`{ ok: false, code }`), so no client waits on a silent server.

## Order changes

Every status change goes through `api/src/orders/service.ts`: one transaction locks the order (`FOR NO KEY UPDATE`,
which does not deadlock with a position batch holding the driver row), checks the transition and the actor against
`states.ts`, locks the driver when it is taken or released, writes the order, its `order_events` row and, for a final
state, the link's expiry (24 h). The partial unique index `orders_one_active_per_driver` is the last line of defence if
two assignments ever race past the locks. Only after the commit does `publish` call the `Bus` and queue the notice.
States, actors and the table: [database § Order states](database.md#order-states).

## The panel and the tracking page

- **Routing and language.** `web/src/proxy.ts` (next-intl) puts every page under `/es` or `/en`; Spanish is the
  default. Texts live in `web/messages/{es,en}.json`.
- **Session.** The token is kept in `sessionStorage` (`web/src/lib/session.ts`) and read from JavaScript because the
  socket handshake needs it. A `401` on a REST call or `unauthenticated` on the handshake ends the session.
- **Live state.** `features/live/` is a pure reducer fed by `useLiveDispatch`; while the socket is down the last data
  stays on screen marked stale and the header says «Reconectando…».
- **Order detail.** It opens its own staff socket (`features/orders/useOrderWatch.ts`), sends `order:watch` on every
  connect and reloads the detail on `tracking:updated`, and every 30 s while the parcel is on its way so the ETA moves.
- **Tracking page.** `features/orders/TrackingScreen.tsx` reads `GET /tracking/{token}`, then connects with the
  tracking token, asks `state:sync` on every connect and every 30 s, and applies `tracking:updated` and `driver:moved`.
  What each state shows is decided in `tracking.ts` from the status, so a late position or code is still not drawn
  in a final state.
- **Maps.** MapLibre GL with OpenFreeMap styles (`positron` light, `dark` dark), no key (`web/src/lib/config.ts`).

## The driver app

`mobile/src/core/` holds the base every screen uses; `mobile/app/` (Expo Router) and `mobile/src/features/` hold the
screens.

| Folder (`mobile/src/core/`) | What |
|---|---|
| `positions/` | The outbox (pure functions), its AsyncStorage store, the batch sender and the location tracker |
| `realtime/` | The Socket.IO client: `state:sync` on every connect, positions through the socket or the REST fallback |
| `api/` | The REST client: base URL from `EXPO_PUBLIC_API_URL` (default: the development machine on port 4100), 10 s timeout, errors by `code` |
| `storage/` | The session in `expo-secure-store`; preferences and the outbox in AsyncStorage |
| `store/` | Redux Toolkit slices: session, driver, connection, shift, day, preferences |
| `permissions/` | Location permission context and the explanation shown before the system dialog |
| `runtime.ts` | Wires the pieces that live outside React (session, socket, outbox, tracker); screens call it and read Redux |
| `i18n/`, `theme/`, `ui/` | Spanish and English texts, light and dark tokens, shared components |

Only drivers can sign in to the app: any other role is refused at login. The screens (tabs for the day's deliveries, the
history and the profile, and an order's detail with its actions) are built on this base; how each step behaves is in [flows §3 and §4](flows.md#3-shift-and-positions).

## What it guarantees

- **A position is stored once.** `(driver_id, seq)` is unique; resending a batch whose ack was lost turns into
  `duplicates` and changes nothing.
- **The marker never moves backwards**, on the server (`last_broadcast_seq`) and on both screens (seq on the panel,
  `recordedAt` on the tracking page).
- **Nothing reaches a client before its transaction commits.** The `Bus` is called after the commit; a rolled-back
  change is never broadcast.
- **Order states follow the table**, with the order locked, and one driver never has two active orders.
- **Rooms come from the verified identity**, not from the client, on every connection. A tracking socket can only be
  in its own order's room and never receives a `driverId`.
- **The public page shows only what its state allows:** the driver's short name from `assigned` to `in_transit`,
  position and delivery code only in `picked_up` and `in_transit`, nothing of either once the order is finished.
  Malformed, unknown and expired links get the same `404 tracking_not_found`.
- **Only `seguimiento_entregas*` databases** are opened, whatever the configuration says.

## What it does not guarantee

- **Events emitted while a client was disconnected.** They are lost; the client recovers by asking `state:sync`
  ([ADR 0001](decisions/0001-node-fastify-and-socket-io.md), [ADR 0007](decisions/0007-lossless-reconnection-with-sequence-numbers.md)).
- **Positions while the app is in the background or closed.** Location is read only in the foreground
  ([ADR 0006](decisions/0006-driver-app-in-expo-go-foreground-location.md)).
- **Every position of a very long cut.** Past 2 000 queued positions the oldest are dropped; a reinstall followed by
  a shift started offline can reuse numbers that are then discarded as duplicates ([flows §5](flows.md#5-reconnection-without-loss)).
- **That only the recipient opens the link.** Whoever has it sees the position and the code while the order is on its
  way ([ADR 0009](decisions/0009-public-tracking-link-and-delivery-code.md)).
- **An exact ETA.** It is straight-line distance × 1.3 divided by an average speed per vehicle, computed when the order
  is read, without traffic ([ADR 0010](decisions/0010-eta-as-an-approximation.md)).
- **An exact latency figure on the panel.** The p95 compares the phone's `recordedAt` with the browser's clock; clock
  skew between devices shifts it (negative samples are dropped).
- **A driver marked offline at exactly 60 s.** The heartbeat runs every 15 s, so it happens between 60 and about 75 s
  of silence.
- **Real notifications.** `notify` only writes a row.

**Measured** on one machine ([realtime.md](realtime.md), with its conditions and limits): from a position's
`recordedAt` to the dispatch socket, p50 12 ms and p95 17 ms with 8 drivers, p50 37 ms and p95 116 ms with 50, one
position per second each; five network cuts with no position lost or stored twice; the automatic assignment queue
takes about one order every two seconds. The browser's paint is not included. The reconnection without loss was
also measured on an Android emulator ([flows §5](flows.md#5-reconnection-without-loss)).

## Known limits

- **One API process.** Rooms and the `Bus` live in memory; a second instance would need a Socket.IO adapter
  ([ADR 0001](decisions/0001-node-fastify-and-socket-io.md)).
- **WebSocket only.** The three clients connect with `transports: ['websocket']`, so a network that blocks WebSocket
  gets no real time (there is no long-polling fallback).
- **An open socket outlives its token.** The JWT (60 minutes by default) is checked at the handshake and at every
  reconnection, not while a connection stays open.
- **Rate limits cover `POST /auth/login` and `GET /tracking/{token}`,** not the Socket.IO handshake with a tracking
  token; guessing a 256-bit token stays impractical, but the handshake is not throttled.
- **`driver_locations` grows without a retention job**, about one row per driver every 3 s on shift
  ([ADR 0004](decisions/0004-postgresql-without-postgis.md)).
- **The API listens on `127.0.0.1` by default** (`HOST`): the Android emulator reaches it, a phone on the local network
  needs `HOST` and `EXPO_PUBLIC_API_URL` changed.
- **The order detail opens a second socket** next to the dispatch screen's, because the dispatch socket is not
  reachable from the detail.
- **No deployment.** It runs locally against its own PostgreSQL cluster ([development](development.md)).
