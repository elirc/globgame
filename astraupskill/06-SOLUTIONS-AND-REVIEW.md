# Solutions and review

The first section is a **complete worked answer** to core task 1, every file it touches. Read it once, in order, before attempting task 2 - the shape of the change (schema, validator, write, read-back, form, test) is the same for almost every field you will ever add to a CRUD feature. The sections after it are review notes: they tell you what a good answer to each remaining task looks like without writing it for you.

## Worked answer: core task 1, the draft description

Decide the domain question first, because everything else follows from it: **the description is public puzzle content**, shown beside the board, so it freezes at publication exactly like the words do. That single decision is what puts the field inside `puzzleDraft` (rather than in a separate metadata route) and inside the `publishedAt: null, isPublished: false` guard already on the update.

### 1. Schema - `prisma/schema.prisma`

```prisma
model Puzzle {
  id          String        @id @default(cuid())
  locale      String
  size        PuzzleSize
  date        DateTime?
  type        PuzzleType
  theme       String?
  title       String?
  description String?        // <- new: nullable, so existing rows need no backfill
  isPublished Boolean       @default(false)
  ...
}
```

Nullable with no default is the cheap choice and the right one here: a non-null column with `@default("")` would require rewriting every existing row and would make "never written" indistinguishable from "deliberately empty". Generate the migration rather than pushing:

```bash
npx prisma migrate dev --name add_puzzle_description
```

Read the generated `migration.sql` before committing it. It should be exactly one `ALTER TABLE "Puzzle" ADD COLUMN "description" TEXT;` - if it contains a `DROP`, your schema drifted and you are about to lose data.

### 2. Validator - `src/lib/puzzles/validation.js`

`puzzleDraft` starts with `object(value, [...])`, which **rejects unknown fields**. That means adding the key to the allow-list is not optional: without it, a client sending `description` gets "Unknown field." and a very confusing 400.

```js
export function optionalText(value, max, label) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new InputError(`${label} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length > max)
    throw new InputError(`${label} must contain at most ${max} characters.`);
  return trimmed;
}

export function puzzleDraft(value) {
  object(value, ["title", "date", "locale", "rootLabel", "description", "categories"]);
  const title = text(value.title, 120, "Title"),
    date = dateString(value.date),
    locale = localeValue(value.locale),
    rootLabel = text(value.rootLabel, 80, "Root label"),
    description = optionalText(value.description, 280, "Description");
  ...
  return { title, date, locale, rootLabel, description, categories };
}
```

Note the deliberate asymmetry with `text()`: `text` rejects an empty string (a puzzle must have a title), while `optionalText` normalises whitespace-only input to `""`. That is the practice chapter's question answered - **whitespace-only becomes empty, not an error** - because an author who selects the text and deletes it means "no description", and forcing them to discover a validation message for that is hostile. Write the decision down; the opposite choice is defensible, the *undocumented* choice is not.

### 3. The write - `src/lib/puzzles/authoring.js`

Two places, because create and update are separate functions. In `createPuzzle`:

```js
data: { id, title: draft.title, description: draft.description, date: dateValue(draft.date), locale: draft.locale, size: "MINI", type: "DAILY" },
```

and in `updatePuzzle`, inside the **conditional** update - not as a second statement afterwards:

```js
const changed = await tx.puzzle.updateMany({
  where: { id, version, publishedAt: null, isPublished: false },
  data: {
    title: draft.title,
    description: draft.description,
    date: dateValue(draft.date),
    locale: draft.locale,
    version: { increment: 1 },
  },
});
if (changed.count !== 1)
  throw new InputError("Puzzle changed while saving.", 409);
```

This is the step people get wrong. A `tx.puzzle.update({ where: { id }, data: { description } })` added after the conditional update would write the description even when the conditional update matched zero rows in a version of the code where the conflict is not thrown immediately - and worse, it would write it to a *published* puzzle, quietly defeating the immutability rule that the `publishedAt: null` predicate exists to enforce. The rule is: one row, one statement, all its fields.

### 4. The read-back - `asDraft`

`detail()` returns `{ ...puzzle, draft: asDraft(puzzle), state }`, so the raw column is already in the response. But the editor round-trips through `draft`, and `asDraft` builds that object field by field ([`authoring.js:28-44`](../src/lib/puzzles/authoring.js)):

```js
return {
  title: puzzle.title ?? "",
  description: puzzle.description ?? "",
  date: puzzle.date?.toISOString().slice(0, 10) ?? "",
  locale: puzzle.locale,
  rootLabel: root?.themeLabel ?? "",
  categories: leaves.map(...),
};
```

Miss this line and the symptom is nasty: the author types a description, saves successfully, reloads, and the field is empty - because the form was rehydrated from a `draft` that never had the key. Worse, the next save then sends `description: ""` and *erases* the stored value. Note also that `asDraft` feeds `publishPuzzle`, which re-validates with `puzzleDraft(asDraft(row))`; a field that `asDraft` omits but `puzzleDraft` requires would make publication fail on previously fine rows.

### 5. The form - `src/components/globs/PuzzleStudio.js`

Add the key to `emptyDraft()` so a new editor is not `undefined`-shaped:

```js
const emptyDraft = () => ({
  title: "",
  description: "",
  date: new Date().toISOString().slice(0, 10),
  ...
});
```

and one control beside the title input, inside the same `<fieldset disabled={busy || frozen}>` - which is how it inherits the frozen-when-published behaviour for free:

```jsx
<label>
  Description (optional)
  <textarea
    maxLength={280}
    rows={3}
    value={editor.draft.description}
    onChange={(e) => change({ ...editor.draft, description: e.target.value })}
  />
