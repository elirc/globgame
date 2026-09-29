# Code reading drill: GlobGame

Six timed drills for a screen-share round. Read the excerpt, answer out loud, then open the `<details>`.

## Drill 1: explain this function (5 minutes)

`src/lib/http.js:3-27`

```js
export function requireAuthor(request) {
  const configured = process.env.GLOBS_AUTHOR_TOKEN;
  if (
    !configured ||
    configured.length < 32 ||
    /change|replace|example|placeholder/i.test(configured)
  )
    throw new InputError(
      "Puzzle authoring is not configured. Set a generated author token on the server.",
      503,
    );
  const supplied = request.headers.get("authorization") ?? "";
  if (supplied.length > 512 || !supplied.startsWith("Bearer "))
    throw new InputError("Author token required.", 401);
  const hash = (value) => createHash("sha256").update(value).digest();
  if (!timingSafeEqual(hash(supplied.slice(7)), hash(configured)))
    throw new InputError("Author token is invalid.", 401);
  const origin = request.headers.get("origin");
  const requestUrl = new URL(request.url);
  const publicOrigin = `${requestUrl.protocol}//${request.headers.get("host") || requestUrl.host}`;
  if (origin && origin !== publicOrigin)
    throw new InputError("Cross-origin authoring is not allowed.", 403);
}
```

<details><summary>Model answer</summary>

Four gates in deliberate order. (1) Server configuration: an absent, short, or obviously placeholder token is a 503, not a 401, because the fault is the operator's and no caller can fix it by retrying with a better secret. (2) Header shape: `Bearer ` prefix required, length capped at 512 so a huge header is rejected before hashing. (3) Secret comparison: both sides are SHA-256 digested first, so `timingSafeEqual` always gets two 32-byte buffers (it throws on length mismatch) and the comparison leaks no length information. (4) Origin: only checked when the browser sent one, since server-to-server clients send none. The expected origin is built from the incoming `Host` header because Next rewrites `request.url` to an internal hostname; `requestUrl.host` is only the fallback.

Two things a strong answer adds: hashing before comparing is about making the comparison fixed-length, not about storing a hash, since `configured` is still the plaintext secret in memory; and this is a single shared token with no accounts, roles or revocation.
</details>

## Drill 2: spot the bug (5 minutes)

This is a **mutated** copy of `updatePuzzle` from `src/lib/puzzles/authoring.js:96-123`. Find the defect.

```js
export async function updatePuzzle(db, id, version, input) {
  versionValue(version);
  const draft = puzzleDraft(input);
  return db.$transaction(async (tx) => {
    const row = await current(tx, id, version);
    if (row.publishedAt || row.isPublished)
      throw new InputError(
        "Published puzzle content is immutable. Create a new draft.",
        409,
      );
    const changed = await tx.puzzle.updateMany({
      where: { id, publishedAt: null, isPublished: false },
      data: {
        title: draft.title,
        date: dateValue(draft.date),
        locale: draft.locale,
        version: row.version + 1,
      },
    });
    if (changed.count !== 1)
      throw new InputError("Puzzle changed while saving.", 409);
    await tx.puzzleGroup.deleteMany({ where: { puzzleId: id } });
    await tx.puzzleGroup.createMany({ data: draftGroups(draft, id) });
    await audit(tx, id, "UPDATE", version + 1);
    return detail(
      await tx.puzzle.findUniqueOrThrow({ where: { id }, include }),
    );
  });
}
```

<details><summary>Answer: two mutations, one root cause</summary>

The mutation dropped `version,` from the `where` on line 107 of the real file, and replaced `version: { increment: 1 }` with `version: row.version + 1`.

Together they destroy optimistic concurrency. The `where` no longer constrains the version, so a saver holding version 1 will match a row that is already at version 5 and overwrite it; `current()` catches the stale read, but the check-then-act window between the read and the write is exactly the race the predicate exists to close. The second mutation is the same disease: `row.version + 1` computes the next version in application memory from a value read earlier in the transaction, instead of letting the database increment atomically.

The concrete failure: `tests/database.test.js:63`, "concurrent edits from one version have exactly one winner", asserts one fulfilled promise, one rejection with `status === 409`, a final version of 2 and exactly 2 audit rows. With this code both saves can commit, the final version is not 2, and both category sets were written one over the other.
</details>

## Drill 3: predict the status code (4 minutes)

The server is running with a valid `GLOBS_AUTHOR_TOKEN`. Give the status and the response body shape for each request.

1. `POST /api/studio/puzzles` with a valid bearer token, `Content-Type: text/plain`, valid JSON body.
2. `PUT /api/studio/puzzles/abc` with body `{"version":1,"draft":{...},"note":"hi"}`.
3. `POST /api/studio/puzzles` twice with an identical valid draft.
4. `PUT /api/studio/puzzles/abc` where `abc` was published an hour ago, body version matches.
5. `GET /api/puzzles/daily?locale=en-US&locale=en-GB`.

<details><summary>Answers</summary>

1. **415**, `{"error":"Use application/json.","requestId":"..."}`. `readJson` checks the content type before reading a single byte (`src/lib/http.js:29-34`). Note the order: `requireAuthor` runs first in `handle` (`http.js:70`), so a bad token would win over the bad content type.
2. **400**, `{"error":"Unknown field.", ...}`. The route wraps the parsed body in `object(..., ["version","draft"])` at `src/app/api/studio/puzzles/[id]/route.js:13`, and `object` rejects any key outside the allow-list (`validation.js:10-11`).
3. First **201** with a `Location: /api/studio/puzzles/<id>` header (`route.js:16-18`). Second **409**, `{"error":"A puzzle already occupies this locale, size and date.", ...}`: the `@@unique([locale, size, date, type])` index at `prisma/schema.prisma:39` raises Prisma `P2002`, which `handle` maps at `http.js:78-87`. Confirmed by `tests/database.test.js:81`.
4. **409**, `{"error":"Published puzzle content is immutable. Create a new draft.", ...}` from `authoring.js:102-105`. The version matched, so this is a lifecycle refusal, not a concurrency one.
5. **400**, `{"error":"Unknown or repeated filter.", ...}`. `dailyFilters` rejects any key appearing more than once: `params.getAll(key).length !== 1` at `validation.js:82`.

Every one of these responses carries an `X-Request-Id` header, and only a 5xx also writes the `puzzle_request_failed` log line (`http.js:91-94`).
</details>

## Drill 4: predict the output (4 minutes)

```js
puzzleDraft({
  title: "  HTTP and friends  ",
  date: "2026-02-30",
  locale: "en-US",
  rootLabel: "Web words",
  categories: [ /* four valid categories, sixteen distinct words */ ],
});
```

What is thrown, with what message and status?

<details><summary>Answer</summary>

`InputError("Date is not a real calendar day.")` with the default status **400** (`validation.js:2`, `validation.js:32`).

The reasoning matters more than the answer. `"2026-02-30"` passes the `/^\d{4}-\d{2}-\d{2}$/` regex and the 2000-2100 string range at lines 22-24. It is only caught by the round-trip at lines 27-31: `new Date("2026-02-30T00:00:00.000Z")` rolls over to March 2, and `date.toISOString().slice(0,10)` gives `"2026-03-02"`, which is not the input. That check is deliberately not something a generic schema library would have written for you.

Second point: `title` never gets trimmed here, because `dateString` throws first. If the date were valid, `text(value.title, 120, "Title")` at line 47 would return the trimmed `"HTTP and friends"` - validation normalizes as well as rejects, which is why `createPuzzle` writes `draft.title`, not `input.title`.
</details>

## Drill 5: review this diff (8 minutes)

A teammate adds a `locale` filter to the studio list. Find the defects.

```diff
--- a/src/lib/puzzles/validation.js
+++ b/src/lib/puzzles/validation.js
 export function listFilters(params) {
   for (const key of params.keys()) {
     if (
-      !["q", "page", "status"].includes(key) ||
+      !["q", "page", "status", "locale"].includes(key) ||
       params.getAll(key).length !== 1
     )
       throw new InputError("Unknown or repeated filter.");
   }
   const raw = params.get("page") ?? "1";
@@
-  return { q: q.trim(), page: Number(raw), status };
+  return { q: q.trim(), page: Number(raw), status, locale: params.get("locale") };
 }

