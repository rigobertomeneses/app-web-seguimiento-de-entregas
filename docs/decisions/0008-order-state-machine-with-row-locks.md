# 0008. Order status as a state machine, enforced in one place with row locks

- Status: proposed (not implemented yet)
- Date: 2026-12-14

## Context

Two actors and one background job change the same order: the dispatcher assigns, reassigns or cancels; the driver
picks up, starts and delivers; the assignment job assigns automatically
([ADR 0002](0002-queues-with-pg-boss-on-postgresql.md)). Without one rule, a cancellation and a pickup can both
succeed, or two assignments can give one driver two orders.

## Decision

- **Allowed transitions only:** `created → assigned → picked_up → in_transit → delivered`, plus `cancelled` and
  `failed` from the statuses the transition table allows. The dispatcher can **unassign** (`assigned → created`) and
  reassign before `picked_up`. The full table lives in [database](../database.md) and [flows](../flows.md).
- **One module validates every transition**, used by REST handlers and by queue jobs alike. Nothing writes the status
  column directly.
- **Each transition runs in a transaction with `SELECT … FOR UPDATE`** on the order row (and on the driver row when
  assigning), checks the current status and an increasing `version`, writes the change and a history row, and only
  after the commit emits the event.
- **One active order per driver.** An assignment checks under the lock that the driver is available, and a partial
  unique index on active orders per driver backs it in the database.
- An invalid transition returns **`409`** with a stable `code` ([api](../api.md)); clients translate the `code`.

## Consequences

- Two simultaneous assignments of the same driver or the same order: one wins, the other gets `409`.
- Every change leaves a history row with actor, previous and new status, reason and time.
- Events carry `version`, so a client can ignore an event older than the state it already has.
- **It does not guarantee** fairness between dispatcher and job: whoever takes the lock first wins.
- **It does not guarantee** multi-stop trips: one active order per driver is a simplification of the MVP.
- **Not verified yet:** the concurrency test with two simultaneous assignments.

## Alternatives considered

- **Free status field:** simplest, and the source of every inconsistency described above.
- **Optimistic locking only (a `version` check without `FOR UPDATE`):** enough for one row, but assignment touches the
  order and the driver, and the losing writer would need retries.
- **Several active orders per driver:** realistic for batched trips, but makes «available» and assignment much harder;
  out of the MVP.
- **A state-machine library:** the table is small enough to read in one function.
