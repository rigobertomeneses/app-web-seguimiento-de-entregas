---
name: plan
description: Turns a request into a written, resumable plan before any code is touched - the request kept verbatim, decisions with their reasons, one file per phase with its footprint, checks and gates. Use when asked to "plan this" or "analyse first", for changes that cross the contract, the API and a client, touch the order states, the position path or the database schema, or will take more than one session.
---

# Plan

A plan keeps apart three things that tend to blur: **what was asked**, **what was decided**, and **what was built and
checked**. Writing a plan does not approve it, and approving it does not implement it.

## 0. Read the project first

`CLAUDE.md`, `docs/README.md` and the docs it points to for the area you touch: `docs/api.md` for endpoints and
events, `docs/database.md` for tables and order states, `docs/architecture.md` for the position path and the rooms,
and the ADRs behind it. Take the real commands from `docs/development.md`; never invent a database name, a port or a
script.

## 1. Size the plan by risk

| Level | When | What to write |
|---|---|---|
| Light | One workspace, reversible, no contract change | The request and a checklist in one file |
| Standard | The contract and more than one workspace; a migration; the order state machine; the outbox or the socket handlers | Request, plan, one file per phase, a validation table |
| Careful | Anything that can lose positions or leak the tracking link, data migrations, anything published | All of the above plus an explicit gate per risky step |

## 2. Files

Plans live **outside this repository** (they hold progress and decisions in flight, not documentation). A suggested
layout:

```
<plans folder>/YYYY-MM-DD-<topic>/
├── 00-request.md     the request, verbatim; never edited, only appended
├── 01-plan.md        objective, scope in/out, assumptions, decisions, requirements, gates, risks, rollback, estimate
├── 02-progress.md    board: phase, status, % (checks done / total), dated log, resume point
├── 03-validation.md  what is measured per phase and what needs an explicit OK
└── phases/F<N>-<topic>.md   goal, footprint (touches / does not touch), checklist, done when
```

What the plan finds out about the system goes to `docs/` when it is built; the plan only links to it.

## 3. Rules

1. **Planning reads; it does not change anything.** Read code and docs, `git status`/`git log`, read-only queries on
   a `seguimiento_entregas*` database. No edits, migrations, commits or test runs.
2. **Evidence or it did not happen.** A status comes from a command and its output, not from memory.
3. **Gates are separate.** Implementing, migrating a database, running the full suites, rebuilding the simulator
   routes (it calls a public server), committing and pushing are each approved on their own.
4. **The smallest change that solves it**, following the closest module. Each phase names its footprint: which
   workspace (`packages/contracts`, `api`, `web`, `mobile`) and which files it must not touch. Parallel work splits
   by footprint, never two agents on one file.
5. **Contract first.** An endpoint or event change updates `docs/api.md` and `@faro/contracts` in the first phase,
   before the API or a client uses it.
6. **Real time:** a phase that touches the position path, the rooms or the `Bus` says how it keeps «stored once»,
   «never backwards» and «emit after commit», and how it will be checked (a test, the simulator with `SIM_DROP`).
7. **Estimates as ranges** (best, likely, worst).
8. **Ask decisions, measure data** (see `ask-questions`).

## 4. Checks during the work

Lint and types of touched files while working (`npx eslint <paths>`, `npm run typecheck -w <workspace>`); tests are
written with the code and the full `npm run check` runs once at the end. Anything not run is recorded as **not run**,
never as green.

## 5. Stop when

It is unclear which database a command hits · a secret shows up in a file or a log · positions are lost or
duplicated in a run · a flow that worked breaks · the contract, the API and a client disagree.

## 6. Hand-off

The plan's path, the findings that change the decision, «plan written, nothing implemented», and one message the
owner can paste to approve the next step with its gates.
