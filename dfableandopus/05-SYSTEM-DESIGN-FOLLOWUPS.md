# System design follow-ups: GlobGame

Each answer starts from what the code does today, then names the trade-off.

## Today's shape

```
  browser (studio)                         browser (player)
        |  Bearer <shared token>                 |  no auth
        |  Origin must equal Host                |
        v                                        v
  /api/studio/puzzles[...]                 /api/puzzles/daily
        |                                        |
        +--> handle()  http.js:67 ---------------+
                | requireAuthor (author:true only)
                | InputError.status | P2002/P2003 -> 409 | else 503
                v
        authoring.js  (one db.$transaction per write)
          read current(version) -> 404 / 409
          updateMany WHERE id, version, publishedAt IS NULL  -> count must be 1
          deleteMany + createMany PuzzleGroup
          audit(tx) -> PuzzleAudit          <-- same transaction
                |
                v
          PostgreSQL  (single connection pool via src/lib/prisma.js)
            Puzzle  @@unique(locale,size,date,type)
            PuzzleGroup  @@unique(puzzleId,level,groupIndex)
            PuzzleAudit  (no FK, survives deletion)
            GameResult  onDelete: NoAction
```

## 1. Make it multi-tenant. What changes first?

Today there is exactly one tenant, implied by one shared secret: `requireAuthor` compares against a single `GLOBS_AUTHOR_TOKEN` (`src/lib/http.js:4`) and nothing in the schema names an owner. The first change is not the token, it is the unique index. `@@unique([locale, size, date, type])` at `prisma/schema.prisma:39` says "one daily mini puzzle per locale per day" globally; under tenancy that must become `@@unique([tenantId, locale, size, date, type])` or two tenants cannot both publish a Tuesday puzzle. Then every query in `authoring.js` needs a tenant predicate, including the `where` shared by `count` and `findMany` at lines 196-218, and the conditional `updateMany` at line 107 needs `tenantId` alongside `id` and `version`, so a leaked id is not enough to write.

Trade-off: adding that predicate by hand at every call site is exactly how tenant leaks happen. Prisma client extensions or PostgreSQL row-level security move the guarantee below the application, at the cost of a session variable that must be set on every connection checkout.

## 2. Two authors save the same puzzle at the same second. What happens, and where does it stop scaling?

It already works: the save is one `UPDATE ... WHERE id = ? AND version = ?` (`authoring.js:106-114`), the loser matches zero rows, and `changed.count !== 1` becomes a 409 (line 115). `tests/database.test.js:63` fires both saves with `Promise.allSettled` and asserts one fulfilled, one rejected with status 409, final version 2, exactly 2 audit rows.

Where it stops scaling is the user experience, not the database. Optimistic concurrency puts the merge burden on the human, and the 409 message admits it: "Keep your draft and load current data before retrying." For two editors on one puzzle that is fine. For ten it is unusable, and the answer is a different model, not a better lock: per-field CRDT or an operational-transform document, where the version column is replaced by a causal ordering. The trade-off is that you give up the single-statement guarantee and take on a merge engine.

A cheaper middle step: return the current server draft in the 409 body so the client can show a diff rather than say "reload".

## 3. Publication has to notify subscribers. Where does that go?

Today `publishPuzzle` does exactly two things inside one transaction: the conditional update at `authoring.js:139-147` and the audit insert at line 150. There is no notification anywhere, and `astraupskill/VERIFICATION.md` lists "notification worker" as an unbuilt extension point.

The wrong answer is calling the mail or push provider inside `db.$transaction`: the HTTP call can hang for the whole transaction's lifetime while holding the row lock, and if it succeeds and the transaction then rolls back you have told the world about a puzzle that does not exist. The right answer is the outbox: a `PuzzleOutbox` row inserted in the same transaction as the publish, and a separate worker that reads it, sends, and marks it done. Delivery becomes at-least-once, so the consumer needs the message id for deduplication.

Trade-off: an outbox adds a poller and a table, and turns a synchronous success into an eventually-consistent one. The project already has the right instinct for it, since `PuzzleAudit` is written transactionally for exactly the same reason.

## 4. Pagination at a million puzzles.

`listPuzzles` uses `skip: (page - 1) * 20, take: 20` with `orderBy: [{ date: "desc" }, { id: "asc" }]` (`authoring.js:199-202`), and `listFilters` caps the page number at 99999 via `/^[1-9]\d{0,4}$/` (`validation.js:106`). At page 50000 PostgreSQL still walks and discards a million rows, and the accompanying `count` scans the whole filtered set every request.

