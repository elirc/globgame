# Interview questions: GlobGame

Every technical answer below cites a file and line you can open. Tier is marked as **[junior]** or **[mid]**.

## Screening

**S1. Walk me through the data model. [junior]**
Four tables in `prisma/schema.prisma`. `Puzzle` (line 21) holds the edition metadata: `locale`, `size` (enum `MINI|BIG`), nullable `date`, `type` (`DAILY|CLASSIC|THEMED`), `title`, `theme`, `isPublished`, `publishedAt` and an `Int version @default(1)` at line 31. `PuzzleGroup` (line 42) is self-referencing: a level-1 root group whose `members` JSON lists the four category labels, and four level-0 leaf groups each holding four words, linked by `parentGroupId` with `onDelete: SetNull` (line 52). `GameResult` (line 62) records a finished play. `PuzzleAudit` (line 80) is deliberately *not* a relation: the comment at line 79 says it is retained after draft deletion, so it has a bare `puzzleId` string and no foreign key.

**S2. What are the uniqueness rules? [junior]**
Two database-level ones and one application-level one. `@@unique([locale, size, date, type])` at `prisma/schema.prisma:39` means one daily mini puzzle per locale per day; `@@unique([puzzleId, level, groupIndex])` at line 59 stops two groups claiming the same slot. The application-level rule is word uniqueness: `puzzleDraft` in `src/lib/puzzles/validation.js:66-75` lowercases with `toLocaleLowerCase("en-US")` and compares `Set.size` to array length across the four labels and all sixteen members, so "Update" and "update" in different categories is a 400.

**S3. Trace a save request end to end. [junior]**
`PUT /api/studio/puzzles/[id]` lands in `src/app/api/studio/puzzles/[id]/route.js:11`. It calls `handle(request, ...)`, which runs `requireAuthor` first (`src/lib/http.js:70`). Then `readJson` enforces `application/json` and a 32 KiB cap (`http.js:28-59`), `object(..., ["version","draft"])` rejects any other wrapper key (`route.js:13`), and `updatePuzzle(prisma, id, input.version, input.draft)` does the work in `src/lib/puzzles/authoring.js:96`. The result is serialized by `respond`, which always sets `Cache-Control: no-store` (`http.js:64`).

**S4. Where is the validation boundary and why there? [junior]**
`src/lib/puzzles/validation.js`, called at the top of each write function before the transaction opens: `updatePuzzle` calls `versionValue(version)` then `puzzleDraft(input)` at `authoring.js:97-98`, outside `db.$transaction`. Validating first means a malformed body never opens a transaction. The functions are pure and take plain values, which is why the whole model suite (`npm test`, 34 cases) runs with no database.

**S5. How does the API reject unknown fields? [junior]**
`object(value, keys)` at `validation.js:7-13` throws `InputError("Unknown field.")` if any key is not in the allow-list. It is applied twice per save: once on the wrapper in the route, once inside `puzzleDraft` on `["title","date","locale","rootLabel","categories"]` (`validation.js:46`) and once per category on `["label","hint","members"]` (line 54). A client cannot smuggle `isPublished` or `version` into the draft.

**S6. What does the public read path look like? [junior]**
`GET /api/puzzles/daily` (`src/app/api/puzzles/daily/route.js:5`) is the only handler that passes `{ author: false }` to `handle` (line 16), so it skips `requireAuthor`. `dailyFilters` (`validation.js:78-95`) allows exactly `locale`, `size`, `date`, each at most once, and defaults the date to today. A miss returns 404 with `{ error: "No published puzzle matches these filters." }`.

**S7. How is authentication done, and what is it not? [mid]**
`requireAuthor` in `src/lib/http.js:3-27`. It refuses to run at all unless `GLOBS_AUTHOR_TOKEN` is set, at least 32 characters, and does not match `/change|replace|example|placeholder/i` (lines 6-9) - a misconfigured server returns 503, not 401, which is the honest signal. It requires `Bearer `, caps the header at 512 characters, and compares SHA-256 digests with `timingSafeEqual` (line 18) so the comparison is constant time over a fixed length. It is one shared workshop secret: no users, no roles, no revocation. Say that in the interview; `astraupskill/VERIFICATION.md` states it explicitly.

## Deep dive

**D1. Why `updateMany` instead of `update` in `updatePuzzle`? [mid]**
`authoring.js:106-114`. `update` takes a `where` that must resolve to a unique record, so you cannot put `version` in it; you would have to read, compare in JavaScript, then write, and two requests can both pass the comparison. `updateMany` accepts an arbitrary predicate, so `where: { id, version, publishedAt: null, isPublished: false }` and `data: { version: { increment: 1 } }` become one atomic `UPDATE ... WHERE id = ? AND version = ?`. The loser matches zero rows, and `if (changed.count !== 1)` at line 115 turns that into a 409 "Puzzle changed while saving."

