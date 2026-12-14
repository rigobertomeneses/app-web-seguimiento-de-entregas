# 0011. Simulator routes precomputed once with OSRM and stored as GeoJSON

- Status: accepted (implemented: 12 requests to the public OSRM server, stored in `api/data/routes/routes.json`)
- Date: 2026-12-14

## Context

The demo needs eight fictitious drivers moving along real streets, so that the panel shows movement without phones.
Following real streets requires routes from a routing engine. The public OSRM demo server is free but meant for light
use, and the demo should run without network access to anything but the map tiles.

## Decision

- **Routes are requested once** from the public OSRM server, a handful of requests in total, by a script run by hand,
  and stored in the repository as **GeoJSON** files.
- **`npm run simulate`** reads those files and sends positions for the drivers on shift (seven of the eight in the demo day) through the same API the app uses
  (same token scheme, same `seq` numbering, [ADR 0007](0007-lossless-reconnection-with-sequence-numbers.md)), so the
  simulator exercises the real path.
- **Attribution:** the route geometry derives from OpenStreetMap data, distributed under the **Open Database License
  (ODbL)**; the repository says so next to the files and in the README («© OpenStreetMap contributors»).
- Addresses, drivers and orders are fictitious; only the city and its streets are real.

## Consequences

- The simulator runs offline and replays the same routes every time, which makes latency measurements repeatable.
- No request reaches OSRM during a normal run.
- **It does not guarantee** that the routes are current: streets can change after they were captured.
- **It does not guarantee** realistic driving: speed along a route is a configuration value, not traffic.
- Regenerating the routes means running the script again within OSRM's usage policy: `npm run -w api build-routes`
  does nothing if the file exists, `-- --force` asks again, and a failed request writes nothing.
- The public server only offers the **car** profile: bikes and motorcycles follow car routes, at their own speed.
- A route is used for an order only if it ends within 60 m of the destination and starts within 150 m of the driver;
  otherwise the driver stays still and the simulator says so, rather than inventing a path. After a delivery the
  driver stays at the address: driving a route backwards would ignore one-way streets.

## Alternatives considered

- **Querying OSRM on every run:** always fresh, but loads a free shared server and needs network.
- **Hand-drawn or random paths:** no external dependency, but markers would cross blocks and buildings.
- **A self-hosted OSRM:** full control, but a large download and a service to run for eight routes.
