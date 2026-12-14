# Architecture decisions

One file per decision: context, what was decided, consequences (including what it does **not** guarantee) and the
alternatives that were discarded. Statuses say what is still design and what has been verified.

| # | Decision | Status |
|---|---|---|
| [0001](0001-node-fastify-and-socket-io.md) | Node.js with Fastify and Socket.IO, authenticated at the handshake | accepted |
| [0002](0002-queues-with-pg-boss-on-postgresql.md) | Background jobs with pg-boss on PostgreSQL | accepted |
| [0003](0003-nextjs-maplibre-and-openfreemap.md) | Next.js for the panel and the tracking page, maps with MapLibre GL and OpenFreeMap | accepted |
| [0004](0004-postgresql-without-postgis.md) | PostgreSQL without PostGIS, and straight-line distance for «nearest» | accepted |
| [0005](0005-monorepo-with-shared-zod-contracts.md) | Monorepo with a shared contract package in Zod, fixed before the code | accepted |
| [0006](0006-driver-app-in-expo-go-foreground-location.md) | Driver app in Expo Go, location in the foreground during the shift | accepted |
| [0007](0007-lossless-reconnection-with-sequence-numbers.md) | Lossless reconnection: numbered positions, idempotent upload, current state on reconnect | accepted |
| [0008](0008-order-state-machine-with-row-locks.md) | Order status as a state machine, enforced in one place with row locks | accepted |
| [0009](0009-public-tracking-link-and-delivery-code.md) | Public tracking link with an unguessable token; the delivery code is shown there | accepted |
| [0010](0010-eta-as-an-approximation.md) | The estimated time of arrival is an approximation, and says so | accepted |
| [0011](0011-simulator-routes-precomputed-with-osrm.md) | Simulator routes precomputed once with OSRM and stored as GeoJSON | accepted |
| [0012](0012-local-checks-instead-of-hosted-ci.md) | Local checks instead of a hosted pipeline | accepted |

Related: [API contract](../api.md) · [Database](../database.md) · [Flows](../flows.md).