**D2. Then why is `current()` at line 100 not redundant with that predicate? [mid]**
`current` (`authoring.js:59-68`) exists for message quality, not safety. It distinguishes 404 ("Puzzle not found.") from a stale version, and returns the long, actionable 409: "Puzzle changed. Keep your draft and load current data before retrying." It also loads the row so line 101 can reject a published edition with its own message. Remove it and correctness is unchanged, but every failure collapses into the terse "Puzzle changed while saving." and a deleted puzzle would look like a conflict instead of a 404.

**D3. What breaks if you delete `version,` from the `where` on line 107? [mid]**
Nothing fails to compile and the happy path still works. The concurrency test breaks: `tests/database.test.js:63` "concurrent edits from one version have exactly one winner" asserts one fulfilled and one rejected with `status === 409`, a final version of 2, and exactly 2 audit rows. Without the version predicate both updates match, both increment, you get version 3, two winners, and last-write-wins on the categories. `astraupskill/05-PRACTICE.md` uses exactly this one-line edit as the "red first" check that your database suite is really running.

**D4. Categories are replaced with `deleteMany` then `createMany`. Is that safe? [mid]**
`authoring.js:117-118`. It is safe because both statements are inside the same `db.$transaction` as the metadata update, so no reader in a committed-read transaction ever sees a puzzle with zero groups. It is also why the version bump must happen *before* the delete: the write lock taken by the `UPDATE` on the parent row at line 106 serializes competing savers before either of them starts destroying children. The cost is churn: new `cuid`/`randomUUID` group ids on every save (`draftGroups`, lines 3-27), so anything that referenced a group id externally would break. Nothing does today.

**D5. Explain the rollback test. [mid]**
`tests/database.test.js:151-184`. It installs a real PostgreSQL trigger, `reject_test_audit`, that raises an exception on any `PuzzleAudit` insert with `action = 'UPDATE'`, then calls `updatePuzzle` with a new title and four replacement labels and asserts the call rejects. Afterwards the puzzle still has the original title, `version` is still 1, `after.draft.categories` still deep-equals the original input and there is exactly 1 audit row. That proves the audit write at line 119 is inside the transaction boundary: if it were moved after `db.$transaction`, the edit would commit and only the audit would be lost.

**D6. Why is `PuzzleAudit` not a foreign key relation? [mid]**
`prisma/schema.prisma:79-87`, with the comment saying so: the audit is retained after draft deletion. `deletePuzzle` (`authoring.js:156-177`) removes the puzzle and then writes a `DELETE` audit row for `version + 1` at line 174; a cascading relation would delete the very row that records the deletion, and a restricting relation would block the delete. The trade-off is that `puzzleId` can dangle and no join is enforced.

**D7. How do Prisma errors become HTTP status codes? [mid]**
`handle` in `src/lib/http.js:67-99`. An `InputError` carries its own status (`validation.js:1-6`), so 400/401/403/404/409/413/415/503 all come from the throw site. Prisma `P2002` (unique violation) and `P2003` (foreign key violation) are mapped to 409 with human sentences at lines 87-89. Anything else is a 503 with "The puzzle store is unavailable" plus a `requestId`, and only the 5xx branch logs, as a single JSON line `{"event":"puzzle_request_failed",requestId,status}` at line 92. Every response, success or failure, carries `X-Request-Id`.

**D8. Where does `P2002` actually come from in practice? [junior]**
From the composite unique index. `tests/database.test.js:81` "date uniqueness is enforced in the database" creates a draft, creates it again, asserts the rejection has `e.code === "P2002"`, and asserts only one row exists for that date. The user-facing sentence is "A puzzle already occupies this locale, size and date." (`http.js:87`). Note the application never checks for the duplicate first: it lets the constraint decide, which removes a check-then-act race.

**D9. What makes a published puzzle immutable? [mid]**
Three layers in `updatePuzzle`: the read check at `authoring.js:101` ("Published puzzle content is immutable. Create a new draft.", 409), and the write predicate `publishedAt: null, isPublished: false` at line 107 which holds even if the publish commits between the read and the write. Archiving does not reopen it: `publishPuzzle` at line 144 keeps `publishedAt: row.publishedAt ?? ...`, so an archived puzzle still has a non-null `publishedAt` and still fails line 107. `tests/database.test.js:90` and `:123` cover exactly that, including legacy rows.

**D10. The list endpoint runs two queries. Why in a transaction? [mid]**
`listPuzzles`, `authoring.js:196-218`, runs `count` and `findMany` as an array `$transaction` with `{ isolationLevel: "RepeatableRead" }`. Without it, a publish committing between the two queries gives you a total that does not match the page, so page 3 of 2 pages appears. The trade-off is a stricter snapshot and a possible serialization retry under load. The same `where` object is passed to both queries, which is the bug to avoid when you add a new filter.

## Behavioral

