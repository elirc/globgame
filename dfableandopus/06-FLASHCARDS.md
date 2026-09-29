# Flashcards: GlobGame

| Question | Answer |
|---|---|
| Which four Prisma models exist? | `Puzzle`, `PuzzleGroup`, `GameResult`, `PuzzleAudit` (`prisma/schema.prisma:21, 42, 62, 80`) |
| What is the composite unique key on `Puzzle`? | `@@unique([locale, size, date, type])`, line 39 |
| What is the composite unique key on `PuzzleGroup`? | `@@unique([puzzleId, level, groupIndex])`, line 59 |
| Which model has no foreign key, and why? | `PuzzleAudit`: it is retained after draft deletion, so a cascade would erase the record of the deletion |
| What is the default value of `Puzzle.version`? | `1` (`@default(1)`, schema line 31) |
| Which Prisma call performs the optimistic write? | `tx.puzzle.updateMany` at `src/lib/puzzles/authoring.js:106` |
| What is the exact `where` of that write? | `{ id, version, publishedAt: null, isPublished: false }` |
| How is the version incremented? | `version: { increment: 1 }` in the same statement, never computed in JavaScript |
| What happens when `changed.count !== 1`? | `throw new InputError("Puzzle changed while saving.", 409)` (`authoring.js:115-116`) |
| What does `current()` add that the predicate does not? | Message quality: 404 for missing, and the long 409 "Puzzle changed. Keep your draft and load current data before retrying." |
| Status code for a stale save | 409 |
| Status code for an unknown field in the body | 400, message `Unknown field.` |
| Status code for `Content-Type: text/plain` | 415, `Use application/json.` |
| Status code for a body over 32 KiB | 413, `Request exceeds 32 KiB.` |
| Status code when `GLOBS_AUTHOR_TOKEN` is unset | 503, not 401 (`src/lib/http.js:10-13`) |
| Status code for a foreign `Origin` header | 403, `Cross-origin authoring is not allowed.` |
| Prisma error code mapped to 409 for a duplicate date | `P2002` |
| Prisma error code mapped to 409 for a related-record block | `P2003` |
| Default status for an unrecognized error | 503, `The puzzle store is unavailable. Try again after checking the local database.` |
| Which header is on every response? | `X-Request-Id` (also echoed as `requestId` in error bodies) |
| Which statuses write a log line? | Only `status >= 500`, as `{"event":"puzzle_request_failed",requestId,status}` |
| Which header does `respond()` always set? | `Cache-Control: no-store` (`http.js:64`) |
| Which route skips authentication? | `GET /api/puzzles/daily`, via `{ author: false }` (`daily/route.js:16`) |
| How many categories must a mini puzzle have? | Exactly 4, each with exactly 4 members (`validation.js:51-59`) |
| What is the word uniqueness rule? | All 4 labels and all 16 members unique, compared with `toLocaleLowerCase("en-US")` (`validation.js:66-75`) |
| Max length of a title / category label / member / hint | 120 / 80 / 60 / 16 characters |
| Which locales are accepted? | `en-US` and `en-GB` only (`validation.js:36`) |
| What date range does `dateString` accept? | `2000-01-01` to `2100-12-31`, matching `^\d{4}-\d{2}-\d{2}$` |
| How does `dateString` reject 2026-02-30? | It round-trips through `new Date(...).toISOString().slice(0,10)` and compares to the input |
| What bounds does `versionValue` enforce? | Safe integer, `>= 1`, `< 2147483647` (`validation.js:41`) |
| Which function is "the whole type system"? | `src/lib/puzzles/validation.js` (no TypeScript, no schema library) |
| Which fields may a draft contain? | `title`, `date`, `locale`, `rootLabel`, `categories` (`validation.js:46`) |
| Which fields may a PUT wrapper contain? | `version` and `draft` only (`src/app/api/studio/puzzles/[id]/route.js:13`) |
| How are groups updated on save? | `deleteMany` then `createMany`, both inside the same transaction (`authoring.js:117-118`) |
| What makes a published puzzle permanently immutable? | `publishedAt` is never cleared: `row.publishedAt ?? ...` at `authoring.js:144` |
| The three lifecycle states and how they are derived | `published` if `isPublished`; else `archived` if `publishedAt` is set; else `draft` (`detail()`, `authoring.js:49-53`) |
| When may a puzzle be deleted? | Only a never-published draft with zero `GameResult` rows (`authoring.js:160-168`) |
| What isolation level does the list query use? | `RepeatableRead`, so `count` and `findMany` agree (`authoring.js:217`) |
| What is the fixed page size? | 20 (`take: 20`, `pageSize: 20`) |
| What is the list sort order? | `date` descending, then `id` ascending as tie-breaker |
| Name the concurrency test and its four assertions | `concurrent edits from one version have exactly one winner` (`tests/database.test.js:63`): one fulfilled, one rejected with status 409, final version 2, exactly 2 audit rows |
| How does the rollback test inject a failure? | A real PostgreSQL trigger `reject_test_audit` that raises on any `PuzzleAudit` insert with `action = 'UPDATE'` (`tests/database.test.js:151-184`) |
| What command runs the database-free suite, and how many tests? | `npm test` (`node --test tests/model.test.js`), 34 tests |
| What command runs the PostgreSQL suite? | `npm run test:database` (`node scripts/test-database.mjs backend`) |
| Why can `test:database` fail on a slow machine? | The harness's 180 s timeout at `scripts/test-database.mjs:102` expires during `initdb` fsync |
| What was the origin bug? | Next rewrote `request.url` to an internal hostname, so `Origin` was compared against the wrong authority; fixed by building the expected origin from the incoming `Host` header (`http.js:23-26`) |
| Which test pins that fix? | `tests/model.test.js:340`, `author origin uses the incoming Host after an internal URL rewrite` |
| Two honest limits to state unprompted | The bearer token is one shared secret with no accounts or revocation; the client receives the answer groups, so it is not an anti-cheat boundary |
