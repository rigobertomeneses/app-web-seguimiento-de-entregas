---
name: document
description: Documents on both sides after a piece of work - the plan in progress (checks with their evidence, progress, next step) and this repository's docs (what was built, what it guarantees, what it does not, what was not verified) - and deletes what the change made false. Use when closing a task or phase, before handing off, or when a decision appears that the code alone does not explain.
---

# Document

Write what **cannot be read from the code**, and **delete what stopped being true**.

> The docs are not a commit log. They say why, what is guaranteed, what is not, and how to run it.

## Two sides, every time

| Side | Where | What |
|---|---|---|
| The plan | Outside the repository: board, phase files | Each finished check with its evidence, measured progress, the resume point |
| The repository | `docs/`, `CLAUDE.md`, `README.md`, `CHANGELOG.md` | How the system works now, its limits, what was **not** verified |

Plans, tasks, phases and decision ids of a plan are never named in the repository: its docs describe the system, not
how it was built.

## What goes where

| You did | It goes to |
|---|---|
| An endpoint, a Socket.IO event, a room, a shape or an error code | `docs/api.md` **before** the code, then `packages/contracts/src/index.ts` |
| A table, column, index, migration or a change to the order states | `docs/database.md` |
| A step-by-step behaviour a person follows (dispatcher, driver, recipient) | `docs/flows.md` |
| A new piece, a change in the path of a position, or in what a piece guarantees | `docs/architecture.md`, with «guarantees» / «does not guarantee» / «not verified» |
| A command, port, environment variable or simulator option | `docs/development.md`, the commands table in `CLAUDE.md`, and `docs/flows.md §8` for `SIM_*` |
| A decision with alternatives | `docs/decisions/NNNN-title.md`, and its line in `docs/decisions/README.md` |
| A screen's look | Its sketch in `docs/design/` first |
| A latency or reconnection number | Only from a run, with its conditions (see `measure-latency`) |
| A user-visible change | `CHANGELOG.md` under `[Unreleased]` |
| A trap that was expensive to find | A comment at the exact line and a sentence in the docs |

## Rules

1. **Evidence only.** «Works», «verified» or a number come from something run now, and say where (simulator, Android
   emulator, local database).
2. **Updating means deleting too.** Search for every name, path, command, constant and «not yet» the change touched,
   including ADR statuses.
3. **Say what was not verified**: tests written but not run, a phone path tried only in the emulator.
4. **A guard never seen failing is not a guard yet.**
5. **No residue**: latency CSVs, test databases and temporary files are removed or named in the hand-off.
6. **Nothing private**: no paths of a personal machine, hostnames, IPs, real names or emails, tokens or the contents
   of `api/.env`.
7. **Write for someone who arrives in six months** and never saw this conversation. English, formal, no emojis.

## Status marks (plan side)

done, with evidence · partial, says what is missing · waiting on someone · not started · blocked, by what ·
cancelled, with why.

## Hand-off

Both sides reported apart, the files touched and the ones read without changes, what was false and got fixed, what
is still pending (yours and the owner's), and one line on residue. Commit or push only when asked.
