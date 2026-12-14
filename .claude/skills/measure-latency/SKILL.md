---
name: measure-latency
description: Measures how long a driver's position takes to reach the API and the dispatch panel under the simulator's load, as p50 and p95, and writes the result with its conditions. Use when asked "how fast is it?", "measure the latency", after changing the position path (outbox, socket handler, Bus, panel reducer), or before publishing a latency number.
---

# Measure latency

Two numbers, measured on the same run, never mixed up:

| Number | From → to | Where it comes from |
|---|---|---|
| **Ack latency** | `recordedAt` (simulator) → `ackAt` (the simulator receives the API's ack) | `SIM_LATENCY_LOG` CSV: `driver,driverId,seq,recordedAt,sentAt,ackAt` (ISO times) |
| **Panel latency** | `recordedAt` → the panel receives `driver:moved` | The «p95 … ms» chip in the panel header: rolling nearest-rank p95 of the last 200 positions (`web/src/features/live/latency.ts`) |

The path in between is described in [docs/architecture.md § The path of a position](../../../docs/architecture.md#the-path-of-a-position).

## Run

1. Start the database, the API and the panel (`run-locally` skill); sign in to the panel and leave it on the dispatch
   screen. Everything on **one machine**, so the simulator, the API and the browser share a clock.
2. Run the simulator for a fixed time, at real speed, with the CSV:

   ```bash
   SIM_DURATION_S=300 SIM_LATENCY_LOG=latency.csv npm run simulate
   ```

   The CSV path is relative to `api/` (the workspace the script runs in). Keep it out of Git; delete it when done
   or name it in the hand-off.
3. While it runs, read the panel chip a few times after the first minute and write the values with the time.
4. Compute p50 and p95 of `ackAt − recordedAt` from the CSV:

   ```bash
   node -e "const r=require('fs').readFileSync('api/latency.csv','utf8').trim().split('\n').slice(1).map(l=>l.split(',')).map(c=>Date.parse(c[5])-Date.parse(c[3])).filter(n=>n>=0).sort((a,b)=>a-b);const q=p=>r[Math.max(0,Math.ceil(p/100*r.length)-1)];console.log({n:r.length,p50:q(50),p95:q(95),max:r.at(-1)})"
   ```

## Read it honestly

- Positions sent in one batch after a network cut (`SIM_DROP`) carry their old `recordedAt`: they measure the cut,
  not the system. Measure without `SIM_DROP`, or leave those rows out and say so.
- The panel only receives the **newest** position of each batch, so its p95 covers fewer samples than the CSV.
- With a real phone the clocks differ: the panel number then includes clock skew (negative samples are dropped).
  Publish phone numbers only with that caveat.
- Report: date, machine (no hostnames), number of drivers, `SIM_SPEED`, duration, samples, p50, p95, max, and the
  panel chip readings. A number without its conditions does not go into the docs.

## Where the result goes

`docs/architecture.md` («Not verified yet» becomes the measured line, with its conditions) and, if the result changes
a decision, the consequences of [ADR 0001](../../../docs/decisions/0001-node-fastify-and-socket-io.md).
