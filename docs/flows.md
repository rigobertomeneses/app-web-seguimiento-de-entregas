# Flows

Each flow names the requirement it covers (RQ-n), who acts, and what is stored and broadcast. Shapes and error codes:
[API contract](api.md). Tables and states: [database](database.md).

## 1. Log in and connect

1. Panel or app: `POST /auth/login` → `{ accessToken, expiresAt, user }`. The app keeps the token in the device's
   secure storage (`expo-secure-store`); the panel in `sessionStorage`, gone when the tab closes. The panel needs the
   token in JavaScript for the socket handshake, so an XSS could read it: the panel renders no HTML that comes from
   users, and the token lives 60 minutes.
2. The client opens Socket.IO with `auth: { token }`. The server checks the JWT, joins `dispatch` or `driver:{id}`,
   and the client calls `state:sync`.
3. Wrong password or unknown email: 401 `invalid_credentials`, same message for both. Expired token on any call or on
   the handshake: the client clears it and goes back to login.

## 2. Create and assign an order — RQ-2, RQ-6

```mermaid
sequenceDiagram
  participant P as Panel
  participant A as API
  participant Q as pg-boss
  participant D as Driver app
  P->>A: POST /orders (assignment.mode = auto)
  A->>A: insert order (created), event, tracking token
  A-->>P: 201 Order + trackingUrl
  A->>Q: send assign-order {orderId}
  Q->>A: worker: candidates (on shift, available, seen < 60 s), nearest first
  A->>A: tx: lock order + driver, created → assigned
  A-->>P: order:updated (dispatch)
  A-->>D: order:assigned (driver:{id})
```

- **Manual:** `POST /orders/{id}/assign` runs the same transaction as the job. The driver must be on shift,
  `available` and seen in the last 60 s; otherwise 409 `driver_not_available` with the reason.
- **Automatic:** the `assign-order` job takes the nearest eligible driver (straight-line distance to the destination).
  If the transaction loses a race (the driver was taken meanwhile), it tries the next candidate. With nobody left:
  the order stays `created` and `dispatch` gets `assignment:failed`. The job runs with a singleton key per order, so
  two clicks do not start two searches.
- **Concurrency:** two dispatchers assigning the same driver at the same time: both lock the driver row; the second
  sees `busy` and gets 409. If a code path ever skipped the lock, the partial unique index on `orders(driver_id)` for
  active states still rejects the second insert. T5 tests it with two parallel requests.
- **Unassign:** `assigned → created`, the driver goes back to `available` and gets `order:unassigned`.
- **Timeline and notices:** a search that finds nobody adds `assignment_failed` to the order's timeline. Assigned, in
  transit, delivered and failed each queue a **simulated** notice (`notify`): a row in `notifications` with the order
  code and the state, never the link; nothing is sent.

## 3. Shift and positions — RQ-1, RQ-3

1. The driver taps «Iniciar turno»: the app asks for foreground location permission (once), then
   `POST /me/shift { onShift: true }`. Denied permission: the shift does not start and the app explains how to enable it.
2. While the app is open and on shift, it reads the location every 3 s, gives each reading the next `seq` (kept in
   AsyncStorage, never reused), puts it in the outbox, and sends the outbox with `driver:positions`.
3. The API inserts each position with `ON CONFLICT (driver_id, seq) DO NOTHING`, updates the driver's `last_*`
   columns when `seq` is newer, and broadcasts `driver:moved` to `dispatch` and, when the driver has an order in
   `picked_up` or `in_transit`, to that order's tracking room.
4. The app deletes from the outbox only the positions the ack confirmed (`lastSeq`).
5. «Terminar turno» with no active order: `onShift: false`, status `offline`, positions stop.

**Does not cover:** background location. With the app in the background or the screen locked, positions stop until
it comes back (decision D-18; Expo Go does not allow background location).

## 4. Pick up, deliver with code, or fail — RQ-3, RQ-6

1. `assigned → picked_up` (driver taps «Retiré el pedido»): the tracking page starts showing the map and the driver's
   short name.
2. `picked_up → in_transit` («Salgo a entregar»): the ETA starts counting down.
3. At the door, the recipient reads the 4-digit code from their tracking page; the driver types it.
   `POST /orders/{id}/deliver { code }`:
   - right code: `delivered`, driver back to `available`, everyone gets `order:updated` / `tracking:updated`;
   - wrong code: 422 `invalid_delivery_code` with `attemptsLeft`; after the third, 409 `delivery_code_locked`, and the
     order can only be failed or handled by dispatch.
4. «No pude entregar» with a reason (nobody home, wrong address, other): `failed`, driver back to `available`.

