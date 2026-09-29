import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import {
  createPuzzle,
  updatePuzzle,
  publishPuzzle,
  deletePuzzle,
  getPuzzle,
  listPuzzles,
} from "../src/lib/puzzles/authoring.js";
import { resolveDailyPuzzle } from "../src/lib/puzzles/resolveDailyPuzzle.js";
if (
  process.env.GLOBS_TEST_DATABASE !== "owned-temporary-cluster" ||
  !process.env.DATABASE_URL?.includes("/astra_globs_test?")
)
  throw new Error(
    "Use npm run test:database; an owned disposable database is required.",
  );
const db = new PrismaClient();
let sequence = 0;
const draft = () => ({
  title: "Edition " + ++sequence,
  date: new Date(Date.UTC(2027, 0, sequence)).toISOString().slice(0, 10),
  locale: "en-US",
  rootLabel: "Four concepts",
  categories: Array.from({ length: 4 }, (_, i) => ({
    label: "Category " + i,
    hint: "",
    members: Array.from({ length: 4 }, (_, j) => `Word ${i}-${j}`),
  })),
});
before(async () => {
  await db.$connect();
});
after(async () => {
  await db.$disconnect();
});
test("create, read, update and delete retain an audit trail", async () => {
  const input = draft();
  const created = await createPuzzle(db, input);
  assert.equal(created.groups.length, 5);
  assert.equal(created.version, 1);
  const updated = await updatePuzzle(db, created.id, 1, {
    ...input,
    title: "Revised edition",
  });
  assert.equal(updated.id, created.id);
  assert.equal(updated.version, 2);
  assert.equal((await getPuzzle(db, created.id)).title, "Revised edition");
  await deletePuzzle(db, created.id, 2);
  await assert.rejects(getPuzzle(db, created.id), (e) => e.status === 404);
  assert.deepEqual(
    (
      await db.puzzleAudit.findMany({
        where: { puzzleId: created.id },
        orderBy: { version: "asc" },
      })
    ).map((a) => a.action),
    ["CREATE", "UPDATE", "DELETE"],
  );
});
test("concurrent edits from one version have exactly one winner", async () => {
  const input = draft(),
    created = await createPuzzle(db, input);
  const outcomes = await Promise.allSettled([
    updatePuzzle(db, created.id, 1, { ...input, title: "A" }),
    updatePuzzle(db, created.id, 1, { ...input, title: "B" }),
  ]);
  assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
  assert.equal(
    outcomes.find((o) => o.status === "rejected").reason.status,
    409,
  );
  assert.equal((await getPuzzle(db, created.id)).version, 2);
  assert.equal(
    await db.puzzleAudit.count({ where: { puzzleId: created.id } }),
    2,
  );
});
test("date uniqueness is enforced in the database", async () => {
  const input = draft();
  await createPuzzle(db, input);
  await assert.rejects(createPuzzle(db, input), (e) => e.code === "P2002");
  assert.equal(
    await db.puzzle.count({ where: { date: new Date(input.date) } }),
    1,
  );
});
test("publication freezes content and archive preserves that rule", async () => {
  const input = draft(),
    created = await createPuzzle(db, input);
  const published = await publishPuzzle(db, created.id, 1, true);
  assert.ok(published.publishedAt);
  await assert.rejects(
    updatePuzzle(db, created.id, 2, { ...input, title: "Changed" }),
    (e) => e.status === 409,
  );
  await assert.rejects(
    deletePuzzle(db, created.id, 2),
    (e) => e.status === 409,
  );
  const payload = await resolveDailyPuzzle({ date: input.date }, db, {
    demo: false,
  });
  assert.equal(payload.source, "database");
  assert.equal(payload.puzzleId, created.id);
  const archived = await publishPuzzle(db, created.id, 2, false);
  assert.ok(archived.publishedAt);
  assert.equal(
    await resolveDailyPuzzle({ date: input.date }, db, { demo: false }),
    null,
  );
  await assert.rejects(
    updatePuzzle(db, created.id, 3, input),
    (e) => e.status === 409,
  );
  await assert.rejects(
    deletePuzzle(db, created.id, 3),
    (e) => e.status === 409,
  );
});
test("legacy published rows become permanently frozen when archived", async () => {
  const input = draft(),
    created = await createPuzzle(db, input);
  await db.puzzle.update({
    where: { id: created.id },
    data: { isPublished: true, publishedAt: null },
  });
  const archived = await publishPuzzle(db, created.id, 1, false);
  assert.ok(archived.publishedAt);
  await assert.rejects(
    updatePuzzle(db, created.id, 2, input),
    (e) => e.status === 409,
  );
});
test("stale delete and publication requests cannot change current data", async () => {
  const input = draft(),
    created = await createPuzzle(db, input);
  await updatePuzzle(db, created.id, 1, input);
  await assert.rejects(
    deletePuzzle(db, created.id, 1),
    (e) => e.status === 409,
  );
  await assert.rejects(
    publishPuzzle(db, created.id, 1, true),
    (e) => e.status === 409,
  );
  assert.equal((await getPuzzle(db, created.id)).state, "draft");
});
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
        categories: input.categories.map((c, i) => ({
          ...c,
          label: "Replacement " + i,
        })),
      }),
    );
    const after = await getPuzzle(db, created.id);
    assert.equal(after.title, input.title);
    assert.equal(after.version, 1);
    assert.deepEqual(after.draft.categories, input.categories);
    assert.equal(
      await db.puzzleAudit.count({ where: { puzzleId: created.id } }),
      1,
    );
  } finally {
    await db.$executeRawUnsafe(
      'DROP TRIGGER reject_test_audit ON "PuzzleAudit"',
    );
    await db.$executeRawUnsafe("DROP FUNCTION reject_test_audit()");
  }
});
test("existing results prevent deletion without cascading historical data", async () => {
  const input = draft(),
    created = await createPuzzle(db, input);
  const result = await db.gameResult.create({
    data: { puzzleId: created.id, timeSeconds: 10 },
  });
  await assert.rejects(
    deletePuzzle(db, created.id, 1),
    (e) => e.status === 409,
  );
  await assert.rejects(db.puzzle.delete({ where: { id: created.id } }));
  assert.ok(await db.gameResult.findUnique({ where: { id: result.id } }));
});
test("database paging and filters bound results and preserve stable order", async () => {
  for (let i = 0; i < 22; i++)
    await createPuzzle(db, { ...draft(), title: "Pageable " + i });
  const first = await listPuzzles(db, {
      q: "Pageable",
      page: 1,
      status: "draft",
    }),
    second = await listPuzzles(db, { q: "Pageable", page: 2, status: "draft" });
  assert.equal(first.total, 22);
  assert.equal(first.items.length, 20);
  assert.equal(second.items.length, 2);
  assert.equal(
    new Set([...first.items, ...second.items].map((p) => p.id)).size,
    22,
  );
  assert.deepEqual(
    (await listPuzzles(db, { q: "Pageable", page: 1, status: "draft" })).items,
    first.items,
  );
});
test("database outage is surfaced and demo mode is explicit", async () => {
  const failing = {
    puzzle: {
      findFirst: async () => {
        throw new Error("offline");
      },
    },
  };
  await assert.rejects(
    resolveDailyPuzzle({ date: "2026-09-09" }, failing, { demo: false }),
    /offline/,
  );
  const sample = await resolveDailyPuzzle({ date: "2026-09-09" }, failing, {
    demo: true,
  });
  assert.equal(sample.source, "demo");
  assert.equal(sample.date, "2026-09-09");
  assert.ok(sample.puzzleId.startsWith("demo-"));
});
