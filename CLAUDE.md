# CLAUDE.md

Guidance for Claude Code in this repository.

## Project

Faro: live delivery tracking for a fictitious courier, «Jacarandá Envíos». A dispatcher creates orders and assigns
them on a live map (Next.js panel), drivers share their position and move each order through its states (Expo app),
and the recipient follows the order from a public link. Real time goes through Socket.IO; background work through
pg-boss queues on PostgreSQL.

## Stack and commands

npm workspaces: `packages/contracts` (Zod schemas and event types shared by everyone), `api` (Fastify 5, Socket.IO 4,
Drizzle, pg-boss), `web` (Next.js 16, MapLibre GL, next-intl, Tailwind 4), `mobile` (Expo SDK 58, Expo Router,
Redux Toolkit, react-native-maps).

| Task | Command |
|---|---|
| Install | `npm install` |
| Database | `npm run db:init` once, then `npm run db:start` ([development](docs/development.md)) |
| Migrate and seed | `npm run migrate`, `npm run seed` |
| Run | `npm run dev:api` (4100), `npm run dev:web` (3100), `npm run dev:mobile` (Expo Go) |
| Simulate drivers | `npm run simulate` (options in [flows §8](docs/flows.md#8-simulator)) |
| Lint | `npx eslint <paths>` |
| Types | `npm run typecheck -w <workspace>` |
| Tests | `npm run test -w api` (Vitest, test database), `-w web` (Vitest), `-w mobile` (Jest) |
| Everything (before a push) | `npm run check` (`-- --no-tests` to skip the tests) |
| New migration | `npm run db:generate -w api` |

PostgreSQL runs in its own local cluster on port 5440 (`.pgdata/`, managed only by the `db:*` scripts). There is no
hosted CI: `npm run check` must be green before a push ([ADR 0012](docs/decisions/0012-local-checks-instead-of-hosted-ci.md)).
Index of every document: [docs/README.md](docs/README.md); how the pieces fit: [docs/architecture.md](docs/architecture.md).

## Rules

- **The contract comes first.** `docs/api.md` → `packages/contracts/src/index.ts` → code. Event names, rooms and error
  codes come from `@faro/contracts`; never a string literal of your own.
- **Schema changes** go through `api/src/db/schema.ts` and a generated migration (`npm run db:generate -w api`).
  Applied migrations are never edited.
- **Order states** change only through the transition table, inside a transaction with the row locked
  ([database](docs/database.md#order-states)). Emit to clients after the commit, through `Bus`.
- **Only `seguimiento_entregas*` databases.** The config guard refuses other names; do not work around it.
- Follow the existing module pattern before writing something new; no drive-by refactors.
- Tests are written with the code. During a plan, run lint and type checks on touched files; the full suite runs once
  at the end.
- No real people, addresses, phones or credentials. Example data uses `example.com` and the fictitious company.
- User-facing text in Spanish first, English through i18n; formal tone.
- Commit messages: conventional commits in English, short. No AI attribution trailers.
- Decisions that are hard to reverse go to `docs/decisions/` (ADR).

## Agents and skills

Agents in [`.claude/agents/`](.claude/agents/). The three implementers work only inside their footprint; the reviewer
is read-only: it reports, it never edits.

| Agent | Footprint | Use it for |
|---|---|---|
| `api` | `api/`, and `packages/contracts/` when `docs/api.md` changes first | Routes, socket handlers, `Bus`, order use cases, jobs, simulator |
| `web` | `web/` | Dispatch panel and public tracking page |
| `mobile` | `mobile/` | Driver app: screens, outbox, socket client, permissions |
| `reviewer` | Read-only | Any change, before committing |

Skills in [`.claude/skills/`](.claude/skills/): `run-locally`, `simulate`, `measure-latency`, `plan` (plan before
code), `ask-questions`, `document`, `progress-report`.

[`.claude/settings.json`](.claude/settings.json) denies reading `api/.env`, asks before a push or `dropdb`, and runs
one hook, [`.claude/hooks/guard.py`](.claude/hooks/guard.py), before shell and file tools: it denies reading or
writing `.env` files (`.env.example` is fine), writing inside `.pgdata/`, commands aimed at a database outside
`seguimiento_entregas*`, staging secrets and force-pushes to `main`, and asks before destructive SQL. It needs Python
on the PATH; if it breaks it lets the call through. Tests: `python -m unittest discover -s .claude/hooks/tests`.
