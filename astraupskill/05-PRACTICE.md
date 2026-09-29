# Practice sequence toward mid-level web application work

## How these tasks are tiered

Three **warm-ups** first: each is an afternoon, touches two or three files, and has a test you can actually run. Then three **core tasks**, which are the mid-level work this course is for. Then three **stretch tasks**, which are senior design problems - read them early, attempt them late, and do not treat them as a checklist.

## Warm-ups

### W1. Put the current version in the conflict message

`current()` in [`src/lib/puzzles/authoring.js:59-67`](../src/lib/puzzles/authoring.js) throws "Puzzle changed. Keep your draft and load current data before retrying." when the caller's version is stale. It knows `row.version`, and the author does not. Include it, for example "…retrying. The saved puzzle is now at version 4."

Decide first whether the number is safe to reveal (it is: the caller already proved authorisation, and `getPuzzle` returns the version anyway) and whether the studio should offer a one-click reload that uses it. Then add a case to `tests/database.test.js` asserting the message contains the new version after a competing save, and confirm the status is still 409 rather than accidentally 400.

The point of this task is small: an error message is part of the interface, and "something changed" is much less useful than "it is now at 4, you have 3".

### W2. Add a locale filter to the studio list

[`listFilters`](../src/lib/puzzles/validation.js) at line 97 accepts exactly `q`, `page` and `status`, rejects any other or repeated key, and returns `{ q, page, status }`. `listPuzzles` ([`authoring.js:183`](../src/lib/puzzles/authoring.js)) turns that into a Prisma `where` with an `AND` array.

Add `locale`, accepting `en-US`, `en-GB` or the absence of the parameter, and push `{ locale }` into the `AND` array when it is present. Reuse `localeValue` rather than writing a second list of allowed locales - one source of truth per rule.

Then extend the existing model test `bounded list filters preserve explicit page and status` in [`tests/model.test.js:95`](../tests/model.test.js): assert that `locale=en-GB` parses, that `locale=fr-FR` throws, and that `locale=en-US&locale=en-GB` throws as a repeated key. Run `npm test`; it needs no database. Finally check the count-and-page consistency: does your new predicate go into `where` before `db.$transaction([...count, ...findMany])`, so that both queries see it? If it only reached `findMany`, "1 of 37" would lie.

### W3. Show the request id when the store is unavailable

Every error response carries a `requestId` field and an `X-Request-Id` header (`src/lib/http.js:67-99`), and the server logs the same id for any status of 500 or more. The studio currently shows the message only. Surface the id in the error banner - visually quiet, but selectable - and confirm with a deliberately stopped database that the id in the browser matches the id in the `puzzle_request_failed` log line.

Then answer in one paragraph: why does the 503 branch hide the underlying error text, and what would go wrong if it returned the raw Prisma message to the browser instead?

## Core tasks

## 1. Add a draft description

Introduce an optional description with a clear maximum length and a migration default for existing rows. Decide whether whitespace-only input becomes an empty description or a validation error. Keep the field in the captured editor draft. Test direct HTTP input as well as the HTML form. Demonstrate that an invalid description cannot partially replace categories.

## 2. Improve library navigation

Add a date-range filter with inclusive beginning and exclusive end semantics. Validate both calendar dates and reject reversed ranges. Combine it with the existing title and publication-state filters. Keep ordering stable when two records share a date by retaining an identifier tie-breaker. Test a result exactly at the end boundary and a page after records are deleted. Explain when offset pagination becomes expensive and how a date-plus-identifier cursor would change the contract.

## 3. Support a larger puzzle format

Design the hierarchy before increasing form fields. Specify allowed levels, branch sizes, leaf limits, and a unique root. Extend the schema validator, authoring UI, payload builder, game tests, and saved-session compatibility checks together. Test malformed graphs, duplicate identifiers, missing parents, and leaf coverage after every merge. Preserve existing mini editions and saved boards.

## Stretch / senior tasks

These three are design problems with no small correct answer. Each one is a normal-sized piece of work for a senior engineer and a multi-week trap for a junior who starts coding before writing the acceptance criteria. Read them now; attempt them after the core tasks are done and reviewed.

## S1. Introduce individual authors

Replace the shared local workshop token with an explicit account/session design. Add author ownership to drafts and define who may publish. Enforce authorization in every server read and write, including list filters and lifecycle routes. A hidden button is insufficient. Test another author's identifier, a revoked session, and a role change. Keep credentials out of browser persistent storage according to your chosen session design and document the related CSRF assumptions.

## S2. Make creation safely retryable

Design an idempotency key for POST creation. Scope it to the authenticated author, store a canonical request fingerprint and accepted response, and commit the receipt with the puzzle and audit row. Reusing the same key and payload should return the original result. Reusing the key with different categories should produce a conflict. Test two concurrent identical requests and an interrupted response after commit. Do not simply cache responses in one server process and claim durability across restarts.

## S3. Separate publishing from notifications

Add a requirement to notify subscribers when an edition is published. Keep the publication and durable notification intent in one SQL transaction, then deliver externally through a separate worker. Give each message a stable identity and make retries safe. Inject an external delivery failure and show that the published edition remains valid while the notification remains retryable. Explain why an email call inside the database transaction creates a difficult failure boundary.

For each task, write acceptance criteria before implementation and finish with a focused review note. Describe one rejected approach and the concrete requirement that made it unsuitable. The goal is to make informed changes while preserving existing behavior, not to accumulate technologies.

## Red first, before any of the above

Nothing in this chapter is worth doing until you have watched a test fail for the right reason. Both of these edits are one line and trivially reversible.

1. In [`src/lib/puzzles/authoring.js:107`](../src/lib/puzzles/authoring.js), delete `version,` from the conditional update's `where` clause, leaving `{ id, publishedAt: null, isPublished: false }`. Run `npm run test:database`. Expected: `concurrent edits from one version have exactly one winner` fails - both writers now succeed, the final version is 3, and there are three audit rows. Write down the exact assertion that failed. Restore the predicate.
2. Move `await audit(tx, id, "UPDATE", version + 1)` from inside the `$transaction` callback to after it (awaiting the transaction's result first). Re-run. Expected: `audit insert failure rolls back both puzzle and group updates` fails on `after.title`, because the metadata change has now committed by itself. Restore it.

If neither edit makes a test fail, your database suite is not running - check that `npm run test:database` really started its temporary PostgreSQL cluster rather than skipping.
