# Concepts that turn a form into a reliable CRUD feature

## Runtime validation and database constraints

A browser form can prevent an empty title, but an HTTP client can bypass that form. `puzzleDraft` therefore checks the same business requirements at the server boundary. It accepts only editable fields, rejects unknown properties, validates actual calendar days, and checks all sixteen members for case-insensitive uniqueness. The database adds a different guarantee: two concurrent requests cannot occupy the same locale, size, date, and puzzle type. An application-only “does this date exist?” query would race.

## Optimistic concurrency

An editor reads version 3 and submits version 3 with its proposed changes. The service reads the current record, verifies lifecycle rules, then performs a conditional update matching both identifier and version. It increments the version inside that statement. If another request has already committed version 4, the conditional update affects zero rows and the transaction fails with a conflict.

The earlier read is useful for meaningful errors, but the conditional write is the concurrency boundary. Merely checking the version in JavaScript and then issuing an unconditional update is insufficient. Both requests could pass the check before either writes.

Here is the whole idea in six lines, from [`src/lib/puzzles/authoring.js:106-116`](../src/lib/puzzles/authoring.js):

```js
const changed = await tx.puzzle.updateMany({
  where: { id, version, publishedAt: null, isPublished: false },
  data: { title: draft.title, date: dateValue(draft.date), locale: draft.locale, version: { increment: 1 } },
});
if (changed.count !== 1)
  throw new InputError("Puzzle changed while saving.", 409);
```

`updateMany` rather than `update` is deliberate: `update` takes a unique `where` and throws when it finds nothing, while `updateMany` accepts the extra predicates and reports how many rows it matched. The lifecycle predicates (`publishedAt: null, isPublished: false`) ride along in the same statement, so a record that was published a millisecond ago is rejected by the database rather than by a stale JavaScript check.

## How a thrown error becomes a status code

There is exactly one place that turns a failure into an HTTP response: `handle` in [`src/lib/http.js:67-99`](../src/lib/http.js). Read the status ladder carefully, because it decides what the studio shows the author.

```js
const status =
  error instanceof InputError ? error.status
  : error.code === "P2002" ? 409
  : error.code === "P2003" ? 409
  : 503;
const message =
  error instanceof InputError ? error.message
  : error.code === "P2002" ? "A puzzle already occupies this locale, size and date."
  : error.code === "P2003" ? "Related records prevent this operation."
  : "The puzzle store is unavailable. Try again after checking the local database.";
if (status >= 500)
  console.error(JSON.stringify({ event: "puzzle_request_failed", requestId, status }));
return respond({ error: message, requestId }, status, { "X-Request-Id": requestId });
```

Three things follow from those fifteen lines:

- **`InputError` carries its own status.** `new InputError("Puzzle changed while saving.", 409)` is how a domain rule becomes a 409; the default is 400. Grep `new InputError` in `src/lib/puzzles/` and you have the project's entire error vocabulary.
- **Prisma's `P2002` (unique violation) is translated, not leaked.** The `@@unique([locale, size, date, type])` constraint on `Puzzle` is the race-proof half of "one puzzle per date"; when it fires, the author sees a sentence, not a constraint name. `P2003` is the foreign-key equivalent.
- **Anything unrecognised is a 503 with a fixed sentence and a `requestId`.** The raw error is logged server-side only. That is why the debugging chapter tells you to correlate by `X-Request-Id` instead of reading the response body.

## Glossary

| Term | Meaning here |
|---|---|
| **Optimistic concurrency** | Let everyone read and edit freely, then reject the writer whose base version is stale. The opposite is pessimistic locking (`SELECT … FOR UPDATE`), which this project does not use. |
| **Version column** | `Puzzle.version`, an `Int` starting at 1. It is incremented *inside* the conditional update (`version: { increment: 1 }`), never computed by the client. |
| **Conditional write** | A single statement whose `where` clause contains the state you expect. Nothing can change between the check and the write, because there is no "between". |
| **Zero rows means conflict** | `if (changed.count !== 1) throw new InputError(..., 409)`. Zero matched rows is not an error in SQL; deciding that it means "someone beat me" is the application's job. |
| **Transaction** | `db.$transaction(async (tx) => …)`. Every statement issued through `tx` commits together or is discarded together. Use `tx`, never the outer `db`, inside the callback. |
| **Transaction isolation / repeatable read** | The guarantee about what a transaction sees while it runs. The list service uses a repeatable-read transaction so its `count` and its page of rows describe the same snapshot; otherwise "page 1 of 37" could disagree with itself. |
| **Audit vs. event** | An audit row (`PuzzleAudit`) records *what happened* and commits with the change. An event is something you emit to the outside world, which cannot be part of the same commit — see the outbox task in chapter 5. |
| **Idempotency key** | A caller-supplied identifier for one *attempt*, so a retried POST returns the original result instead of creating a second puzzle. Distinct from a version, which identifies a *state*. |
| **Outbox** | A table row written inside the business transaction recording "this notification must be sent". A separate worker reads it and delivers. It converts an impossible atomic commit into a retryable one. |
| **Offset vs. cursor pagination** | Offset (`skip`/`take`) is simple and shifts when rows are inserted or deleted underneath the reader; a cursor (here it would be date-plus-id) names the last row seen and is stable, at the cost of losing random page access. |
| **Bearer token vs. session** | This project's `GLOBS_AUTHOR_TOKEN` is a single shared secret sent in an `Authorization: Bearer` header: it proves *someone authorised* is calling, not *who*. A session identifies an individual account and is what practice task S1 asks you to design. |
| **`InputError`** | The project's own error class (`src/lib/puzzles/validation.js:1-6`) carrying a `status`. Anything thrown that is not an `InputError` is treated as infrastructure failure. |
| **Draft / published / archived** | The three lifecycle states in `detail()`: `isPublished` true means published; `publishedAt` set with `isPublished` false means archived; neither means draft. Content is immutable from the first publication onward, including after archiving. |


## Atomicity across related records

A puzzle update changes metadata, replaces its draft groups, and creates an audit row. These actions form one accepted operation. If category insertion or auditing fails, the transaction rolls back all of them. The learner should never see a new title paired with half the old groups. The audit-failure test uses a real PostgreSQL trigger to prove rollback after the operation has already begun.

## Lifecycle rules

CRUD does not imply that every operation is valid in every state. A published puzzle may already have saved player sessions, so its content becomes immutable. Archive changes visibility while retaining the edition. Delete applies only to never-published drafts without results. This is a domain rule, not simply a disabled button. The server checks it even when called directly.

## Two kinds of persistence

The studio persists authored records in PostgreSQL. The game persists one player's board in local storage. Its Web Lock and exact saved-value comparison coordinate cooperating tabs. A failed local write keeps the accepted board unchanged and exposes the proposed move for export. A fresh reset generation prevents an old save from accidentally appearing current again.

These local guarantees do not create server authorization. Conversely, an authenticated API does not preserve a browser draft automatically. Mid-level implementation work requires identifying which boundary owns each invariant and testing it at that boundary. Also distinguish a rejected request from an uncertain response: a network interruption can occur after the server commits. Reload current records before retrying an uncertain creation; durable idempotency is a later exercise.
