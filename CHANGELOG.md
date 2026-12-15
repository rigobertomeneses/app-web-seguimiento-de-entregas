# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-14

### Added

- API (Fastify 5, Socket.IO 4, Drizzle, PostgreSQL 16): JWT sign-in for admin, dispatcher and driver, orders with a
  single transition table under row locks, one active order per driver, automatic assignment to the nearest free
  driver, driver shifts, idempotent numbered positions, `state:sync` on every connection, server-assigned rooms.
- Background jobs with pg-boss: automatic assignment, the 60-second «no signal» heartbeat and simulated notices.
- Public tracking link: a 32-byte token stored as SHA-256, a page that shows only what each state allows, and a
  4-digit delivery code locked after three wrong attempts.
- Dispatch panel and public tracking page (Next.js 16, MapLibre GL with OpenFreeMap): live map, orders, drivers, new
  order with candidates, order detail with timeline and route; Spanish and English, light and dark.
- Driver app (Expo SDK 58): shift with a location rationale, a local position queue that survives network cuts,
  deliveries, delivery code, failure with a reason, history and profile.
- Simulator on routes precomputed once with OSRM (OpenStreetMap data, ODbL), a demo day in the seed, and a
  measurement script for latency, network cuts and the assignment queue.
- Docs (architecture, flows, API, database, real-time measurements, 12 ADRs, sketches, references), `CLAUDE.md` with
  agents, skills and a guard hook, and `npm run check`.

### Fixed

- Deadlock between a delivery and a position upload of the same driver: orders are now locked with
  `FOR NO KEY UPDATE`.
- The automatic-assignment queue served one order every two seconds with pg-boss defaults; the worker now drains a
  burst at once.
- The panel's «Terminados» tab emptied on reload; the day's finished orders now come by REST after each sync.
