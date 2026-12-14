# Database

PostgreSQL 16, without PostGIS ([ADR 0004](decisions/0004-postgresql-without-postgis.md)). Schema and migrations
with Drizzle ORM: SQL files in `api/drizzle/`, applied in order, never edited once released.

## Where it runs

| Database | Used by |
|---|---|
| `seguimiento_entregas` | Local development (API on port 4100) |
| `seguimiento_entregas_test` | The test suite, which wipes and seeds it |
| `seguimiento_entregas_w1` … `_w3` | Parallel work on the same machine |

`npm run db:init` creates them in a cluster of this project only (`localhost:5440`), with the role
`seguimiento_entregas` and a random password kept in `api/.env` ([development](development.md#the-local-database)).
The API refuses to start against a database whose name does not start with `seguimiento_entregas`: on another server,
other projects' databases may live next to it.

## Diagram

```mermaid
erDiagram
  users ||--o| drivers : "is"
  drivers ||--o{ orders : "delivers"
  users ||--o{ orders : "created by"
  orders ||--o{ order_events : "timeline"
  orders ||--|| tracking_tokens : "public link"
  drivers ||--o{ driver_locations : "reports"
  orders ||--o{ driver_locations : "route"
  orders ||--o{ notifications : "simulated"
```

## Tables

| Table | Key columns | Rules |
|---|---|---|
| `users` | `id`, `email` (unique, lower case), `password_hash` (scrypt from `node:crypto`), `name`, `role` | `role` in `admin`, `dispatcher`, `driver` |
| `drivers` | `id`, `user_id` (unique), `vehicle`, `on_shift`, `status`, `last_seen_at`, `last_lat`, `last_lng`, `last_heading`, `last_seq`, `last_broadcast_seq` | `status` in `offline`, `available`, `busy`. The `last_*` columns are a cache of the newest position, so the dispatch map loads with one query |
| `orders` | `id`, `code` (unique, `JE-` + number), `status`, `recipient_name`, `street`, `number`, `area`, `lat`, `lng`, `notes`, `window_start`, `window_end`, `driver_id`, `delivery_code`, `delivery_attempts`, `created_by`, one timestamp per state (`assigned_at` … `failed_at`), `failure_reason`, `version` | See [order states](#order-states). `delivery_code` is 4 digits, generated on creation |
| `order_events` | `id`, `order_id`, `type`, `from_status`, `to_status`, `actor_type`, `actor_user_id`, `note`, `created_at` | Append-only: the timeline of the order. Written in the same transaction as the change it records |
| `driver_locations` | `id` (bigserial), `driver_id`, `seq`, `lat`, `lng`, `heading`, `speed_mps`, `accuracy_m`, `recorded_at`, `received_at`, `order_id` | **Unique `(driver_id, seq)`**; inserted with `ON CONFLICT DO NOTHING`, which is what makes a resent batch harmless |
| `tracking_tokens` | `order_id` (unique), `token_hash` (unique, SHA-256 hex), `expires_at`, `created_at` | The link carries 32 random bytes (base64url); only the hash is stored. Expires 24 h after the order reaches a final state |
| `notifications` | `id`, `order_id`, `channel` (`email`), `to_address`, `template`, `payload` (jsonb), `created_at` | **Simulated**: nothing is sent. Addresses are `example.com` |
| `pgboss.*` | Managed by pg-boss | Queues `assign-order`, `driver-heartbeat` (every 15 s), `notify`. Never edited by hand |

### Indexes

| Index | Why |
|---|---|
| `orders (status, window_start)` | Dispatch list by state |
| **Partial unique `orders (driver_id) WHERE status IN ('assigned','picked_up','in_transit')`** | One active order per driver, held by the database even if two assignments race ([ADR 0008](decisions/0008-order-state-machine-with-row-locks.md)) |
| `driver_locations (order_id, recorded_at)` | Route of an order |
| `driver_locations (driver_id, recorded_at DESC)` | Recent positions of a driver |
| `order_events (order_id, created_at)` | Timeline |

## Order states

```mermaid
stateDiagram-v2
  [*] --> created
  created --> assigned: assign / auto-assign (dispatcher, system)
  assigned --> created: unassign (dispatcher)
  created --> cancelled: cancel (dispatcher)
  assigned --> cancelled: cancel (dispatcher)
  assigned --> picked_up: pickup (driver)
  picked_up --> in_transit: start (driver)
  in_transit --> delivered: deliver with code (driver)
  picked_up --> failed: fail (driver, dispatcher)
  in_transit --> failed: fail (driver, dispatcher)
  delivered --> [*]
  cancelled --> [*]
  failed --> [*]
```

| Transition | Who | Also changes |
|---|---|---|
| `created → assigned` | dispatcher, system (queue) | driver `available → busy`; `assigned_at` |
| `assigned → created` | dispatcher | driver `busy → available` |
| `created/assigned → cancelled` | dispatcher | driver back to `available` if it had one |
| `assigned → picked_up` | driver of the order | `picked_up_at`; the tracking page starts showing the map |
| `picked_up → in_transit` | driver of the order | `in_transit_at` |
| `in_transit → delivered` | driver of the order, with the right code | `delivered_at`; driver `busy → available`; tracking stops showing position and driver |
| `picked_up/in_transit → failed` | driver of the order, dispatcher | `failed_at`, `failure_reason`; driver `busy → available` |

Every transition runs in one transaction: `SELECT … FOR NO KEY UPDATE` on the order (and `FOR UPDATE` on the driver
when it changes; [why](decisions/0008-order-state-machine-with-row-locks.md)),
check the current state, update, insert the `order_events` row, commit, then broadcast. A state that does not allow
the action answers 409 `invalid_transition` with the current state.

## Seed data (development only)

The fictitious company «Jacarandá Envíos»: `admin@example.com`, `dispatcher@example.com`, eight drivers
`driver1@example.com` … `driver8@example.com`, a depot and 40 invented addresses on real streets of Palermo, Villa
Crespo and Almagro (Buenos Aires). Every seed user has the demo password written in
[development](development.md#demo-users).

`npm run seed` truncates every table of the database in `DATABASE_URL` (its name must start with
`seguimiento_entregas`) and writes:

- **Base:** 12 orders `created` (JE-1040 … JE-1051) and every driver off shift with no positions. The API tests depend
  on exactly this; `--base` stops here.
- **Demo day (default):** 12 more orders (JE-1028 … JE-1039) — 2 assigned, 1 picked up, 4 in transit, 4 delivered and
  1 failed with its reason — with their events and timestamps, a recorded path every 3 s along each driver's route,
  `last_seq` consistent with it, and one driver off shift. No `notifications` rows.
