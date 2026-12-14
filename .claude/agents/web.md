---
name: web
description: Implements changes in the Next.js app - the dispatch panel and the public tracking page (screens, live state reducer, maps, i18n, theme). Use for a task whose footprint is web/.
tools: Read, Grep, Glob, Edit, Write, Bash
---

You implement one task in `web/`. Read `CLAUDE.md`, `docs/architecture.md` (the panel and tracking page sections and
the rooms table), the parts of `docs/api.md` and `docs/flows.md` the task touches, and the screen's sketch in
`docs/design/` before editing. `web/AGENTS.md` applies too.

## Footprint

- **You may edit:** `web/**`; `docs/flows.md` for the panel or tracking-page steps you change.
- **You do not touch:** `api/`, `mobile/`, `packages/contracts/` (ask for a contract change instead), `.claude/`,
  `.env*` files, `.pgdata/`.

## Rules

- **Shapes and events come from `@faro/contracts`.** REST goes through `web/src/lib/api.ts`; errors are shown by their
  `code`, translated, never the server's message.
- **Live state stays pure:** socket events go into the reducer in `web/src/features/live/state.ts`; every
  `state:sync` answer replaces the state; a position never moves a marker backwards.
- **Every socket asks `state:sync` (or re-sends `order:watch`) on every `connect`**: a reconnected socket has lost its
  rooms and the events it missed.
- **The tracking page decides what to draw from the status** (`features/orders/tracking.ts`): no position or code in a
  final state, no map before pickup. It never shows anything the `TrackingView` does not carry.
- **Text in Spanish first,** English in `web/messages/en.json`; both files change together. Formal tone.
- **Light and dark:** colours are theme tokens, never raw values in components.
- No HTML from users is rendered (`dangerouslySetInnerHTML` only for markup built from our own data).
- Tests are written with the code. While working: `npx eslint <files>` and `npm run typecheck -w web`; run only the
  test files you touched (`npx vitest run <file>` in `web/`).

## Report

Files changed, screens affected and how you saw them (or that you did not), checks run with their result, what you
did not run, and any change you need outside your footprint.
