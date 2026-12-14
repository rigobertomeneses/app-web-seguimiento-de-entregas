# Real-time measurements

Measured figures for the real-time path: how long a driver's position takes to reach the dispatch panel's socket,
whether positions are lost or duplicated across network cuts, and how long the automatic assignment takes. Every
number below comes from `api/scripts/measure-realtime.ts`, run on one machine on 2026-12-14; the conditions are
listed with each table. The path being measured is described in
[architecture § The path of a position](architecture.md#the-path-of-a-position).

## What is measured

| Measure | From → to | Where the clock is read |
|---|---|---|
| **Panel latency** | `recordedAt` set by the driver client → the `driver:moved` of that position received by a dispatcher socket in the `dispatch` room | Both ends in the measuring process (same clock) |
| **Ack latency** | `recordedAt` → the ack of the `driver:positions` batch that carried it | Same process |
| **Loss and duplicates** | Every position a driver numbered → the rows in `driver_locations` | `count(*)`, `count(distinct seq)`, `min(seq)`, `max(seq)` and gaps per driver, over the `seq` range the run produced |
| **Recovery after a cut** | Socket `connect` → ack of the first batch carrying the queued positions | Same process |
| **Automatic assignment** | The `202` answer of `POST /orders/{id}/auto-assign` → `order:updated` with status `assigned` on the dispatcher socket | Same process (`performance.now()`) |

The script talks to the API exactly as the app and the simulator do: REST login and `POST /me/shift`, Socket.IO with
`auth: { token }`, `state:sync` on every `connect`, numbered positions in an outbox (the simulator's `Outbox`), the
oldest first, deleted only when an ack confirms them. Each driver moves along one of the precomputed routes
([ADR 0011](decisions/0011-simulator-routes-precomputed-with-osrm.md)) at its vehicle's average speed and records one
position per second, like the simulator. As in the simulator, every driver's tick fires from one shared one-second
timer, so all positions of a second leave in the same burst: a harsher load than phones with independent clocks.

The panel latency stops at the socket. It does not include the panel's reducer, MapLibre or the browser's paint.

## How to run it

The script writes to the database (it creates drivers and orders), so it refuses any database whose name does not
end in `_w1`, `_w2`, `_w3` or `_bench`, on top of the API's own `seguimiento_entregas*` guard. Use a work database
created by `npm run db:init` ([database § Where it runs](database.md#where-it-runs)) with its own env file: a copy of
`api/.env` with `DATABASE_URL` pointing at `seguimiento_entregas_w1` and `PORT=4101`, named `api/.env.w1` (ignored
by Git like every `.env*`).

```bash
cd api
npx tsx --env-file=.env.w1 src/db/migrate.ts         # once
npx tsx --env-file=.env.w1 seed/seed.ts              # before every run
npx tsx --env-file=.env.w1 src/server.ts             # the API on port 4101, in another terminal

npx tsx --env-file=.env.w1 scripts/measure-realtime.ts                                   # latency, 8 drivers, 180 s
MEASURE_DRIVERS=50 npx tsx --env-file=.env.w1 scripts/measure-realtime.ts                # latency, 50 drivers
MEASURE_SCENARIO=cuts npx tsx --env-file=.env.w1 scripts/measure-realtime.ts             # 5 network cuts
MEASURE_SCENARIO=assign MEASURE_DRIVERS=50 npx tsx --env-file=.env.w1 scripts/measure-realtime.ts
```

| Variable | Effect | Default |
|---|---|---|
| `MEASURE_SCENARIO` | `latency`, `cuts` or `assign` | `latency` |
| `MEASURE_DRIVERS` | Drivers sending one position per second. Past the eight of the seed, `driver9@example.com` … are created on shift near the depot, with `SEED_PASSWORD`; the next seed removes them | 8 |
| `MEASURE_SECONDS` | Measured time of `latency` and `cuts`, after a 10 s warm-up that is not counted | 180 |
| `MEASURE_API_URL` | API origin | `http://localhost:$PORT` |
| `MEASURE_CUTS` | Network cuts in `cuts` | 5 |
| `MEASURE_ORDERS` | Orders created in `assign` | 30 |
| `MEASURE_ORDER_GAP_MS` | Pause between two orders in `assign` | 1000 |

The script prints its progress, one line per measure, and a last line `RESULT {…}` with every figure as JSON.
Percentiles are nearest-rank, the same rule as the panel's p95 chip. Re-seed the database when done.

## The machine

| | |
|---|---|
| CPU | Intel Core i7-1165G7, 4 cores, 8 threads, 2.8 GHz base |
| Memory | 31.7 GiB |
| Disk | NVMe SSD |
| Operating system | Windows 11 Pro (build 26300) |
| Node.js | 26.13.1 |
| PostgreSQL | 16.13, the project's local cluster on the same machine |

The API, PostgreSQL and the measuring process (all drivers and the dispatcher socket in one Node.js process) ran on
this machine, with no browser or simulator running. The API ran with its jobs enabled (pg-boss workers and the
heartbeat cron), with the development defaults (database pool of 10 connections).

## Results

### Latency to the panel's socket

One position per second per driver, 180 s measured after a 10 s warm-up, demo data of the seed, no network cuts.

| Drivers | Samples | Panel p50 | Panel p95 | Panel p99 | Panel max | Ack p50 | Ack p95 | Ack max |
|---|---|---|---|---|---|---|---|---|
| 8 | 1 432 | 12 ms | 17 ms | 50 ms | 128 ms | 12 ms | 17 ms | 129 ms |
| 50 | 8 950 | 37 ms | 116 ms | 165 ms | 263 ms | 37 ms | 116 ms | 263 ms |

In both runs every batch carried one position (largest batch: 1), so every position produced one `driver:moved` and
the panel and ack samples are the same positions. The two latencies are almost equal because the API emits
`driver:moved` right after the commit and answers the ack in the same step. Integrity in the same runs: 1 504 and
9 400 positions numbered, the same number of rows, no gaps, no duplicates, no reconnection, no marker moved backwards.

With 50 drivers the median triples and the p95 grows about seven times. The likely cause (not isolated) is the burst:
fifty batches arrive in the same few milliseconds, each one a transaction that locks its driver row, and they queue
for the ten connections of the pool. A fleet whose phones send at independent moments would spread that load.

The measuring process's own event loop delay was p99 17.8 ms (8 drivers) and 21.9 ms (50 drivers), max 56 ms and
129 ms; on Windows its median reads 15.6 ms, the timer resolution, not a real delay. The tail of the 50-driver run
can include part of that delay.

### Loss and duplicates across five network cuts

Eight drivers, 180 s measured. Each cut disconnects the socket of three drivers; positions keep being numbered and
queued, and on reconnection the client asks `state:sync` and sends the queue oldest first.

| Cut | Starts (s into the measured window) | Seconds | Drivers | Positions queued per driver |
|---|---|---|---|---|
| 1 | 10 | 10 | 1, 2, 3 | 10 |
| 2 | 42 | 20 | 4, 5, 6 | 20 |
| 3 | 74 | 25 | 7, 8, 1 | 25 |
| 4 | 106 | 15 | 2, 3, 4 | 15 |
| 5 | 138 | 25 | 5, 6, 7 | 25 |

What `driver_locations` holds afterwards, per driver, over the `seq` range the run numbered:

| Driver | Numbered | `count(*)` | `count(distinct seq)` | `seq` from–to | Gaps | Lost | Duplicate rows |
|---|---|---|---|---|---|---|---|
| 1 | 188 | 188 | 188 | 2–189 | 0 | 0 | 0 |
| 2 | 188 | 188 | 188 | 253–440 | 0 | 0 | 0 |
| 3 | 188 | 188 | 188 | 2–189 | 0 | 0 | 0 |
| 4 | 188 | 188 | 188 | 48–235 | 0 | 0 | 0 |
| 5 | 188 | 188 | 188 | 214–401 | 0 | 0 | 0 |
| 6 | 188 | 188 | 188 | 140–327 | 0 | 0 | 0 |
| 7 | 188 | 188 | 188 | 186–373 | 0 | 0 | 0 |
| 8 | 188 | 188 | 188 | 90–277 | 0 | 0 | 0 |
| **Total** | **1 504** | **1 504** | **1 504** | | **0** | **0** | **0** |

The ranges start where the seed's demo day left each driver's `last_seq`, which shows that `state:sync` gave the
client the right number to continue from.

- **0 positions lost, 0 duplicate rows.** The queue was empty at the end and no marker moved backwards on the
  dispatcher socket.
- **3 positions were resent** and answered as `duplicates` in the acks: batches that were in flight when the socket
  was cut, stored by the API, whose ack never arrived. The client sent them again after reconnecting and the unique
  `(driver_id, seq)` discarded them, as [ADR 0007](decisions/0007-lossless-reconnection-with-sequence-numbers.md)
  intends.
- **Recovery:** from `connect` to the ack of the queued batch (up to 25 positions), p50 16.5 ms, p95 and max
  63.1 ms over the 15 reconnections.
- In this run the panel latency was p50 11 ms and p95 17 ms (1 165 samples), with a p99 of 409 ms and a max of 904 ms
  from the first position after each reconnection. The ack latency here (p95 15.6 s, max 24.8 s) is the length of the
  cuts, by design, and says nothing about the system.

### Automatic assignment

`POST /orders` without assignment, then `POST /orders/{id}/auto-assign` (`202`), while every driver sends positions.
Time from the `202` to `order:updated` with status `assigned` on the dispatcher socket.

| Run | Drivers | Orders | One order every | Assigned | `assignment_failed` | p50 | p95 | Min | Max |
|---|---|---|---|---|---|---|---|---|---|
| A, worker with pg-boss defaults | 50 | 30 | 1 s | 30 | 0 | 15 293 ms | 29 160 ms | 1 479 ms | 30 147 ms |
| A, tuned worker (current code) | 50 | 30 | 1 s | 30 | 0 | 365 ms | 455 ms | 266 ms | 460 ms |
| B | 50 | 20 | 3 s | 20 | 0 | 326 ms | 1 324 ms | 133 ms | 1 357 ms |
| C | 8 | 10 | 3 s | 1 | 9 | 1 925 ms (one sample) | | | |

- **Run A with the pg-boss defaults** (repeated twice; the first gave p50 15 654 ms, p95 29 538 ms, max 30 480 ms):
  each order waited about one second more than the one before (1 479, 2 478, 3 469 … 30 147 ms). The assignments
  themselves are fast; the wait was the queue. See [the queue finding](#finding-the-assignment-queue-took-one-job-every-two-seconds).
- **Run A with the tuned worker**: every order assigned in 266–460 ms; the times rise slowly through the burst
  (326 ms for the first, about 450 ms for the last) instead of one second per order.
- **Run B** (pg-boss defaults), with orders spaced wider than the polling interval, measures one search alone: the
  times alternate between about 0.2–0.3 s and 1.1–1.4 s, depending on where the `202` falls in the worker's
  two-second polling cycle. It was not repeated with the tuned worker.
- **Run C** shows `assignment_failed`: on the demo day seven of the eight drivers already have an active order, so
  after the first order took the only free driver, the other nine found every candidate `busy`. Each failure left
  the order `created` with an `assignment_failed` event in the database (9 events) and sent `assignment:failed` to
  `dispatch`.

## Finding: the assignment queue took one job every two seconds

- **What it was:** the `assign-order` worker (`api/src/jobs/index.ts`) used the pg-boss 12 defaults: one job per
  fetch, one worker, a new fetch every 2 s. The queue assigned at most about one order every two seconds, so 30
  orders created one second apart waited up to 30 s, although each search takes milliseconds.
- **Fix:** the worker now fetches every 0.5 s, fetches again at once while jobs keep coming (`burstWhenBatchFull`)
  and runs two local workers (`localConcurrency: 2`). It still takes one job per fetch, so one failing job never
  fails a batch; two workers racing for the same driver are already handled (the loser tries the next candidate).
- **Measured after the fix:** run A again, same conditions: p50 365 ms, p95 455 ms, 30 of 30 assigned, no
  `assignment_failed`, no errors in the API log.
- **How to reproduce:** re-seed the work database, start the API on it and run
  `MEASURE_SCENARIO=assign MEASURE_DRIVERS=50 MEASURE_ORDERS=30 npx tsx --env-file=.env.w1 scripts/measure-realtime.ts`;
  the line «per order, in creation order» shows each order's wait.

No other problem appeared: the API logged no errors in any run, and no position was lost or stored twice.

## Limits

- **One machine, no real network.** The clients, the API and PostgreSQL share one machine and the loopback
  interface. A mobile network adds its own latency, jitter and cuts that close the socket silently; none of that is
  here.
- **Same clock everywhere.** That makes the latencies exact here; with a real phone `recordedAt` comes from another
  clock and the skew enters the figure (see [architecture § What it does not guarantee](architecture.md#what-it-does-not-guarantee)).
- **No browser.** The panel latency ends at the dispatcher socket. The panel's own p95 chip measures the same span
  from the browser, adding the reducer; it was not read during these runs, and the map's paint is not measured.
- **Synchronised senders.** All drivers send in the same burst each second (as the simulator does); real phones
  would spread the load. Fifty drivers is the largest fleet measured.
- **Cuts made by the client.** A cut is a clean socket disconnect; a network that drops packets without closing the
  connection (detected by the app's 10 s ack timeout) and the REST fallback `POST /me/positions` after 15 s were not
  exercised. Neither were outbox limits (2 000 positions) or a cut long enough for the heartbeat to mark the driver
  `offline`.
- **Not measured:** the public tracking page (`order:{id}` room), the driver app on a phone, several API processes,
  a long run (hours) and a growing `driver_locations` table. The ETA is an approximation by design
  ([ADR 0010](decisions/0010-eta-as-an-approximation.md)) and is not part of these figures.