</label>
```

`maxLength` here is convenience, not enforcement: the server bound in step 2 is the one that matters, and the practice chapter asks you to prove it by sending 281 characters with `curl`.

### 6. The test - `tests/model.test.js`

The model suite needs no database, so this is the test you run on every edit:

```js
test("draft description is optional, trimmed, bounded and frozen into the draft", () => {
  assert.equal(puzzleDraft(draft()).description, "");
  assert.equal(puzzleDraft({ ...draft(), description: "  A short note  " }).description, "A short note");
  assert.equal(puzzleDraft({ ...draft(), description: "   " }).description, "");
  assert.equal(puzzleDraft({ ...draft(), description: null }).description, "");
  assert.throws(() => puzzleDraft({ ...draft(), description: "x".repeat(281) }), /at most 280/);
  assert.throws(() => puzzleDraft({ ...draft(), description: 42 }), /must be text/);
});
```

Six assertions, one per decision made above. Then one database case, because the model suite cannot see a transaction:

```js
test("an invalid description cannot partially replace categories", async () => {
  const input = draft(), created = await createPuzzle(db, input);
  await assert.rejects(
    updatePuzzle(db, created.id, 1, { ...input, description: "x".repeat(281), categories: input.categories.map((c, i) => ({ ...c, label: "Replacement " + i })) }),
    (e) => e.status === 400,
  );
  const after = await getPuzzle(db, created.id);
  assert.equal(after.version, 1);
  assert.deepEqual(after.draft.categories, input.categories);
});
```

This is the assertion the practice task actually asks for, and it passes for a reason worth noticing: `puzzleDraft(input)` runs *before* `db.$transaction` in `updatePuzzle`, so an invalid description never opens a transaction at all. Validate first, then write - so that "rejected" and "rolled back" are different code paths and only one of them costs a round trip.

### What to check before calling it done

- `curl` the PUT with `description` 281 characters long: 400, and `getPuzzle` shows the old values.
- Publish a puzzle, then PUT a new description: 409 "Published puzzle content is immutable", not a silent success.
- Save, reload the studio, and confirm the description comes back - this is the `asDraft` bug above.
- `npm test` for the validator cases, `npm run test:database` for the transaction case, and `npm run verify` before you believe the form works.

## Review notes for the remaining tasks

For a description field, the worked answer above takes the decision "public puzzle content, frozen at publication". If you chose "private author metadata" instead, the whole shape changes: the field leaves `puzzleDraft`, gets its own route or its own column outside the freeze predicate, and needs its own test that it *can* be edited after publication. Either answer is defensible; what is not defensible is a database column alone, or a form-only maximum that a direct API call walks straight past.

For date-range filtering, normalize valid calendar strings to UTC boundaries. A range ending at the start of the following day avoids inventing a final millisecond and makes adjacent ranges compose cleanly. Keep count and list queries on the same snapshot if the UI presents them as one coherent result. The current list service uses a repeatable-read transaction for that reason. Stable ordering prevents arbitrary record movement between requests, although offset pagination still shifts when data changes.

For individual authors, make the ownership predicate part of the database operation. Checking ownership once and later updating only by identifier leaves a gap if ownership can change concurrently. Decide whether inaccessible records appear missing or forbidden, then apply the policy consistently. The current shared token does not identify an individual actor, so its audit trail describes operations rather than proving which person performed them. State that limitation instead of assigning a fictional username.

For idempotent creation, distinguish a record version from an operation identity. Version 4 describes the accepted state of a puzzle; an idempotency key identifies one requested creation attempt. A durable receipt should include a fingerprint so the same key cannot silently accept different words. The receipt and puzzle must commit together. Otherwise a crash can leave a receipt without a puzzle or a puzzle without its receipt.

For notifications, an outbox row records intent in the publication transaction. A worker later attempts delivery and records acknowledgement. The external service and database do not share one atomic commit, so duplicate delivery remains a design question. Explain the receiver's deduplication or the limits of the chosen delivery guarantee. Avoid claiming “exactly once” merely because a retry loop has a unique identifier.

For larger puzzles, validate the hierarchy before recursive counting or payload generation. Strictly increasing parent levels rule out cycles and make ancestry checks easier to reason about. Preserve every original leaf exactly once in a board snapshot. A saved tile should not claim leaves from another group merely because its label looks plausible.

A useful review asks for one successful trace, one stale trace, and one rollback trace. The author should identify the exact conditional SQL write, the transaction containing audit insertion, and the UI state retained on rejection. Screenshots help assess clarity; they do not replace those traces.

## Review notes for the warm-ups

**W1, the version in the conflict message.** The mistake to catch in review is reading the version *again* to build the message. `current()` already holds `row`; a second `findUnique` is one more chance for the number to be stale by the time the author reads it, and it costs a query on the unhappy path. Also check that the caller still receives 409 and not 400: `new InputError(message)` defaults to 400, so the status argument is not optional here.

**W2, the locale filter.** Two review questions. First, is `localeValue` reused, or has a second list of allowed locales appeared? Second - the one people miss - does the predicate reach the `count` query as well as the `findMany`? `listPuzzles` builds one `where` object and passes it to both inside `db.$transaction([...])`; a filter applied to only one of them produces a total that does not match the rows, and the bug only shows up once the data is big enough to paginate.

**W3, the request id.** The right answer to "why hide the error text" is: the 503 branch catches *anything unrecognised*, which includes Prisma errors whose messages contain connection strings, table structure and sometimes row values. The `requestId` gives the author something to quote and the operator something to grep, without turning an error banner into an information disclosure. If the learner's answer is "because it looks unprofessional", push back.

**W4, what Undo restores.** After one correct merge, one wrong merge, one hint and one undo, the state is `mistakes 0`, `moveCount 0`, `hintsUsed 1`, and a 16-tile board. The wrong merge pushed no snapshot, so `undo` pops the snapshot taken *before the correct merge*. That snapshot holds `mistakes: 0`, so the wrong merge's mistake disappears together with the good merge. Hints are not in `makeUndoSnapshot` (`engine.js:45-55`), so they stay spent. A passing test:

```js
test("undo after a wrong merge also erases the mistake; hints are never refunded", () => {
  let state = initial();
  const a = state.board[0],
    b = state.board.find((t) => t.id !== a.id && t.groupToken === a.groupToken);
  state = applyMerge(state, a.id, b.id);
  const x = state.board[0],
    y = state.board.find((t) => t.level === x.level && t.groupToken !== x.groupToken);
  state = applyMerge(state, x.id, y.id);
  state = consumeHint(state);
  state = undo(state);
  assert.equal(state.mistakes, 0);
  assert.equal(state.moveCount, 0);
  assert.equal(state.board.length, 16);
  assert.equal(state.hintsUsed, 1);
});
```

Feature or bug? If `mistakes` is meant to feed a score or a share text, this is a bug: a player can erase any mistake by undoing their previous good merge and redoing it. The minimal fix records a snapshot on a wrong merge too, or stops restoring `mistakes` in `undo`. Either way, write the rule down first. The good review answer is the product question, not the patch.

## Senior review notes (verified against current source)

These are not exercises. They are things a reviewer with more context would raise about the code as it stands.

- **A programming bug is reported as an outage.** `handle` (`src/lib/http.js:74-90`) maps every error that is neither an `InputError` nor Prisma `P2002`/`P2003` to 503 "The puzzle store is unavailable". A `TypeError` from a typo in `authoring.js` therefore tells the author to check the database. The log line records only `requestId` and `status`, so the operator cannot tell either. A senior fix keeps the safe response but logs `error.name` (not the message) and separates "Prisma said the connection failed" from "our code threw".
- **The `P2002` message assumes which constraint fired.** Every unique violation is reported as "A puzzle already occupies this locale, size and date." `PuzzleGroup` also has `@@unique([puzzleId, level, groupIndex])`. Today that cannot fire, because `draftGroups` generates indices 0–3 under one root, but the first larger-format change (core task 3) could make it fire with a misleading message. Prisma reports the constraint fields in `error.meta.target`. Branching on them costs one line.
- **The result-history guard protects a table nothing writes.** `git grep -n "gameResult" src` finds only the `count` in `deletePuzzle`. No route records a `GameResult`, so "drafts with results cannot be deleted" is exercised only by `tests/database.test.js:186`. The guard is still right to have. The database is the backstop: `GameResult.puzzle` uses `onDelete: NoAction`, so a result inserted between the `count` and the `deleteMany` makes the delete fail with `P2003`, which `handle` maps to 409. That pairing, an application check for a good message plus a constraint for the race, is the pattern to copy.
- **Sequential and concurrent conflicts say different things.** A stale save that arrives after the winner committed fails in `current()` with "Puzzle changed. Keep your draft…". Two saves racing from the same version both pass `current()`; the loser then waits on the winner's row lock and fails at `changed.count !== 1` with "Puzzle changed while saving.". Both are 409. A UI that matches on message text instead of status will treat them differently.
