# Worked change: safely replace a puzzle draft's categories

Start with a saved, never-published mini puzzle. Open it in the studio and record its identifier and version. Change the title and one category's words. Before pressing Save, fetch the record in another tab or through the authenticated API. The database should still contain the original values: the editor is a proposal until the server accepts it.

Follow the Save handler in [PuzzleStudio.js](../src/components/globs/PuzzleStudio.js). Existing records send a PUT containing `version` and `draft`. The route rejects extra wrapper properties, and `puzzleDraft` validates every editable field. The client does not send `isPublished`, audit timestamps, generated group identifiers, or its own next version. Those values belong to server operations.

Inside [updatePuzzle](../src/lib/puzzles/authoring.js), the transaction first locates the puzzle and checks that the captured version matches. It rejects a previously published edition. The conditional metadata update then matches identifier, version, and draft lifecycle state, incrementing the version atomically. If it affects no row, another request has changed the record and the operation stops.

Here is the whole function, [`src/lib/puzzles/authoring.js:96-123`](../src/lib/puzzles/authoring.js), so you can read the order of operations rather than take my word for it:

```js
export async function updatePuzzle(db, id, version, input) {
  versionValue(version);                       // 1. bound the caller's version
  const draft = puzzleDraft(input);            // 2. validate every editable field
  return db.$transaction(async (tx) => {
    const row = await current(tx, id, version);        // 3. 404 / friendly 409
    if (row.publishedAt || row.isPublished)
      throw new InputError(
        "Published puzzle content is immutable. Create a new draft.",
        409,
      );
    const changed = await tx.puzzle.updateMany({        // 4. THE boundary
      where: { id, version, publishedAt: null, isPublished: false },
      data: {
        title: draft.title,
        date: dateValue(draft.date),
        locale: draft.locale,
        version: { increment: 1 },
      },
    });
    if (changed.count !== 1)
      throw new InputError("Puzzle changed while saving.", 409);
    await tx.puzzleGroup.deleteMany({ where: { puzzleId: id } });   // 5. replace
    await tx.puzzleGroup.createMany({ data: draftGroups(draft, id) });
    await audit(tx, id, "UPDATE", version + 1);                      // 6. audit
    return detail(
      await tx.puzzle.findUniqueOrThrow({ where: { id }, include }),  // 7. read back
    );
  });
}
```

Step 3 and step 4 look redundant and are not. `current()` ([`authoring.js:59-67`](../src/lib/puzzles/authoring.js)) exists to produce a *useful* message - a missing row is a 404, and a version mismatch it can see is the friendly "Puzzle changed. Keep your draft and load current data before retrying." Step 4 is what actually holds: if a competing request commits between step 3 and step 4, step 3 saw nothing wrong and step 4 matches zero rows. Delete step 4's `version` predicate and the function still passes a casual manual test, while losing the only guarantee it has.

Only after acquiring that versioned update does the transaction remove the old draft groups and insert the replacement root and children. Their identifiers are generated on the server. Draft group identities may change during editing because no published game should depend on them yet. Once published, those groups become immutable. Finally, the transaction inserts the audit row and returns the committed detail representation.

Now create a conflict deliberately. Keep the original editor open, update the same record through a second client, and then save the first editor. Expect a conflict, retained fields, and no category replacement. Use Export editor draft before Load current puzzle. Loading current data asks for confirmation because it replaces the open proposal. Reapply the intended change against the new version after reviewing what the other writer changed.

For a rollback experiment, run the disposable database tests. Their temporary audit trigger rejects UPDATE audit rows. The test verifies that title, version, categories, and audit count all remain at their previous accepted values. Checking only the HTTP status would not establish this invariant.

Your extension is a short author-facing description. Add it to the schema, runtime validator, form, detail response, and migration. Decide whether it freezes at publication with the words. Test a boundary-length description, a stale update, and rollback after the metadata statement. Explain why the returned server representation is the source of the new version rather than a client-side increment.

## Predict, then run

Before running anything, write down your answers.

1. Two authors load version 3. A saves first. What is the puzzle's version afterwards, and how many `PuzzleAudit` rows exist?
2. B now saves, still carrying version 3. What HTTP status comes back, and what is the exact response body?
3. After B's rejected save, how many `PuzzleGroup` rows does the puzzle have, and whose category labels are they?

Now check. The literal 409 body from a stale save is:

```json
{"error":"Puzzle changed. Keep your draft and load current data before retrying.","requestId":"3f0c2f4e-…"}
```

with an `X-Request-Id` header carrying the same value. (`requestId` is a fresh `randomUUID()` per request - see `handle` in `src/lib/http.js:67-99`. If the conflict is detected one step later, at the conditional update rather than at the read, the message is the shorter "Puzzle changed while saving." - both are 409, and chapter 6 explains when you see which.)

The database suite proves this without a browser. Run:

```bash
npm run test:database
```

and look for this case name in the output:

```
✔ concurrent edits from one version have exactly one winner
```

Its body ([`tests/database.test.js:63-80`](../tests/database.test.js)) fires two `updatePuzzle` calls at version 1 with `Promise.allSettled`, then asserts exactly one fulfilled, the rejected one carrying `status === 409`, a final `version` of **2** (not 3 - the loser incremented nothing), and exactly **2** audit rows (the CREATE and the one winning UPDATE). Those four assertions are the answers to questions 1 and 2. Question 3 is answered by `audit insert failure rolls back both puzzle and group updates`, quoted in chapter 4.
