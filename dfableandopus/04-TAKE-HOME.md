# Take-home: scheduled publication for GlobGame

**Time budget: 3 to 4 hours.** Work in this repository. Do not rewrite existing behavior beyond what the task requires.

## Background

Today an author publishes by hand: `POST /api/studio/puzzles/[id]/publication` flips `isPublished` immediately (`src/lib/puzzles/authoring.js:125-155`). Editors want to line up a week of puzzles on Friday and have each one become visible on its own date, without anyone being awake.

## The assignment

Add a **scheduled publication time** to a puzzle draft.

1. **Schema.** Add a nullable `publishAt DateTime?` column to the `Puzzle` model in `prisma/schema.prisma` (the model starts at line 21). Generate a migration with `npx prisma migrate dev` and read the generated SQL before you commit it.
2. **Validation.** Accept an optional `publishAt` in the draft payload. It must be an ISO-8601 UTC instant, it must not be in the past at the moment of the request, and it must not be more than 365 days ahead. Put the rule in `src/lib/puzzles/validation.js` next to `dateString` (line 19) and add `"publishAt"` to the `puzzleDraft` allow-list at line 46. An absent key and an explicit `null` must both mean "no schedule"; anything else is a 400 through `InputError`.
3. **Persistence.** Write the column in `createPuzzle` (`authoring.js:75-95`) and inside the existing conditional `updateMany` of `updatePuzzle` (`authoring.js:106-114`). Do not add a follow-up `update` call: a second write would bypass the version and publication predicate. Read it back in `asDraft` (`authoring.js:28-44`) so a save-then-reload does not erase the value.
4. **HTTP boundary.** Add `POST /api/studio/puzzles/publish-due` (a new route file under `src/app/api/studio/puzzles/`). Authenticated like every other studio route, it finds every never-published puzzle whose `publishAt` is at or before now, publishes each one through the existing `publishPuzzle` function so the version bump and the audit row still happen, and returns `{ published: [ids], skipped: [{ id, reason }] }` with status 200. A puzzle that fails (for example a conflicting version or a non-MINI type) must not abort the others.
5. **Lifecycle rules.** Setting `publishAt` on an already published or archived puzzle must stay impossible: the existing immutability predicate already covers this, so prove it rather than re-implement it.

## Acceptance criteria

- `npm test` passes, including your new cases.
- A draft saved with `publishAt` and reloaded through `GET /api/studio/puzzles/[id]` returns the same instant.
- `publishAt` in the past returns 400 with a message naming the field; `publishAt: null` is accepted.
- `POST /api/studio/puzzles/publish-due` with no token returns 401; with a token and nothing due returns `{"published":[],"skipped":[]}`.
- Calling `publish-due` twice in a row publishes each due puzzle exactly once: the second call reports it as skipped, not published again, and the puzzle's audit trail contains one `PUBLISH` row.
- A puzzle published by the endpoint has its version incremented and `publishedAt` set, exactly as a manual publish does.
- No existing test is modified. If an existing test must change, say why in your notes.

## What to submit

- A branch or patch containing the migration directory, the source changes and the tests.
- `NOTES.md` (200 words is plenty): the decision you found hardest, anything you left out, and what you would do with two more hours.
- The output of `npm test` pasted verbatim.

## Test setup you must use

- Command: `npm test` (defined in `package.json` as `node --test tests/model.test.js`). It needs no database and no `node_modules` beyond the installed dev dependencies.
- File: add your validation and `publish-due` selection cases to `tests/model.test.js`. Follow the existing style: the invalid-input table at line 75 (`test("rejects " + name, ...)`) and the boundary test at line 242 (`author boundary rejects absent, wrong and cross-origin tokens`) are the two patterns to copy.
- Database cases are welcome but optional: `npm run test:database` starts its own temporary PostgreSQL cluster via `scripts/test-database.mjs` and needs the PostgreSQL binaries on `PATH` or `POSTGRES_BIN` set. It is known not to complete on every machine (its 180 second timeout at `scripts/test-database.mjs:102` can expire during `initdb`). If you add cases there, model them on `tests/database.test.js:90`, and say in `NOTES.md` whether you ran them.

## Grading rubric

| Criterion | Strong | Weak |
|---|---|---|
| Validation placement | Rule lives in `validation.js`, is pure, is called before `db.$transaction` opens, and distinguishes absent from `null` from invalid | Checked inline in the route or after the transaction opens; `null` and `undefined` behave differently by accident |
| Write path | `publishAt` written inside the existing conditional `updateMany`, no second `update`, version still incremented by the database | A follow-up `update` after the conditional write, or a read-modify-write that recomputes the version in JavaScript |
| Idempotency | Second `publish-due` call skips already-published rows; reuses `publishPuzzle` so the audit row and version bump are identical to a manual publish | Duplicate `PUBLISH` audit rows, or a raw `updateMany` that sets `isPublished` and skips the audit entirely |
| Error isolation | One failing puzzle is reported in `skipped` with a reason; the rest still publish; status stays 200 | One conflict throws and the whole batch 503s |
| Migration safety | Column is nullable with no default backfill, generated SQL was read, existing rows unaffected | Non-nullable column, or a destructive migration accepted without reading it |
| Tests | New cases assert both the accept and the reject side, and at least one asserts the reloaded value, not just the saved one | Only a happy-path test, or assertions on internal functions that never exercise `puzzleDraft` |
| Honesty in `NOTES.md` | Names what was not run and what was left out | Claims a green database suite that was never executed |

## Reviewer's notes

The first thing the reviewer opens is the diff to `updatePuzzle`. If `publishAt` is written by a second Prisma call rather than added to the `data` of the existing `updateMany` at `authoring.js:108-113`, the submission has quietly reintroduced the race the whole file is built to prevent, and that outweighs a tidy endpoint.

Second is `asDraft`. Candidates routinely write the column and forget the read-back: the value saves, the response looks right because it comes from `findUniqueOrThrow`, and then the next save sends a draft without the field and erases it.

Third is the migration. A nullable column with no backfill is the correct answer here, and the reviewer will check that the generated SQL was actually opened rather than accepted blind.

Then the error paths: what happens to the other puzzles when one of them is a `BIG` type that `publishPuzzle` refuses at `authoring.js:131`, and what status the endpoint returns when the database is down (it should be the standard 503 with a `requestId` from `handle`, `src/lib/http.js:82-97`, because that path is not yours to reinvent).

Last, the reviewer reads `NOTES.md` before scoring. A submission that says "I did not run the database suite because the harness timed out on my machine" scores above one that implies it did.
