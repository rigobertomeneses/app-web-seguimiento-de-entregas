---
name: progress-report
description: Reports how an active plan is going - what is done, what is left and the percentage, overall and per phase - with own pending items and items waiting on the owner listed apart. Read-only. Use when asked "how far along are we?", "what is left?", "what percentage?".
---

# Progress report

A quick, approximate answer to **what is done, what is left and how much**. It reads the plan and changes nothing.

## Steps

1. Find the plan worked on in this session, or the most recently modified progress board in the plans folder.
2. Count now, from the files: checklist items `[x]` over the total, per phase and overall. A phase with an open item
   is never 100 %.
3. Answer in this shape:

```
<plan> — ≈ 58 %  ████████████░░░░░░░░  23/40
F1 Contract and API    100 %  ████████████████████
F2 Panel                75 %  ███████████████░░░░░  (left: order detail route)
F3 Driver app           20 %  ████░░░░░░░░░░░░░░░░  (waiting: a run on a phone)
```

4. Two short lists: **pending on our side** and **waiting on the owner** (approvals, a device, a decision).
5. One line with the resume point as the plan states it.

If the board and the phase files disagree, say so and report both numbers.
