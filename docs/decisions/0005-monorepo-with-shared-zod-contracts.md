# 0005. Monorepo with a shared contract package in Zod, fixed before the code

- Status: accepted (implemented: npm workspaces with `@faro/contracts` used by the API, the panel and the app)
- Date: 2026-12-14

## Context

Three clients (panel, app, public page) and one API exchange REST bodies and real-time events. If each side writes its
own types, they drift: a renamed field or a new status breaks a client silently. The work is also split between
several contributors working at the same time, which only works if the contract and the database schema have a single
owner and are settled first.

## Decision

- **One repository with npm workspaces:** `api/`, `web/`, `mobile/` and `packages/contracts/`.
- **`packages/contracts`** holds Zod schemas for every REST request and response, every Socket.IO event payload, the
  error shape `{ message, code, errors? }` and the enumerations (order and driver statuses). TypeScript types are
  inferred from them; the API also uses them to validate its routes.
- **The contract is written first**, in [api.md](../api.md) and in `packages/contracts`, before parallel work starts.
  A change to the contract goes to `api.md` first, then the package, then the code.
- **The database schema and migrations have one owner**; other contributors ask for changes instead of adding
  migrations ([database](../database.md)).

## Consequences

- A field renamed in the contract fails the type check of every client that uses it.
- Payloads received from the network are parsed with the same schema on both ends, not just typed.
- **It does not guarantee** that `api.md` and the package say the same thing: that is a review rule, not a check.
- **It does not guarantee** compatibility with an older app already installed on a phone: the MVP has no versioned
  events.
- **Not verified yet:** that the app's bundler (Metro) resolves the workspace package without extra configuration.

## Alternatives considered

- **Three repositories:** independent releases, but the contract would have to be published as a package or copied.
- **Copied types:** quick at first, then the source of silent drift.
- **OpenAPI generated from the API:** covers REST but not Socket.IO events, which are half of the contract.
- **Designing the contract on the go:** fine for one person, but parallel work would collide on shapes and migrations.