State changes need a connected and synced socket: offline, the buttons are disabled and the app says why;
«Navigate» (the phone's maps app) still works. The failure reason travels as text in the driver's language, plus the
optional detail («Other» requires it, up to 200 characters). Times and «today» are shown in Buenos Aires time whatever
the phone's zone, because the API reads `date` as a day there.

**Measured** on an Android emulator: one order went through every state with a wrong code first (`delivery_attempts`
1), one was failed with its reason, and one locked after three wrong codes and stayed `in_transit`; each step left its
event in `order_events`.

## 5. Reconnection without loss — RQ-5

```mermaid
sequenceDiagram
  participant D as Driver app
  participant A as API
  Note over D: network down 30 s: positions 41..50 queue in the outbox
  D-->>A: (socket reconnects with a new id)
  A->>A: join driver:{id} again
  D->>A: state:sync
  A-->>D: { driver, orders, lastSeq: 40 }
  D->>A: driver:positions [41..50]
  A-->>D: ack { accepted: 10, duplicates: 0, lastSeq: 50 }
  A-->>A: broadcast only seq 50 as the marker; the panel draws 41..50 as route when it reloads the detail
```

- **Measured in the F0 spike** (Socket.IO 4.8, Fastify 5): a reconnected socket gets a new id, loses its rooms and
  does not receive what was emitted while it was away. That is why every client calls `state:sync` on every
  `connect`, and why the server joins rooms on connection instead of trusting the client.
- **Resending is safe:** if the ack was lost and the app sends 41..50 again, the unique `(driver_id, seq)` turns them
  into `duplicates: 10` and nothing changes.
- **How the app detects a cut:** a socket can still report «connected» after the network is gone, until the next
  ping. If a batch gets no ack in 10 s the app forces a reconnection, so the queue waits seconds, not minutes. If the
  socket stays down more than 15 s the app sends the queue over `POST /me/positions` instead.
- **Outbox on the phone:** stored per driver in AsyncStorage, the counter and the queue written together, so a failed
  write does not consume a number. On each `state:sync` the counter jumps to `lastSeq + 1` if it fell behind.
  A batch the API refuses (`driver_off_shift`, `validation_failed`) is dropped and counted, so it cannot block the
  queue. **Measured** on an Android emulator (Expo Go, SDK 58): network cut about 34 s, positions 110–121 queued and
  stored in one batch a second after the network came back, `seq` 1–148 with no gaps or duplicates in the database.
- **Panel and tracking page** replace their state with the `state:sync` answer; while disconnected they show
  «Reconectando…» and keep the last known positions in gray.
- **Does not cover:** positions taken while the app was closed (it does not read location then), an outbox that
  grows past 2 000 positions (the oldest are dropped and the app logs it), or a reinstall followed by a shift started
  offline before the first `state:sync`: those numbers can collide with stored ones and be discarded as duplicates.

## 6. Driver without signal — RQ-7

- The `driver-heartbeat` job runs every 15 s: a driver on shift with `last_seen_at` older than 60 s goes to `offline`,
  `dispatch` gets `driver:status`, and the panel draws them gray and dashed. An active order stays assigned; the
  dispatcher decides whether to wait or reassign (after failing it with a reason).
- A position or a reconnection brings them back to `available` or `busy`.
- Offline drivers are never candidates for automatic or manual assignment.

## 7. Public tracking link — RQ-4

1. On creation the API generates the token and returns the link once to the dispatcher (`trackingUrl`). The simulated
   notification stores the template and the order code, not the link.
2. The recipient opens `/seguimiento/{token}`: the page calls `GET /tracking/{token}` and connects with
   `auth: { trackingToken }`, which joins `order:{id}` only.
3. What the page shows depends on the state: before pickup, state and time window, no map; picked up or in transit,
   map with the driver's position, ETA and the delivery code; delivered, cancelled or failed, the final state without
   position or code.
4. Unknown, malformed or expired token: «El enlace no es válido o ya venció», always the same answer and status, with rate
   limiting, so the page cannot be used to probe for orders.

**Does not guarantee:** that only the recipient opens the link. Whoever has it sees the code and the position while
the order is on its way (D-21). That is the limit of a link without an account, and it is written in the README.
- **ETA refresh:** the API computes the ETA when the order is read and has no event per position, so the order detail
  reloads every 30 s while the parcel is on its way and the tracking page asks `state:sync` every 30 s; the marker
  itself moves with every `driver:moved`. The page decides what to draw from the status as well, so a position or a
  code that arrived in a final state is still not shown.

## 8. Simulator — RQ-8, RQ-9

`npm run simulate` logs in as the seed drivers, starts their shifts and sends a position every second along routes
precomputed with OSRM and stored in `api/data/routes/routes.json` ([ADR 0011](decisions/0011-simulator-routes-precomputed-with-osrm.md)).
It moves its orders through the real API: picks up when it leaves, starts, and delivers with the right code near the
destination (it reads the code from the database: it is a development tool). It uses the same socket events and `seq`
numbering as the app; nothing in the API knows it is not a phone. While its network is cut it changes no order state,
like the app.

| Variable | Effect |
|---|---|
| `SIM_SPEED` | Multiplies the vehicle speed (default 1) |
| `SIM_DROP=driverKey:seconds@start` | Cuts that driver's socket for that long; positions queue and arrive in one batch |
| `SIM_DURATION_S` | Stops the run after that many seconds |
| `SIM_DRIVERS` | Only those drivers (comma-separated keys) |
| `SIM_LATENCY_LOG` | Writes a CSV with `seq`, `recordedAt`, `sentAt` and `ackAt` |
| `SIM_API_URL` | API base URL (default `http://localhost:4100`) |

Ctrl+C ends the shifts of drivers without an active order and closes the sockets.

## Coverage

| RQ | Flows |
|---|---|
| RQ-1 Live map | 3, 5 |
| RQ-2 Create and assign | 2 |
| RQ-3 Driver states and location | 3, 4 |
| RQ-4 Public link without leaks | 7 |
| RQ-5 Reconnection without loss | 5 |
| RQ-6 Valid transitions and concurrency | 2, 4, [states](database.md#order-states) |
| RQ-7 No signal after 60 s | 6 |
| RQ-8 Simulator | 8 |
| RQ-9 Latency measured | 8 (measured in F6) |
| RQ-10 Spanish/English, light/dark | Every screen of the sketches; not a flow |
| RQ-11 Docs and README | Not a flow (F7) |