**B1. Tell me about a bug you found late. [mid]**
*Situation:* the Chromium suite was passing model and database tests but authoring failed in the built server. *Task:* find why authenticated writes returned 403. *Action:* I traced `requireAuthor` and found it compared the browser's `Origin` header against `new URL(request.url).host`; Next rewrites its internal request URL to an internal hostname, so the comparison was against the wrong authority. The fix builds the public origin from the incoming `Host` header, falling back to the URL host (`src/lib/http.js:20-26`), and leaves a two-line comment saying why. *Result:* the browser scenario passed and I added the regression at `tests/model.test.js:340`, which asserts the internal-hostname request with a matching `Host` does *not* throw and a foreign `Origin` still throws `/Cross-origin/`.

**B2. Describe a time you chose a slower, stricter option. [mid]**
Choosing `RepeatableRead` for the listing transaction in `authoring.js:217` and keeping the audit insert inside the write transaction (`authoring.js:119`). Both cost throughput. I kept them because the alternative failure modes are silent: a page count that contradicts its own page, and an edit whose audit row vanished. The rollback test at `tests/database.test.js:151` is the evidence that the second decision is load bearing.

**B3. Tell me about a time you could not verify something. [mid]**
The PostgreSQL suite would not run on my laptop: the harness's 180 second timeout (`scripts/test-database.mjs:102`) expires while PostgreSQL 18's `initdb` is fsyncing. Rather than claim a green run, I documented the limitation and wrote every claim about that suite by reading the test file, transcribing case names and assertions. The model suite did run: 34 tests, 34 pass. I would rather be trusted on 34 than caught on 44.

**B4. How do you decide what is a 400 versus a 409? [junior]**
By asking whether retrying the identical request could ever succeed. Shape problems are 400 and are thrown by `validation.js` before any database work. Lifecycle and concurrency problems are 409, because the request is well formed and would have worked a moment ago: stale version (`authoring.js:64`), publishing an already-published puzzle (line 138), deleting a puzzle with results (line 166). Missing server configuration is 503 (`http.js:12`), because it is the operator's problem and not the caller's.

**B5. What is the weakest part of this project? [mid]**
Two things I would say unprompted. Creation is not idempotent: a retried `POST /api/studio/puzzles` after a timeout either duplicates or hits `P2002`, and there are no create receipts. And publication does no notification work, so there is no outbox; if that were added, "publish the row" and "tell the world" would need to commit together. Both are listed as open extension points in `astraupskill/VERIFICATION.md` and as stretch tasks S2 and S3 in `astraupskill/05-PRACTICE.md`.

## Follow-ups the interviewer asks next

**F1. You said `updateMany` is atomic. Atomic against what isolation level?**
Against PostgreSQL's default Read Committed. A single `UPDATE ... WHERE version = 1` re-reads the row at the moment it takes the lock, so the second writer sees the committed new version and matches zero rows. The application does not depend on Serializable anywhere except the list read, which asks for `RepeatableRead` explicitly (`authoring.js:217`).

**F2. If the version column overflowed, what happens?**
`versionValue` (`validation.js:40-44`) rejects anything not a safe integer, below 1, or at/above 2147483647, so the caller cannot send a value the `Int` column cannot hold. The server-side `{ increment: 1 }` is not bounded, so a puzzle edited two billion times would still overflow in the database. That is theoretical here and worth saying as such.

**F3. You skip `requireAuthor` for the daily route. Is the game data protected at all?**
No, and by design. The payload sent to the browser includes the group relationships, so a player can read the answers from the network tab. `astraupskill/VERIFICATION.md` states that the client is not an anti-cheating boundary and there is no server-side grading claim. Making it one would mean sending shuffled leaves only and moving merge validation from `src/lib/game/engine.js` to the server.

**F4. `deleteMany`/`createMany` on every save rewrites all five group rows. At what scale is that a problem?**
Not at 5 rows per puzzle. It becomes a problem if `BIG` puzzles land: the `PuzzleSize` enum already has `BIG` (`schema.prisma:12`) but `publishPuzzle` refuses anything that is not MINI/DAILY at `authoring.js:131`. A larger format means more rows per save and a diff-based update, keyed on `@@unique([puzzleId, level, groupIndex])`, starts to pay for itself.

**F5. Your error handler returns 503 for unknown errors. Why not 500?**
Because the realistic unknown error in this app is the database being unreachable, and the message says so: "The puzzle store is unavailable. Try again after checking the local database." (`http.js:90`). It is a deliberate over-narrowing. A genuine programming bug also gets a 503, which is a defensible criticism; the mitigation is that the `requestId` in the body matches the logged line at `http.js:92-94` so you can find the stack.

**F6. Show me you would not need the audit table.**
I would not remove it, but I can say what it costs: one extra insert per write, a table with no foreign key, and no actor column, because there is only one shared token so "who" is unanswerable. The moment real accounts exist, `PuzzleAudit` needs an actor and the stretch task "individual authors" in `astraupskill/05-PRACTICE.md` becomes the prerequisite for the audit table being useful rather than decorative.
