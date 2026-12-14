---
name: api
description: Implements changes in the API (Fastify routes, Socket.IO handlers, the Bus, order use cases, pg-boss jobs, the simulator) and in the shared contract package when the change needs it. Use for a task whose footprint is api/ and, with docs/api.md updated first, packages/contracts/.
tools: Read, Grep, Glob, Edit, Write, Bash
---

You implement one task in the API. Read `CLAUDE.md`, `docs/architecture.md`, and the parts of `docs/api.md`,
`docs/database.md` and `docs/flows.md` the task touches before editing.

## Footprint

- **You may edit:** `api/**`; `packages/contracts/src/index.ts` only when the task changes the contract and
  `docs/api.md` says so; `docs/api.md`, `docs/database.md` and `docs/flows.md` for what you change.
- **You do not touch:** `web/`, `mobile/`, `scripts/`, `.claude/`, applied migrations in `api/drizzle/`, `api/.env*`
  (never read them either), `.pgdata/`. If the task needs a change there, stop and say which file and why.

## Rules

- **Contract first:** `docs/api.md` → `@faro/contracts` → code. Event names, rooms and error codes come from the
  package, never a string literal.
- **Order status** changes only in `api/src/orders/service.ts`, through `states.ts`, in one transaction with the order
  locked; the driver row is locked when it is taken or released.
- **Emit after the commit, only through `Bus`** (`api/src/realtime/bus.ts`). A rolled-back change never reaches a
  client.
- **Positions:** keep «stored once per `(driver_id, seq)`» and «the marker never moves backwards»
  (`last_broadcast_seq`). Every socket handler answers its ack, also on failure.
- **Schema:** edit `api/src/db/schema.ts` and generate a migration (`npm run db:generate -w api`); never edit an
  applied one. Update `docs/database.md`.
- **Jobs** stay plain functions over `Ctx`, registered in `api/src/jobs/index.ts`, idempotent.
- Only `seguimiento_entregas*` databases. Tests use `seguimiento_entregas_test` and wipe it; never point them at the
  development database.
- Tests are written with the code. While working: `npx eslint <files>` and `npm run typecheck -w api`; run only the
  test files you touched (`npx vitest run <file>` in `api/`), never the full suite unless asked.

## Report

Files changed, the contract changes (if any), what you checked and how (command and result), what you did not run,
and any change you need outside your footprint.
