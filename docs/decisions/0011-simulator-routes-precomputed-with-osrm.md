# 0011. Simulator routes precomputed once with OSRM and stored as GeoJSON

- Status: proposed (not implemented yet; no route has been requested yet)
- Date: 2026-12-14

## Context

The demo needs eight fictitious drivers moving along real streets, so that the panel shows movement without phones.
Following real streets requires routes from a routing engine. The public OSRM demo server is free but meant for light
use, and the demo should run without network access to anything but the map tiles.

## Decision

- **Routes are requested once** from the public OSRM server, a handful of requests in total, by a script run by hand,
  and stored in the repository as **GeoJSON** files.
- **`npm run simulate`** reads those files and sends positions for eight drivers through the same API the app uses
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
- Regenerating the routes means running the script again within OSRM's usage policy.

## Alternatives considered

- **Querying OSRM on every run:** always fresh, but loads a free shared server and needs network.
- **Hand-drawn or random paths:** no external dependency, but markers would cross blocks and buildings.
- **A self-hosted OSRM:** full control, but a large download and a service to run for eight routes.
