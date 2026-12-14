# API contract

Base path `/api/v1`. JSON in and out (UTF-8). Real-time traffic goes through Socket.IO on the same server
(`/socket.io`). This file is the contract the API, the dispatch panel, the public tracking page and the driver app
share: change it first, then `packages/contracts` (Zod schemas), then the code.

## Conventions

| Topic | Rule |
|---|---|
| Auth | `Authorization: Bearer <jwt>`. Access token valid 60 min (`JWT_ACCESS_MINUTES`). No refresh token: panel and app ask for login again on 401 |
| Roles | `admin` (everything a dispatcher does, plus users) · `dispatcher` (orders, assignment, every driver) · `driver` (own shift, own orders, own positions). The public tracking page has no account: it uses a tracking token |
| Errors | Always `{ "message": string, "code": string }`, plus `errors` (field → messages) on 422 and `details` when a code says so. `message` follows `Accept-Language` (`es` default, `en`); clients translate the `code`, never the message |
| Ids | Numbers. Orders also have a human code (`JE-1042`), unique, shown in every client |
| Dates | ISO 8601 UTC (`2026-12-14T17:12:00Z`); clients show local time (`America/Argentina/Buenos_Aires`) |
| Coordinates | `lat`, `lng` as decimal degrees (WGS 84), 6 decimals |
| Distances | Metres (`distanceM`), straight line (haversine) unless a field says otherwise ([ADR 0004](decisions/0004-postgresql-without-postgis.md)) |
| Pagination | `?page=1&pageSize=20` (max 100) → `{ "items": [...], "page", "pageSize", "total" }` |
| Bodies | JSON. A `POST` without a body (pickup, start, unassign…) may omit the body or send `{}`; an empty body with `Content-Type: application/json` is read as `{}` |
| Validation | Every body and every Socket.IO payload is parsed with the Zod schema of `packages/contracts`; a failure is 422 `validation_failed` (REST) or an ack `{ ok: false, code: "validation_failed" }` (socket) |

### Error codes

| HTTP | `code` | When |
|---|---|---|
| 400 | `bad_request` | Malformed JSON |
| 401 | `unauthenticated` | No token, invalid or expired token (REST and socket handshake) |
| 401 | `invalid_credentials` | `POST /auth/login` with an unknown email or a wrong password (same answer for both) |
| 403 | `forbidden` | Role not allowed, or an order that belongs to another driver |
| 404 | `not_found` | Entity does not exist |
| 404 | `tracking_not_found` | Unknown, malformed or expired tracking token (same answer for all three: the page never reveals whether an order exists) |
| 409 | `invalid_transition` | The order is not in a state that allows the action. `details: { "status": "<current>" }` |
| 409 | `driver_not_available` | Manual assignment to a driver who is off shift, offline or already has an active order. `details: { "reason": "off_shift" \| "offline" \| "busy" }` |
| 409 | `driver_off_shift` | A driver action that needs an active shift (positions, accepting work) |
| 409 | `delivery_code_locked` | Three wrong delivery codes: the order can only be marked `failed` or handled by dispatch |
| 422 | `validation_failed` | Body or query does not match the schema (`errors` lists the fields) |
| 422 | `invalid_delivery_code` | Wrong code. `details: { "attemptsLeft": 2 }` |
| 429 | `rate_limited` | Login: 5 attempts per minute per IP and email. Tracking: 60 requests per minute per IP |
| 500 | `internal_error` | Unexpected; the message never includes a stack trace or SQL |
| 503 | `service_unavailable` | Database or queue not reachable; clients show «Retry» |

## Endpoints

