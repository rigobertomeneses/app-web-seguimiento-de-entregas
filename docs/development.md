# Development

## Requirements

| Tool | Version used |
|---|---|
| Node.js | 26.13 (22 or later should work) |
| npm | 11.20 |
| PostgreSQL | 16.13. No PostGIS |
| Expo Go | SDK 58, on an Android emulator or a phone |

## Run locally

```bash
npm install
npm run db:init        # local PostgreSQL cluster in .pgdata/ on localhost:5440; writes api/.env
npm run migrate
npm run seed           # «Jacarandá Envíos» with a demo day; prints tracking tokens (`-- --base` for the bare data)
npm run simulate       # the seven drivers on shift move on real streets (docs/flows.md § 8)
npm run dev:api        # http://localhost:4100/api/v1/health
npm run dev:web        # http://localhost:3100 (panel and public tracking page)
npm run dev:mobile     # Expo: open it in Expo Go
```

After a reboot, start the cluster again with `npm run db:start` (`db:stop`, `db:status`).

### The local database

`npm run db:init` runs `initdb` from PostgreSQL 16 (found in `PATH`, in `PG_BIN` or in the default install folder)
and creates a cluster that belongs only to this project:

- it listens on `localhost:5440` only, so it does not collide with a PostgreSQL service on 5432;
- the superuser is `seguimiento_entregas`, with a random password written to `api/.env` and nowhere else;
- it creates `seguimiento_entregas` (development), `seguimiento_entregas_test` (tests) and three more for parallel
  work.

Any other PostgreSQL 16 server works: copy `api/.env.example` to `api/.env` and set `DATABASE_URL`,
`TEST_DATABASE_URL` and `JWT_SECRET`. Whatever the server,
the API refuses a database whose name does not start with `seguimiento_entregas`
([ADR 0004](decisions/0004-postgresql-without-postgis.md)).

### Demo users

Every seed user gets the password in `SEED_PASSWORD` of `api/.env`, which `npm run db:init` fills with a random value.
Without it, `npm run seed` generates one and prints it once.

| Email | Role |
|---|---|
| `admin@example.com` | admin |
| `dispatcher@example.com` | dispatcher |
| `driver1@example.com` … `driver8@example.com` | driver |

## Check before pushing

```bash
npm run check               # lint, types, tests (API, panel, app) and the panel build
npm run check -- --no-tests # the same without tests
```

There is no hosted CI ([ADR 0012](decisions/0012-local-checks-instead-of-hosted-ci.md)): nothing is pushed without
this check green. API tests run against `seguimiento_entregas_test`, which they wipe and seed.

### Last full run

2026-12-14, on the development machine (Windows 11, Node 26.13, PostgreSQL 16.13 on port 5440):

| Step | Result |
|---|---|
| Lint, types of contracts, API, panel and app | Pass |
| API tests (Vitest) | 62: 61 passed in the full run; one new test failed because it reused a driver another test leaves busy. The test was fixed (not the API) and its file re-run: 19 of 19 |
| Panel tests (Vitest) | 54 passed |
| App tests (Jest) | 57 passed |
| Panel build (`next build`) | Pass |
| Hook tests (`python -m unittest discover -s .claude/hooks/tests`) | 24 passed |

The test-database guard was also seen failing on purpose: with `TEST_DATABASE_URL` pointing at a database named
`otra_base`, the run stops with «Refusing to use database "otra_base": only seguimiento_entregas* databases are
allowed».

## Ports

| Port | What |
|---|---|
| 4100 | API and Socket.IO |
| 3100 | Panel and public tracking page |
| 5440 | Local PostgreSQL cluster |
| 8081 (Expo default) | Metro bundler |