--- a/src/lib/puzzles/authoring.js
+++ b/src/lib/puzzles/authoring.js
-export async function listPuzzles(db, { q, page, status }) {
+export async function listPuzzles(db, { q, page, status, locale }) {
   const where = { AND: [ { title: { contains: q, mode: "insensitive" } }, ... ] };
+  const filtered = locale ? { AND: [...where.AND, { locale }] } : where;
   const [total, rows] = await db.$transaction(
     [
       db.puzzle.count({ where }),
-      db.puzzle.findMany({ where, orderBy: ..., skip: (page - 1) * 20, take: 20, select: {...} }),
+      db.puzzle.findMany({ where: filtered, orderBy: ..., skip: (page - 1) * 20, take: 20, select: {...} }),
     ],
     { isolationLevel: "RepeatableRead" },
   );
```

<details><summary>Three defects</summary>

1. **The count and the page disagree.** `db.puzzle.count({ where })` still uses the unfiltered predicate while `findMany` uses `filtered` (`authoring.js:198-199`). The response claims a `total` that includes other locales, so the pager offers pages that come back empty. Both queries must take the same object. The `RepeatableRead` isolation on line 217 makes this worse to debug, because it guarantees the two queries see the same snapshot, so the mismatch is purely the code's fault and never flaky.

2. **The locale value is unvalidated.** Everywhere else in the codebase a locale goes through `localeValue`, which accepts only `"en-US"` or `"en-GB"` (`validation.js:35-39`); `dailyFilters` calls it at line 90. Here `params.get("locale")` is passed through raw, so an arbitrary string reaches the query. It is not an injection risk, since Prisma parameterizes, but it breaks the project's own rule that `validation.js` is the type system, and it returns a cheerful empty list for a typo instead of a 400.

3. **`null` is passed on as a filter key.** `params.get("locale")` returns `null` when absent, so `listFilters` now always returns a `locale` property. The `locale ? ...` guard happens to save it, but any future caller that spreads the filter object into a Prisma `where` gets `{ locale: null }`, which means "locale IS NULL" and matches nothing. Use `params.get("locale") ?? undefined`, or omit the key, matching how `q` defaults to `""` and `status` to `"all"` at lines 108-114.

A fourth thing a strong reviewer mentions: there is no test. The warm-up in `astraupskill/05-PRACTICE.md` asks for a model test on `listFilters` plus a database paging test, and `tests/database.test.js:199` ("database paging and filters bound results and preserve stable order") is the case to extend.
</details>

## Drill 6: explain the ordering (5 minutes)

`src/lib/puzzles/authoring.js:139-150`, inside `publishPuzzle`:

```js
    const changed = await tx.puzzle.updateMany({
      where: { id, version },
      data: {
        isPublished: published,
        publishedAt:
          row.publishedAt ?? (published || row.isPublished ? new Date() : null),
        version: { increment: 1 },
      },
    });
    if (changed.count !== 1)
      throw new InputError("Puzzle changed while publishing.", 409);
    await audit(tx, id, published ? "PUBLISH" : "ARCHIVE", version + 1);
```

Why is `publishedAt` written with `??` instead of just `published ? new Date() : null`?

<details><summary>Answer</summary>

Because `publishedAt` is the permanent record that this puzzle was once public, and it must survive archiving. `row.publishedAt ?? ...` means: if it has ever been set, keep the original timestamp untouched. Only when it is still null does the expression decide, and it sets a timestamp when you are publishing now or the row was already published.

The consequence is the immutability rule. `updatePuzzle` refuses any row where `publishedAt` is non-null, both in the read check at line 101 and the write predicate at line 107. If archiving reset `publishedAt` to null, archiving would become a way to unfreeze published content and edit it, which is the exact hole `tests/database.test.js:90` ("publication freezes content and archive preserves that rule") and `:123` ("legacy published rows become permanently frozen when archived") exist to close.

Note also that `where` here is `{ id, version }` only, with no lifecycle predicate: unlike an edit, a publish or archive is *supposed* to change lifecycle state, so the only guard it needs is the version. The state machine itself is enforced above by the `row.isPublished === published` check at line 137, which 409s a no-op publish.
</details>
