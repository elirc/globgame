# GlobGame interview pack

GlobGame is a Next.js 16 + Prisma + PostgreSQL daily word puzzle studio. An author writes a mini puzzle (four categories of four words), saves drafts against an optimistic version counter, publishes an edition that becomes immutable, and archives it later. Players fetch the published edition through `/api/puzzles/daily` and solve it in a browser session stored locally.

## The pitch

"I built the authoring half of a daily puzzle game: a Next.js route layer over Prisma and PostgreSQL where every editor save is a conditional write. Saving a stale draft never silently overwrites another author's words, publication freezes an edition permanently, and an audit row is written inside the same transaction as the update, so a failed audit rolls the whole edit back. The invariants are proven by a PostgreSQL suite that runs two concurrent saves from the same version and asserts exactly one winner, final version 2 and exactly two audit rows."

## Target stacks

The code is plain JavaScript (no TypeScript, no Zod): `src/lib/puzzles/validation.js` is the entire type system. That maps cleanly onto Node/Express + Prisma or Next.js App Router roles, and onto ASP.NET Core + EF Core roles if you translate `updateMany` + `where: { version }` into a `[Timestamp]`/`rowversion` concurrency token and `InputError` into a `ProblemDetails` exception filter.

## Two-week plan

- Days 1-3: read [01-INTERVIEW-QUESTIONS.md](01-INTERVIEW-QUESTIONS.md) with the source open; answer out loud, then check.
- Days 4-5: rehearse [02-STORIES-AND-RESUME.md](02-STORIES-AND-RESUME.md) until the 60-second summary needs no notes.
- Days 6-8: work [03-CODE-READING-DRILL.md](03-CODE-READING-DRILL.md) timed, screen shared with a friend if possible.
- Days 9-11: do [04-TAKE-HOME.md](04-TAKE-HOME.md) for real, against `npm test`.
- Days 12-13: [05-SYSTEM-DESIGN-FOLLOWUPS.md](05-SYSTEM-DESIGN-FOLLOWUPS.md), one question per sitting, sketch the diagram from memory.
- Daily throughout: [06-FLASHCARDS.md](06-FLASHCARDS.md).

Honesty rule: the author token is a single shared workshop secret, not accounts; the client receives the answer groups, so it is not an anti-cheat boundary. Say so when asked. Both limits are in `astraupskill/VERIFICATION.md`.