Two moves. Replace offset with a keyset cursor on the existing sort tuple: `WHERE (date, id) < (:lastDate, :lastId)`, which is O(page size) at any depth and happens to be why the tie-breaker `{ id: "asc" }` is already there. Then stop returning an exact `total`: either drop it, or return an estimate from `pg_class.reltuples`, or cap it ("999+"). The `RepeatableRead` wrapper at line 217 exists to keep `count` and `findMany` consistent; a cursor removes the need for it entirely.

Trade-off: keyset paging cannot jump to page 37, and the studio UI loses its page numbers. For an author's list of their own puzzles, "newer/older" is usually enough. Also note `title: { contains: q, mode: "insensitive" }` at line 186 cannot use a b-tree index; at a million rows that needs a trigram index or a `tsvector` column.

## 5. Real accounts and roles.

The current boundary is binary: `handle(request, work)` defaults to `author = true` (`http.js:67`) and `/api/puzzles/daily` opts out with `{ author: false }` (`daily/route.js:16`). There is no user identity anywhere, which is why `PuzzleAudit` has an `action` and a `version` but no actor (`prisma/schema.prisma:80-87`).

The migration is: sessions or JWTs replacing the shared bearer, a `User` table, an `authorId` on `Puzzle`, an `actorId` on `PuzzleAudit`, and a role check distinguishing "can edit drafts" from "can publish". Publishing is the privileged action because it is irreversible: `publishedAt` is never cleared (`authoring.js:144`), so an accidental publish cannot be undone, only archived.

Trade-off: the shared token's real virtue is that it has no session state and no revocation infrastructure. Introducing accounts means password reset, session invalidation and token rotation, which is more surface area than the whole authoring API currently has. Do not pretend otherwise in an interview; say the token is right for a single-author workshop and wrong for anything shared.

## 6. Observability: what would you add first?

There is one log line in the entire request path: `console.error(JSON.stringify({ event: "puzzle_request_failed", requestId, status }))` at `http.js:92-94`, emitted only when the status is 500 or above, plus an `X-Request-Id` on every response (`http.js:72` and `:96`). That means a flood of 409s or 400s is completely invisible.

First addition: one structured line per request at every status, with route, status, duration and `requestId`, emitted from `handle` since it is already the single choke point. Second: a counter on 409s by kind, because each means something different to the product. A rising stale-version rate means two authors are colliding; a rising `P2002` rate means the calendar UI is letting people pick taken dates.

Trade-off: logging every request costs money at volume and can leak content. Log the shape, not the draft.

## 7. Port this to ASP.NET Core and EF Core. What survives?

The data model and the invariants survive; the mechanism changes. The `version Int` column becomes a `[Timestamp] public byte[] RowVersion`, and the conditional `updateMany` at `authoring.js:106` becomes an ordinary `SaveChangesAsync` that throws `DbUpdateConcurrencyException`, which you catch and map to 409. `InputError` with its `status` property (`validation.js:1-6`) becomes either a FluentValidation pipeline returning `ValidationProblemDetails` for the 400s or a custom exception plus an exception filter for the lifecycle 409s. Prisma's `P2002` becomes a `PostgresException` with `SqlState == "23505"`, mapped the same way in middleware.

Trade-off worth stating: EF's concurrency token is automatic, which is safer than remembering to write `where: { version }`, but it hides the statement. Here you can read the predicate and know precisely what the database will match. That visibility is why the JavaScript version teaches the concept better even though the .NET version would be harder to get wrong.

## 8. A second server instance appears behind a load balancer. What breaks?

Almost nothing on the write path, and that is worth saying clearly: every invariant is enforced by PostgreSQL, not by process memory. The conditional update, both unique indexes and the transactional audit all hold across instances. `src/lib/prisma.js` gives each process its own pool, so two instances double the connections, which is the first real limit you hit.

What does break is anything implicitly single-process. The scheduled-publication endpoint from the take-home would run on both instances and try to publish the same due puzzles, which is survivable only because `publishPuzzle` 409s the loser on the version predicate; a background timer instead of an endpoint would need an advisory lock or a leader election. Player sessions are unaffected because they live in the browser's own storage (`src/lib/game/storage.js`), not on the server, which is also why the project can honestly say it has no server-side grading.
