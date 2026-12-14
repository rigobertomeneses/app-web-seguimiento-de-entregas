# Simulator routes

`routes.json` holds the street routes the simulator and the demo seed replay
([ADR 0011](../../../docs/decisions/0011-simulator-routes-precomputed-with-osrm.md)): a GeoJSON `FeatureCollection`
with one `LineString` per leg and these properties.

| Property | Meaning |
|---|---|
| `id` | `driverKey:fromKey>orderAddressKey` |
| `driverKey` | Driver of `seed/data/jacaranda.json` that drives the leg (`rep-1` … `rep-8`) |
| `fromKey` | Where the leg starts: `depot` or an address key |
| `orderAddressKey` | Address key of the order delivered at the end of the leg |
| `distanceM`, `durationS` | Length and duration as OSRM reported them (car profile) |

## Attribution

Route data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, available under the
**Open Database License (ODbL)**. Routes calculated with [OSRM](https://project-osrm.org/) (public demo server).

## How they were made

`src/simulator/build-routes.ts` asked the public OSRM server once per leg (12 requests, 1.1 s apart, generic
User-Agent) and wrote this file. A normal run of the seed or the simulator makes no request. To regenerate them
(streets change): `npx tsx src/simulator/build-routes.ts --force` from `api/`, within OSRM's usage policy.

**Does not guarantee:** that the routes are current, or realistic speeds. OSRM's public server only has the car
profile, so bikes and motorbikes follow car routes; speed along a route is the vehicle's average city speed
(`AVERAGE_SPEED_KMH`), not traffic.
