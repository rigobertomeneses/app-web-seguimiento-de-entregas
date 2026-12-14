---
name: ask-questions
description: Brings every open decision about the current work to the surface and settles it in one interactive round, with concrete options, what each one costs and a recommendation. Use when asked "any questions?", before a plan is approved, or when the work is about to rest on something nobody confirmed.
---

# Ask questions

Settle what is still undecided **in one round**, instead of stumbling on it task by task.

> **Decisions are asked; data is measured.** If opening the code, a `seguimiento_entregas*` database, a simulator run
> or a log answers it, it is not a question: measure it and use the result.

## 1. Gather what is open

Assumptions in the current task, the «out of scope» of the active plan, items marked pending, every «we assume».
Remove whatever can be measured.

## 2. Keep only what changes the work

A question is worth asking only if two answers lead to different work.

| Ask | Decide yourself and say so |
|---|---|
| Scope: what is in and out | A name, a file location |
| What the recipient sees on the public page, and when (position, code, driver name) | The order of two independent tasks |
| Something that reverses an ADR (foreground location, straight-line distance, the ETA rule) | A reversible implementation detail |
| What a dispatcher or a driver is told on screen | What `CLAUDE.md` or an ADR already settles |
| Anything irreversible: schema, deleting positions, published content | |

## 3. Ask interactively

- Use the interactive question tool, not a paragraph of questions.
- **Recommended option first**, marked «(Recommended)».
- 2 to 4 real options, each with its cost, the bad part included.
- If an option contradicts an ADR, say which one.
- At most 4 questions per round; decide the rest with stated defaults.

## 4. After the answers

Write each answer where the decision lives (the plan's decision log, or a new ADR if it is hard to reverse) with its
reason. If an answer reverses earlier behaviour, find the test or guard that protected it and change it on purpose.
