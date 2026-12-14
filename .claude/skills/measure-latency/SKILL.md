---
name: measure-latency
description: Measures how long a driver's position takes to reach the dispatch panel's socket and the API's ack (p50, p95, max), checks that network cuts lose or duplicate nothing, and times the automatic assignment, with api/scripts/measure-realtime.ts on a work database; writes the result with its conditions in docs/realtime.md. Use when asked "how fast is it?", "measure the latency", after changing the position path (outbox, socket handler, Bus, panel reducer) or the assignment queue, or before publishing a latency number.
---

# Measure latency

The method, the last results and their limits are in [docs/realtime.md](../../../docs/realtime.md). The path being
measured is in [docs/architecture.md § The path of a position](../../../docs/architecture.md#the-path-of-a-position).

| Number | From → to | Where it comes from |
|---|---|---|
| **Panel latency** | `recordedAt` → a dispatcher socket in `dispatch` receives `driver:moved` | `scripts/measure-realtime.ts`, scenario `latency` |
| **Ack latency** | `recordedAt` → the ack of the batch | Same run |
| **Loss and duplicates** | Positions numbered → rows in `driver_locations` | Scenario `cuts` |
| **Automatic assignment** | `202` of `auto-assign` → `order:updated` `assigned` on the dispatcher socket | Scenario `assign` |
| **Panel chip** (optional contrast) | `recordedAt` → the browser's reducer | The «p95 … ms» chip in the panel header (`web/src/features/live/latency.ts`) |

## Run

Never on `seguimiento_entregas` or `seguimiento_entregas_test`: the script refuses any database not ending in
`_w1`, `_w2`, `_w3` or `_bench`, because it creates drivers and orders.

1. Work database with its env file (`api/.env.w1`: `DATABASE_URL` on `seguimiento_entregas_w1`, `PORT=4101`).
   Migrate once, re-seed before every run, start the API on it. Everything on **one machine**, nothing else running
   (no simulator, no browser unless you read the chip).

   ```bash
   cd api
   npx tsx --env-file=.env.w1 seed/seed.ts
   npx tsx --env-file=.env.w1 src/server.ts      # another terminal
   ```

2. One run per scenario, re-seeding in between:

   ```bash
   MEASURE_DRIVERS=8  npx tsx --env-file=.env.w1 scripts/measure-realtime.ts
   MEASURE_DRIVERS=50 npx tsx --env-file=.env.w1 scripts/measure-realtime.ts
   MEASURE_SCENARIO=cuts npx tsx --env-file=.env.w1 scripts/measure-realtime.ts
   MEASURE_SCENARIO=assign MEASURE_DRIVERS=50 npx tsx --env-file=.env.w1 scripts/measure-realtime.ts
   ```

   Other options (`MEASURE_SECONDS`, `MEASURE_API_URL`, `MEASURE_CUTS`, `MEASURE_ORDERS`, `MEASURE_ORDER_GAP_MS`) are
   in the script header and in docs/realtime.md. The last line, `RESULT {…}`, holds every figure as JSON.
3. Stop the API, re-seed the work database (that also removes the drivers the script created).

The simulator's CSV (`SIM_LATENCY_LOG`, [flows §8](../../../docs/flows.md#8-simulator)) still gives the ack latency
of a simulator run if you need it next to the panel chip.

## Read it honestly

- The `cuts` run's ack latency includes the cuts by design; read loss, duplicates and recovery from it, not latency.
- The panel only receives the **newest** position of each batch; after a cut, older queued positions never reach it.
- Every driver sends in the same burst each second (as the simulator does): harsher than real phones.
- The measuring process's event loop delay is printed; on Windows its median is the timer resolution (15.6 ms).
- With a real phone the clocks differ: the panel number then includes clock skew. Publish phone numbers only with
  that caveat.
- Report: date, machine (no hostnames), drivers, duration, samples, p50, p95, max. A number without its conditions
  does not go into the docs.

## Where the result goes

`docs/realtime.md` (tables and limits), the measured line of `docs/architecture.md` (§ What it does not guarantee)
and, if the result changes a decision, the consequences of [ADR 0001](../../../docs/decisions/0001-node-fastify-and-socket-io.md).
