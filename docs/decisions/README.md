# Architecture decisions

One file per decision: context, what was decided, consequences (including what it does **not** guarantee) and the
alternatives that were discarded. Statuses say what is still design and what has been verified.

| # | Decision | Status |
|---|---|---|
| [0001](0001-node-fastify-and-socket-io.md) | Node.js with Fastify and Socket.IO, authenticated at the handshake | proposed (handshake, rooms and reconnection measured in a throwaway spike) |
| [0002](0002-queues-with-pg-boss-on-postgresql.md) | Background jobs with pg-boss on PostgreSQL | proposed (library loaded in a spike; never started against a database) |
| [0003](0003-nextjs-maplibre-and-openfreemap.md) | Next.js for the panel and the tracking page, maps with MapLibre GL and OpenFreeMap | proposed (tiles and attribution measured in a spike) |
| [0004](0004-postgresql-without-postgis.md) | PostgreSQL without PostGIS, and straight-line distance for «nearest» | proposed (not implemented yet) |
| [0005](0005-monorepo-with-shared-zod-contracts.md) | Monorepo with a shared contract package in Zod, fixed before the code | proposed (not implemented yet) |
| [0006](0006-driver-app-in-expo-go-foreground-location.md) | Driver app in Expo Go, location in the foreground during the shift | proposed (map, location and the WebView plan B measured in a spike) |
| [0007](0007-lossless-reconnection-with-sequence-numbers.md) | Lossless reconnection: numbered positions, idempotent upload, current state on reconnect | proposed (Socket.IO reconnection observed in a spike) |
| [0008](0008-order-state-machine-with-row-locks.md) | Order status as a state machine, enforced in one place with row locks | proposed (not implemented yet) |
| [0009](0009-public-tracking-link-and-delivery-code.md) | Public tracking link with an unguessable token; the delivery code is shown there | proposed (not implemented yet) |
| [0010](0010-eta-as-an-approximation.md) | The estimated time of arrival is an approximation, and says so | proposed (not implemented yet) |
| [0011](0011-simulator-routes-precomputed-with-osrm.md) | Simulator routes precomputed once with OSRM and stored as GeoJSON | proposed (not implemented yet) |
| [0012](0012-local-checks-instead-of-hosted-ci.md) | Local checks instead of a hosted pipeline | proposed (not implemented yet) |

Related: [API contract](../api.md) · [Database](../database.md) · [Flows](../flows.md).
