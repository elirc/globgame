# Test the boundary that can break the requirement

Run `npm test` for the dependency-light Node model suite. It checks authoring input, query parsing, hierarchy validity, deterministic payloads, successful and rejected merges, session restoration, raw-data preservation, competing local writers, quota failures, and HTTP request boundaries. These tests do not require a running PostgreSQL database. They are useful when changing a validator or a pure engine rule.

Use `npm run test:database` for real transaction checks. The helper creates a new temporary PostgreSQL cluster bound to loopback, selects a free port, creates its own database, generates Prisma, applies migrations, and runs the model and database suites. It then seeds twice, stops PostgreSQL, and removes only its verified temporary directory. Set `POSTGRES_BIN` if your PostgreSQL command-line binaries are installed elsewhere. The helper replaces its own DATABASE_URL; it does not run tests against a personal configured database.

Use `npm run verify` for the complete path, including lint, a production Next.js build, and Chromium workflows against the built server. Install the browser runtime once with `npx playwright install chromium`. Browser tests use isolated contexts and a helper-owned database. This verifies actual form behavior and downloads rather than asserting that a handler function was called.

## Read the rollback test

The claim "if auditing fails, the title and the categories both revert" is worth exactly as much as the test behind it. This one ([`tests/database.test.js:151-184`](../tests/database.test.js)) makes PostgreSQL itself refuse the audit insert, *after* the metadata update and the category replacement have already happened inside the transaction:

```js
test("audit insert failure rolls back both puzzle and group updates", async () => {
  const input = draft(),
    created = await createPuzzle(db, input);
  await db.$executeRawUnsafe(
    `CREATE FUNCTION reject_test_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'UPDATE' THEN RAISE EXCEPTION 'injected audit failure'; END IF; RETURN NEW; END; $$`,
  );
  await db.$executeRawUnsafe(
    `CREATE TRIGGER reject_test_audit BEFORE INSERT ON "PuzzleAudit" FOR EACH ROW EXECUTE FUNCTION reject_test_audit()`,
  );
  try {
    await assert.rejects(
      updatePuzzle(db, created.id, 1, {
        ...input,
        title: "Must roll back",
        categories: input.categories.map((c, i) => ({ ...c, label: "Replacement " + i })),
      }),
    );
    const after = await getPuzzle(db, created.id);
    assert.equal(after.title, input.title);
    assert.equal(after.version, 1);
    assert.deepEqual(after.draft.categories, input.categories);
    assert.equal(await db.puzzleAudit.count({ where: { puzzleId: created.id } }), 1);
  } finally {
    await db.$executeRawUnsafe('DROP TRIGGER reject_test_audit ON "PuzzleAudit"');
    await db.$executeRawUnsafe("DROP FUNCTION reject_test_audit()");
  }
});
```

Four properties make this a real test rather than a demonstration:

1. **The failure is injected in the database, not in JavaScript.** A mocked `audit()` that throws would prove the `catch` works; a trigger proves the *transaction* unwinds statements PostgreSQL had already applied.
2. **It asserts four things, not one.** `assert.rejects` alone would pass even if the title had committed. Title, version, categories and audit count are each checked, because a partial rollback is the bug you are looking for.
3. **`version` is asserted to be 1.** The conditional update did increment it inside the transaction; seeing 1 afterwards is the proof that the increment was discarded too.
4. **The trigger is dropped in `finally`.** Otherwise one failing assertion would poison every later test in the file with "injected audit failure", and you would debug the wrong thing.

Try breaking it: move `await audit(tx, id, "UPDATE", version + 1)` out of the `$transaction` callback in `src/lib/puzzles/authoring.js` and re-run `npm run test:database`. The case fails on `after.title`, because the metadata update has now committed on its own.

## Reproduce a stale edit

Open a draft in two authoring clients. Change different fields without saving. Save A, then B. B should show a conflict and retain its input. Export B's editor draft and inspect the downloaded JSON. Fetch the accepted record and confirm that A's title, categories, and version remain unchanged by B's rejected save. Then load current data in B after confirming the discard.

## Reproduce a local save failure

In a disposable game context, replace storage writes with a function that throws a quota error. Attempt a valid merge. The accepted board should remain intact, the error should stay visible, and Export pending move should contain the proposed result. A success-looking board followed by lost progress on reload would violate the intended behavior.

## Diagnose an unavailable database

The public API reports unavailability rather than silently claiming a sample is today's edition. Use the response's request identifier to correlate a minimal server failure record. The browser displays an actionable setup message. Explicit demo mode is a separate configuration choice and labels the sample in the page. Avoid copying raw SQL errors or environment secrets into a screenshot or bug report.

Read [verification](VERIFICATION.md) for the executed results and remaining limits. A passing model suite does not prove transaction rollback; a passing database suite does not prove that a failed form retains its fields. Each layer contributes different evidence.
