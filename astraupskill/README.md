# GlobGame: learn CRUD by publishing a daily puzzle

This course follows a complete vertical feature through a Next.js application: an author creates a puzzle draft, edits its categories, resolves stale saves, publishes an immutable edition, and archives it later. The public game reads published data through Prisma and PostgreSQL. Its browser session has a separate persistence boundary, so one project teaches both server transactions and local recovery.

Begin with the [project README](../README.md) and a fresh learning database. Generate an author token for your own local server; the studio keeps the entered token only in memory. Open `/studio`, create a title and date, and enter four categories of four words. Every word must be unique across the sixteen-word puzzle, ignoring case. Add a final theme connecting the categories. Save the draft and verify that its version changes only after a successful response.

A useful first puzzle groups programming concepts: HTTP methods, SQL operations, test types, and data structures. Choose words that are genuinely distinct; a duplicated “update” across two categories should be rejected because players need an unambiguous board. Describe the learning objective in a separate engineering note, then use the application to test the puzzle itself.

Follow [the codebase map](01-CODEBASE-MAP.md) to trace the editor through its route, runtime validation, transaction, and database constraints. Read [the core concepts](02-CONCEPTS.md), then reproduce [the worked change](03-WORKED-CHANGE.md). Run the failure experiments in [testing and debugging](04-TESTING-AND-DEBUGGING.md) before attempting [the practice tasks](05-PRACTICE.md). Use [the review guide](06-SOLUTIONS-AND-REVIEW.md) after writing your own implementation, and finish with [the trace lab](07-TRACE-LAB.md).

The progression should produce evidence rather than only notes. For each session, record a small change, the invariant it preserves, an observed failure case, and a passing check. For example: “A stale version returns a conflict before category replacement, so the other author's committed words remain intact.” That explanation connects user behavior to the transaction boundary.

Publication is deliberately consequential: an edition's words, date, and locale become permanently read-only. Archive hides it from public play while retaining its history. Only never-published drafts without results can be deleted. This makes lifecycle rules concrete without pretending that every record should support unrestricted updates forever.

The author token is a local workshop access mechanism, not a multi-user account system. The browser receives puzzle relationships and can inspect answers; there is no protected leaderboard or server grading claim. [Verification](VERIFICATION.md) records what was executed and what remains a practice extension.

## Prerequisites

- JavaScript: `async`/`await`, destructuring, array methods. **This project is plain JavaScript, not TypeScript** - see the note below.
- SQL at the level of "a row, a primary key, a unique constraint". You will read Prisma calls, not write SQL, but you should know what `UPDATE ... WHERE` means.
- HTTP basics: methods, status codes, JSON bodies.
- A local PostgreSQL installation for the database suite (`npm run test:database` starts its own temporary cluster, but it needs the PostgreSQL binaries - set `POSTGRES_BIN` if they are not on `PATH`). The model suite (`npm test`) needs nothing.

You do not need React expertise: the studio component appears twice, and only as the place where a form field lives.

## A note on types

This codebase has **no TypeScript and no runtime schema library**. Every boundary check is hand-written in `src/lib/puzzles/validation.js`, which is why that file is worth reading start to finish: it is the whole type system. The upside is that nothing is hidden - you can see exactly which fields are accepted (`object(value, [...])` rejects everything else) and what each bound is. The downside is that nothing is checked until a request arrives, and a typo in a field name is a runtime 400 rather than a red squiggle.

When you have finished here, take one of the TypeScript-and-Zod courses in the learning path next (the Next.js + Prisma + Zod ones) and compare: the same invariants, expressed once as a schema that also produces the static type. Knowing which parts of `validation.js` a schema library would have written for you - and which parts (the case-insensitive uniqueness across all sixteen words, the real-calendar-day check) it would not - is the point of doing both.

## Chapters and time

| # | File | Time |
|---|---|---|
| 1 | [01-CODEBASE-MAP.md](01-CODEBASE-MAP.md) | 20 min |
| 2 | [02-CONCEPTS.md](02-CONCEPTS.md) - concurrency, status mapping, **glossary** | 30 min |
| 3 | [03-WORKED-CHANGE.md](03-WORKED-CHANGE.md) - `updatePuzzle` in full, predict-then-run | 40 min |
| 4 | [04-TESTING-AND-DEBUGGING.md](04-TESTING-AND-DEBUGGING.md) - the rollback test, three failure drills | 45 min |
| 5 | [05-PRACTICE.md](05-PRACTICE.md) - four warm-ups (two need only `npm test`), three core tasks, three stretch tasks | 1 h for the warm-ups, days for the rest |
| 6 | [06-SOLUTIONS-AND-REVIEW.md](06-SOLUTIONS-AND-REVIEW.md) - a complete worked answer, then review notes | 45 min |
| 7 | [07-TRACE-LAB.md](07-TRACE-LAB.md) | 30 min |
| 8 | [VERIFICATION.md](VERIFICATION.md) | 20 min |

Reading and the warm-ups: about five hours. The core tasks are the actual course.
