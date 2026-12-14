---
name: simulate
description: Runs the driver simulator - the seed's drivers log in, start their shifts and drive their orders along precomputed routes through the real API - with options for speed, network cuts and a latency log. Use when asked to "simulate drivers", "make them move", to try reconnection without loss, or to load the panel before measuring latency.
---

# Simulate

`npm run simulate` (`api/src/simulator/`) behaves like the app: same login, same `driver:positions` with `seq`, same
order transitions. Nothing in the API knows it is not a phone. Reference:
[docs/flows.md §8](../../../docs/flows.md#8-simulator) and
[ADR 0011](../../../docs/decisions/0011-simulator-routes-precomputed-with-osrm.md).

## Before

1. The API is running with jobs enabled (`run-locally` skill) and the database was seeded with the demo day
   (`npm run seed`, not `--base`): the simulator drives the orders the seed assigned.
2. Routes come from `api/data/routes/routes.json`. Rebuilding them (`npm run build-routes -w api`) calls a public OSRM
   server: do it only when asked.

## Run

```bash
npm run simulate                                     # every driver, real speed, until Ctrl+C
SIM_DURATION_S=120 SIM_SPEED=4 npm run simulate      # two minutes, four times faster
SIM_DRIVERS=rep-1,rep-3 npm run simulate             # only those drivers (keys from the seed)
SIM_DROP=rep-3:30@20 npm run simulate                # rep-3 loses the network 30 s, starting at second 20
SIM_LATENCY_LOG=latency.csv npm run simulate         # one CSV row per position (see measure-latency)
```

| Variable | Default |
|---|---|
| `SIM_SPEED` | 1 |
| `SIM_DROP` | none; `key:seconds[@start]`, start defaults to 15 s; several separated by commas |
| `SIM_DURATION_S` | until Ctrl+C |
| `SIM_DRIVERS` | every driver on shift or with an active order |
| `SIM_LATENCY_LOG` | off |
| `SIM_API_URL` | `http://localhost:4100` |

Ctrl+C ends the shifts of drivers without an active order and closes the sockets.

## What to look at

- **Panel:** markers move once per second; a driver in a `SIM_DROP` window stops, turns gray after about 60–75 s
  (heartbeat) and jumps forward when the batch arrives.
- **Reconnection without loss:** after a cut, the simulator logs one batch with the queued positions; in the
  database, `driver_locations` for that driver has consecutive `seq` with no gaps or duplicates:
  `select min(seq), max(seq), count(*) from driver_locations where driver_id = <id>` on a `seguimiento_entregas*`
  database.
- **Orders:** they go `picked_up` → `in_transit` → `delivered` with the right code near the destination.

## Rules

- The simulator writes to the database it is pointed at: use the development database, never the test one while the
  API tests run.
- Write results with the date, the options used and what you saw; do not report a run you did not watch.