| Method | Path | Role | What |
|---|---|---|---|
| `POST` | `/auth/login` | — | `{ email, password }` → `{ accessToken, expiresAt, user }` |
| `GET` | `/auth/me` | any | Current user (and `driver` when the role is `driver`) |
| `GET` | `/health` | — | `{ status: "ok", db: "ok", queue: "ok" }`; 503 if one is down |
| `GET` | `/drivers` | dispatcher | Every driver with status, last position and active order |
| `POST` | `/me/shift` | driver | `{ onShift: boolean }` → `Driver`. Ending a shift with an active order: 409 `invalid_transition` |
| `POST` | `/me/positions` | driver | REST fallback of `driver:positions` (same body, same answer, same use case) |
| `GET` | `/orders` | dispatcher, driver | `?status=created,assigned&date=2026-12-14&page=…`. A driver only gets own orders |
| `POST` | `/orders` | dispatcher | `CreateOrder` → 201 `Order` plus `trackingUrl` (the only time the link is returned: only its hash is stored). `assignment.mode`: `none`, `manual` (with `driverId`) or `auto` |
| `GET` | `/orders/{id}` | dispatcher, driver (own) | `OrderDetail`: order, timeline and route |
| `GET` | `/orders/{id}/candidates` | dispatcher | Drivers ordered by distance to the destination, each with `eligible` and `reason` |
| `POST` | `/orders/{id}/assign` | dispatcher | `{ driverId }` → `Order`. `created → assigned` |
| `POST` | `/orders/{id}/auto-assign` | dispatcher | 202 `{ status: "searching" }`; the `assign-order` job decides ([flows](flows.md#2-create-and-assign-an-order)). 503 `service_unavailable` if the queue does not accept the job |
| `POST` | `/orders/{id}/unassign` | dispatcher | `assigned → created` |
| `POST` | `/orders/{id}/tracking-link` | dispatcher | New link → `{ trackingUrl }`; the previous one stops working |
| `POST` | `/orders/{id}/cancel` | dispatcher | `{ reason }`. From `created` or `assigned` |
| `POST` | `/orders/{id}/pickup` | driver (own) | `assigned → picked_up` |
| `POST` | `/orders/{id}/start` | driver (own) | `picked_up → in_transit` |
| `POST` | `/orders/{id}/deliver` | driver (own) | `{ code: "4817" }`. `in_transit → delivered` |
| `POST` | `/orders/{id}/fail` | driver (own), dispatcher | `{ reason }`. `picked_up` or `in_transit → failed` |
| `GET` | `/tracking/{token}` | — | `TrackingView`. Never returns the driver's full name, phone, other orders or positions before pickup |

State changes are the only way to change `status`; there is no `PATCH` on it. Who may do each one:
[database § order states](database.md#order-states).

## Real time (Socket.IO 4)

| Topic | Rule |
|---|---|
| Handshake | `io(url, { auth: { token } })` with the access token (panel, app) or `{ auth: { trackingToken } }` (public page). Invalid: `connect_error` with `message: "unauthenticated"` or `"tracking_not_found"` |
| Rooms | Joined by the server from the identity, never by the client: `dispatch` (admin, dispatcher), `driver:{id}` (that driver), `order:{id}` (tracking clients of that order). A dispatcher opening a detail emits `order:watch` / `order:unwatch` |
| Reconnection | A reconnected socket has a new id and none of its rooms; the server joins them again on every connection, and **events sent while disconnected are lost**. So every client calls `state:sync` on each `connect` and replaces its state with the answer ([ADR 0007](decisions/0007-lossless-reconnection-with-sequence-numbers.md)) |
| Acks | Client → server events use an acknowledgement callback: `{ ok: true, ... }` or `{ ok: false, code }` with a code of the table above. Every handler answers, also on failure |
| Sign of life | A driver's `state:sync` updates `lastSeenAt`; an on-shift driver marked offline comes back as `available` or `busy` without waiting for a position |

### Client → server

| Event | Who | Payload | Ack |
|---|---|---|---|
| `state:sync` | any | `{}` | Dispatcher: `{ ok, drivers: Driver[], orders: Order[] }` (active orders). Driver: `{ ok, driver, orders, lastSeq }`. Tracking: `{ ok, tracking: TrackingView }` |
| `driver:positions` | driver | `{ positions: Position[] }`, 1 to 500 | `{ ok, accepted, duplicates, lastSeq }`. `lastSeq` is the highest `seq` of **that batch**: everything up to it is stored, so the app removes it from its outbox. `duplicates` counts positions already stored, including a `seq` repeated inside the batch |
| `order:watch` / `order:unwatch` | dispatcher | `{ orderId }` | `{ ok }`; `not_found` if the order does not exist |

### Server → client

| Event | Room | Payload |
|---|---|---|
| `driver:moved` | `dispatch`; `order:{id}` of the active order | `{ driverId, lat, lng, heading, speedMps, recordedAt, receivedAt, seq }`. Tracking clients get the same position without `driverId` |
| `driver:status` | `dispatch` | `{ driverId, status, lastSeenAt }` (`offline`, `available`, `busy`) |
| `order:updated` | `dispatch`, `driver:{id}` of its driver | `Order` |
| `order:assigned` / `order:unassigned` | `driver:{id}` | `Order` |
| `tracking:updated` | `order:{id}` | `TrackingView` |
| `assignment:failed` | `dispatch` | `{ orderId, reason: "no_driver_available" }` after an automatic assignment finds nobody |

Positions: the app sends every 3 s while on shift (foreground only), in batches when it was offline. The API stores
each `(driverId, seq)` once and broadcasts only positions newer than the last one broadcast for that driver, so a
late batch fills the route without moving the marker backwards.

## Shapes

```ts
type Role = 'admin' | 'dispatcher' | 'driver';
type OrderStatus = 'created' | 'assigned' | 'picked_up' | 'in_transit' | 'delivered' | 'cancelled' | 'failed';
type DriverStatus = 'offline' | 'available' | 'busy';

interface User { id: number; email: string; name: string; role: Role }
interface Driver {
  id: number; name: string; vehicle: 'moto' | 'bike' | 'car'; onShift: boolean; status: DriverStatus;
  lastSeenAt: string | null; position: LatLng & { heading: number | null; recordedAt: string } | null;
  activeOrderId: number | null;
}
interface Address { street: string; number: string; area: string; lat: number; lng: number; notes?: string }
interface CreateOrder {
  recipientName: string; address: Address; windowStart: string; windowEnd: string;
  assignment: { mode: 'none' } | { mode: 'manual'; driverId: number } | { mode: 'auto' };
}
interface Order {
  id: number; code: string; status: OrderStatus; recipientName: string; address: Address;
  windowStart: string; windowEnd: string; driverId: number | null;
  eta: { at: string; remainingM: number; approximate: true } | null; delayed: boolean;
  createdAt: string; updatedAt: string;
}
interface OrderEvent { at: string; from: OrderStatus | null; to: OrderStatus | null; type: string; actor: 'dispatcher' | 'driver' | 'system'; actorName: string | null; note: string | null }
interface OrderDetail { order: Order; driver: Driver | null; timeline: OrderEvent[]; route: Array<LatLng & { recordedAt: string }> }
interface Position { seq: number; lat: number; lng: number; heading: number | null; speedMps: number | null; accuracyM: number | null; recordedAt: string }
interface TrackingView {
  company: string; orderCode: string; status: OrderStatus; windowStart: string; windowEnd: string;
  eta: { at: string; approximate: true } | null;
  steps: Array<{ status: OrderStatus; at: string | null }>;
  driver: { shortName: string; vehicle: 'moto' | 'bike' | 'car' } | null;      // only from assigned to in_transit
  position: LatLng & { heading: number | null; recordedAt: string } | null;   // only picked_up and in_transit
  destination: LatLng & { label: string };                                    // street and number only
  deliveryCode: string | null;                                               // only while picked_up or in_transit
  deliveredAt: string | null;
}
type LatLng = { lat: number; lng: number };
```

The delivery code is never in `Order`, `OrderDetail` or any event a dispatcher or driver receives: only the
recipient's tracking page shows it ([ADR 0009](decisions/0009-public-tracking-link-and-delivery-code.md)).
