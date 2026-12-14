# 0012. Local checks instead of a hosted pipeline

- Status: accepted (implemented as `npm run check`; the full run happens once before publishing)
- Date: 2026-12-14

## Context

The integration tests need a PostgreSQL and the real-time tests need the API running with Socket.IO. A hosted runner
would need a database service and a setup the project does not otherwise use, and the repository has no deployment.
What is most worth testing is the reconnection logic ([ADR 0007](0007-lossless-reconnection-with-sequence-numbers.md))
and the state machine ([ADR 0008](0008-order-state-machine-with-row-locks.md)).

## Decision

- **One command from the repository root, `npm run check`,** runs every workspace's checks: lint, types, tests and
  builds.
- **API:** Vitest, unit and integration, against the `seguimiento_entregas_test` database, including Socket.IO events
  received by a real client. The test setup refuses a database without the prefix
  ([ADR 0004](0004-postgresql-without-postgis.md)).
- **Panel:** Vitest for logic and components.
- **App:** lint, types and Jest for the logic without screens (the position queue).
- Nothing is pushed unless the command is green. There is no `.github/workflows/`.

## Consequences

- No status badge; green depends on whoever ran the command, and the development guide says how.
- **It does not guarantee** that every commit was checked: it is a rule, not an enforced gate.
- **It does not guarantee** end-to-end behaviour in a browser or on a device: there are no browser or device
  automation tests, and the emulator outage test is run by hand.
- Adding a hosted pipeline later means calling the same command with a PostgreSQL service.

## Alternatives considered

- **GitHub Actions with a PostgreSQL service container:** possible, but adds a runner setup the project does not
  otherwise need.
- **Tests on SQLite or an in-memory database:** a different engine; row locks and `ON CONFLICT` would behave
  differently, and those are exactly what the tests must prove.
- **End-to-end tests in a browser or with a mobile automation tool:** valuable, but not part of the MVP.
