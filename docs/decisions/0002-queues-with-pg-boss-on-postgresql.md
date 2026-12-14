# 0002. Background jobs with pg-boss on PostgreSQL

- Status: accepted (implemented with pg-boss 12.42; queues, schedule and the full job cycle measured against PostgreSQL 16 on the development machine)
- Date: 2026-12-14

## Context

Some work must not run inside the request that triggers it, and must survive a restart of the API:

- **Automatic assignment:** find the nearest available driver for a new order and assign it.
- **Lost signal:** a driver with no position for more than 60 seconds becomes `offline` and stops receiving
  assignments.
- **Simulated notifications:** messages to the customer that the MVP only writes to a log.

These jobs need retries and must be safe to run twice. Redis is not part of the environment, and PostgreSQL already
is ([ADR 0004](0004-postgresql-without-postgis.md)).

## Decision

- **pg-boss** as the job queue, in its own schema of the project's database.
- Each job carries an **idempotency key** (for example the order id for an assignment), and its handler checks the
  current state before acting, so a retry or a duplicate does nothing harmful.
- Assignment still goes through the order state machine and its row lock
  ([ADR 0008](0008-order-state-machine-with-row-locks.md)): the queue decides *when* it runs, not *whether* the
  transition is valid.
- Failed jobs are retried with a limit and back-off; a job that exhausts its retries leaves the order unassigned and
  tells the dispatcher with `assignment:failed` ([flows](../flows.md)).
- The lost-signal check runs as a scheduled job that compares each driver's last position time with the threshold.

Measured in a throwaway spike: pg-boss 12.42.0 requires Node 22.12 or later, is an ES module without a default export
(`import { PgBoss } from 'pg-boss'`) and can be instantiated. Starting it, creating its schema and running jobs were
**not** checked, because no database was available.

- **Queues as created on start** (`api/src/jobs/queues.ts`): `assign-order` with policy `exclusive` (one waiting or
  running job per order through `singletonKey`; 3 retries with backoff, and after the last one the order gets
  `assignment_failed`), `driver-heartbeat` with policy `stately` (a slow pass absorbs the next ticks instead of piling
  them up; no retries) scheduled every 15 seconds with `precision: 'second'`, and `notify` (`standard`, 5 retries). A
  queue whose stored policy differs from the code stops the start with a clear message: pg-boss cannot change it.
- **Threshold:** strictly more than 60 seconds without a sign of life.
- **Worker of `assign-order`:** one job per fetch, a fetch every 0.5 s, fetching again at once while jobs keep coming,
  two local workers. The defaults (a fetch every 2 s, one worker) made a burst of 30 orders wait up to 30 s
  ([measurements](../realtime.md#automatic-assignment)).

## Consequences

- One piece of infrastructure: the database that stores orders also stores jobs, and both are backed up together.
- Throughput is bounded by PostgreSQL; the MVP's tens of jobs per minute are far from that limit.
- **It does not guarantee** exactly-once execution: delivery is at least once, which is why every handler is
  idempotent.
- **It does not guarantee** that the 60-second threshold is exact: a driver becomes `offline` at the first check
  after the threshold, not at the second it was crossed.
- **Not verified yet:** `start()`, schema creation and a full job cycle against PostgreSQL 16.

## Alternatives considered

- **BullMQ:** mature and fast, but it requires Redis, a second service to install and run.
- **An in-memory queue:** no extra piece, but jobs are lost on restart and retries are ad hoc.
- **Timers and a polling loop inside the API:** the same loss on restart, and no visibility of pending work.
