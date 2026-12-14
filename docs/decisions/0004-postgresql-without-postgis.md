# 0004. PostgreSQL without PostGIS, and straight-line distance for «nearest»

- Status: proposed (not implemented yet; no connection to the database has been made)
- Date: 2026-12-14

## Context

The project stores orders, drivers, every position a driver sends, status history and jobs
([ADR 0002](0002-queues-with-pg-boss-on-postgresql.md)). The development PostgreSQL 16 server is shared with other
projects and has no PostGIS extension. The only spatial question the MVP asks is «which available driver is nearest to
this pickup point», over at most a few dozen drivers.

## Decision

- **PostgreSQL 16** with **Drizzle ORM** and **versioned SQL migrations**. One owner writes the schema and the
  migrations ([ADR 0005](0005-monorepo-with-shared-zod-contracts.md)).
- **Coordinates as two `double precision` columns** (`lat`, `lng`) with check constraints on their ranges; no geometry
  types.
- **«Nearest» is the straight-line (haversine) distance** between each available driver's last position and the
  pickup point. Distance along streets is not computed
  ([ADR 0010](0010-eta-as-an-approximation.md) covers the estimated time).
- **Every database name starts with `seguimiento_entregas`**, under the project's own role; the tests refuse to create
  or empty a database without that prefix ([database](../database.md)).
- The MVP has no contact between customer and driver (no phone, no chat).

## Consequences

- Cloning and running needs a plain PostgreSQL 16, no extension.
- The positions table grows quickly (about one row per driver per second while on shift); it is indexed by driver and
  sequence number, and the MVP keeps everything without a retention job.
- **It does not guarantee** that the nearest driver is the fastest to arrive: a river, a highway or one-way streets can
  make a closer driver slower.
- **It does not guarantee** spatial queries at scale: with thousands of drivers a spatial index would be needed.
- **It does not guarantee** safety outside the tests: the prefix guard protects the code path the tests run; a manual
  script can still reach any database the role can.

## Alternatives considered

- **PostGIS:** the right tool for spatial queries, but not installed on the shared server and not needed for a few
  dozen distances.
- **Distance along streets with a routing service:** more accurate, but needs a routing server or a paid API on every
  assignment; street routes exist only for the simulator
  ([ADR 0011](0011-simulator-routes-precomputed-with-osrm.md)).
- **MySQL:** workable, but the queue relies on PostgreSQL ([ADR 0002](0002-queues-with-pg-boss-on-postgresql.md)).
- **SQLite:** simplest to clone, but the queue and the concurrent writes of several drivers need a server engine.
