import { randomUUID } from "node:crypto";
import { InputError, puzzleDraft, versionValue } from "./validation.js";
export function draftGroups(draft, puzzleId) {
  const rootId = randomUUID();
  return [
    {
      id: rootId,
      puzzleId,
      level: 1,
      groupIndex: 0,
      themeLabel: draft.rootLabel,
      emojiHint: "",
      members: draft.categories.map((c) => c.label),
      parentGroupId: null,
    },
    ...draft.categories.map((c, index) => ({
      id: randomUUID(),
      puzzleId,
      level: 0,
      groupIndex: index,
      themeLabel: c.label,
      emojiHint: c.hint,
      members: c.members,
      parentGroupId: rootId,
    })),
  ];
}
export function asDraft(puzzle) {
  const root = puzzle.groups.find((g) => g.level === 1 && !g.parentGroupId);
  const leaves = puzzle.groups
    .filter((g) => g.level === 0)
    .sort((a, b) => a.groupIndex - b.groupIndex);
  return {
    title: puzzle.title ?? "",
    date: puzzle.date?.toISOString().slice(0, 10) ?? "",
    locale: puzzle.locale,
    rootLabel: root?.themeLabel ?? "",
    categories: leaves.map((g) => ({
      label: g.themeLabel,
      hint: g.emojiHint ?? "",
      members: g.members,
    })),
  };
}
export function detail(puzzle) {
  return {
    ...puzzle,
    draft: asDraft(puzzle),
    state: puzzle.isPublished
      ? "published"
      : puzzle.publishedAt
        ? "archived"
        : "draft",
  };
}
const include = {
  groups: { orderBy: [{ level: "desc" }, { groupIndex: "asc" }] },
};
async function current(tx, id, version) {
  const row = await tx.puzzle.findUnique({ where: { id }, include });
  if (!row) throw new InputError("Puzzle not found.", 404);
  if (row.version !== version)
    throw new InputError(
      "Puzzle changed. Keep your draft and load current data before retrying.",
      409,
    );
  return row;
}
async function audit(tx, id, action, version) {
  await tx.puzzleAudit.create({ data: { puzzleId: id, action, version } });
}
function dateValue(date) {
  return new Date(date + "T00:00:00.000Z");
}
export async function createPuzzle(db, input) {
  const draft = puzzleDraft(input);
  return db.$transaction(async (tx) => {
    const id = randomUUID();
    await tx.puzzle.create({
      data: {
        id,
        title: draft.title,
        date: dateValue(draft.date),
        locale: draft.locale,
        size: "MINI",
        type: "DAILY",
      },
    });
    await tx.puzzleGroup.createMany({ data: draftGroups(draft, id) });
    await audit(tx, id, "CREATE", 1);
    return detail(
      await tx.puzzle.findUniqueOrThrow({ where: { id }, include }),
    );
  });
}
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
    await tx.puzzleGroup.deleteMany({ where: { puzzleId: id } });
    await tx.puzzleGroup.createMany({ data: draftGroups(draft, id) });
    await audit(tx, id, "UPDATE", version + 1);
    return detail(
      await tx.puzzle.findUniqueOrThrow({ where: { id }, include }),
    );
  });
}
export async function publishPuzzle(db, id, version, published) {
  versionValue(version);
  if (typeof published !== "boolean")
    throw new InputError("Published must be boolean.");
  return db.$transaction(async (tx) => {
    const row = await current(tx, id, version);
    if (row.size !== "MINI" || row.type !== "DAILY")
      throw new InputError(
        "Authoring currently supports daily mini puzzles only.",
        409,
      );
    puzzleDraft(asDraft(row));
    if (row.isPublished === published)
      throw new InputError("Puzzle already has this publication state.", 409);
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
    return detail(
      await tx.puzzle.findUniqueOrThrow({ where: { id }, include }),
    );
  });
}
export async function deletePuzzle(db, id, version) {
  versionValue(version);
  return db.$transaction(async (tx) => {
    const row = await current(tx, id, version);
    if (
      row.publishedAt ||
      row.isPublished ||
      (await tx.gameResult.count({ where: { puzzleId: id } }))
    )
      throw new InputError(
        "Only never-published drafts without results can be deleted.",
        409,
      );
    const removed = await tx.puzzle.deleteMany({
      where: { id, version, publishedAt: null, isPublished: false },
    });
    if (removed.count !== 1)
      throw new InputError("Puzzle changed while deleting.", 409);
    await audit(tx, id, "DELETE", version + 1);
    return { id };
  });
}
export async function getPuzzle(db, id) {
  const row = await db.puzzle.findUnique({ where: { id }, include });
  if (!row) throw new InputError("Puzzle not found.", 404);
  return detail(row);
}
export async function listPuzzles(db, { q, page, status }) {
  const where = {
    AND: [
      { title: { contains: q, mode: "insensitive" } },
      ...(status === "draft"
        ? [{ isPublished: false, publishedAt: null }]
        : status === "published"
          ? [{ isPublished: true }]
          : status === "archived"
            ? [{ isPublished: false, publishedAt: { not: null } }]
            : []),
    ],
  };
  const [total, rows] = await db.$transaction(
    [
      db.puzzle.count({ where }),
      db.puzzle.findMany({
        where,
        orderBy: [{ date: "desc" }, { id: "asc" }],
        skip: (page - 1) * 20,
        take: 20,
        select: {
          id: true,
          title: true,
          date: true,
          locale: true,
          size: true,
          type: true,
          version: true,
          isPublished: true,
          publishedAt: true,
        },
      }),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  return {
    total,
    page,
    pageSize: 20,
    items: rows.map((row) => ({
      ...row,
      state: row.isPublished
        ? "published"
        : row.publishedAt
          ? "archived"
          : "draft",
    })),
  };
}
