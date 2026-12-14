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
| Run | `npm run dev:api` (4100), `npm run dev:web` (3100), `npm run dev:mobile` |
| Lint | `npx eslint <paths>` |
| Types | `npm run typecheck -w <workspace>` |
| Tests | `npm run test -w api` (Vitest, test database), `-w web` (Vitest), `-w mobile` (Jest) |
| Everything | `npm run check` |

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

See `.claude/agents/` and `.claude/skills/`. Reviewers are read-only: they report, they do not edit.
