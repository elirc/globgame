# Trace lab: a puzzle edition from draft to archive

Use the disposable verification database or a separate learning database. Keep a record of each action with columns for puzzle identifier, version, lifecycle state, category count, audit count, and visible editor title. The exercise is complete when you can explain why every accepted or rejected action produced those values.

Every trace below is a row in one table. Keep it in a scratch file and fill it in as you go:

```text
step | action                       | id       | version | state     | groups | audits | editor shows
-----+------------------------------+----------+---------+-----------+--------+--------+----------------
A1   | POST /api/studio/puzzles     | ckx...   | 1       | draft     | 5      | 1      | saved title
A2   | PUT  (version 1)             | ckx...   | 2       | draft     | 5      | 2      | new title
B1   | PUT  (stale version 1)  409  | ckx...   | 2       | draft     | 5      | 2      | retained draft
...
```

Five groups, not four: `draftGroups` writes one root at level 1 plus four leaves at level 0 (`src/lib/puzzles/authoring.js:3-26`). The audit count is the column that catches half-finished work, so never leave it blank.

Useful one-liners while tracing, run against your learning database:

```bash
# what the API says
curl -s -H "Authorization: Bearer $GLOBS_AUTHOR_TOKEN" http://127.0.0.1:3000/api/studio/puzzles/<id> | head -c 400

# what the database says
npx prisma studio            # or:
node --input-type=module -e 'import {PrismaClient} from "@prisma/client"; const db=new PrismaClient(); console.log(await db.puzzleAudit.findMany({orderBy:{id:"asc"}})); await db.$disconnect();'
```

## Trace A: create and edit

Create a draft in `/studio`. Inspect the POST response: it should contain the generated identifier, version 1, and the root plus four child groups. The response also supplies a Location header for the new record. Read the record again and compare the returned draft with the form values. Edit the title and one category, then submit version 1. Verify version 2 and one additional audit record. Record why draft group identifiers can change at this stage.

## Trace B: conflict without partial writes

Open the version-2 draft in a second client. Save version 3 from the first. Submit the older version from the second and inspect the conflict response and request identifier. The second editor should retain its title and words. Export its proposal, then inspect the database: version, metadata, groups, and audit count must reflect only accepted changes. Follow the conditional `updateMany` in the service to identify the statement that prevents the stale write.

## Trace C: publish and archive

Publish the current version after confirming the content freeze. Read the daily public endpoint for its date. It should return a database-sourced payload with the edition's identifier and sixteen tiles. Attempt a direct update and delete; both should fail even if you bypass the disabled form controls. Archive the edition and confirm that the daily resolver no longer returns it. Its `publishedAt` remains populated, so archiving does not turn it back into an editable draft.

## Trace D: local gameplay persistence

Play a valid merge and inspect the local session envelope. Its snapshot changes only after storage accepts the write. Open a second tab before another move, save in the first, then attempt a move in the second. Compare the raw baseline with current storage and explain why the stale board is preserved rather than silently merged. Export the pending move before loading current data.

## Trace E: rollback evidence

Run the database audit-failure test and inspect its log. The injected trigger rejects the audit insertion after update work has started. The assertions reread the puzzle, groups, and audit table to establish that the whole transaction rolled back. Describe what a test using only mocked Prisma calls would fail to prove.

Finish by proposing one operational metric and one alert for a deployed version. Tie each to an observable user problem, such as sustained save failures, rather than collecting every possible event. Keep puzzle words, bearer tokens, and connection strings out of operational logs.
