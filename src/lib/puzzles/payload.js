import { createHash } from "node:crypto";

function normalizeDateString(input) {
  if (!input) {
    return new Date().toISOString().slice(0, 10);
  }

  if (typeof input === "string") {
    return input.slice(0, 10);
  }

  return input.toISOString().slice(0, 10);
}

function tokenFromParts(...parts) {
  const value = parts.join(":");
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

function seededShuffle(items, seedText) {
  const seedHex = tokenFromParts("seed", seedText).slice(0, 8);
  let seed = Number.parseInt(seedHex, 16) || 1;
  const output = [...items];

  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4_294_967_296;
  };

  for (let index = output.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(rand() * (index + 1));
    [output[index], output[swapIndex]] = [output[swapIndex], output[index]];
  }

  return output;
}

function computeLeafCounts(groups) {
  const groupsById = new Map();
  const childIdsByParentId = new Map();

  groups.forEach((group) => {
    groupsById.set(group.id, group);

    if (!group.parentGroupId) {
      return;
    }

    const list = childIdsByParentId.get(group.parentGroupId) || [];
    list.push(group.id);
    childIdsByParentId.set(group.parentGroupId, list);
  });

  const memo = new Map();

  const countLeaves = (groupId) => {
    if (memo.has(groupId)) {
      return memo.get(groupId);
    }

    const group = groupsById.get(groupId);
    if (!group) {
      return 0;
    }

    const members = Array.isArray(group.members) ? group.members : [];
    const childIds = childIdsByParentId.get(groupId) || [];

    let count = members.length;
    if (childIds.length > 0) {
      count = childIds.reduce((sum, childId) => sum + countLeaves(childId), 0);
    }

    memo.set(groupId, count);
    return count;
  };

  groups.forEach((group) => countLeaves(group.id));
  return memo;
}

export function buildPuzzlePayload(puzzle) {
  validateGraph(puzzle);

  const orderedGroups = [...puzzle.groups].sort((left, right) => {
    if (left.level === right.level) {
      return left.groupIndex - right.groupIndex;
    }
    return left.level - right.level;
  });

  const leafCounts = computeLeafCounts(orderedGroups);
  const date = normalizeDateString(puzzle.date);
  const groupTokenById = new Map(
    orderedGroups.map((group) => [
      group.id,
      tokenFromParts("group", puzzle.id, group.id),
    ]),
  );

  const groups = orderedGroups.map((group) => ({
    token: groupTokenById.get(group.id),
    level: group.level,
    parentToken: group.parentGroupId
      ? groupTokenById.get(group.parentGroupId)
      : null,
    themeLabel: group.themeLabel,
    emojiHint: group.emojiHint || null,
    totalLeafCount: leafCounts.get(group.id) || 0,
  }));

  const tiles = [];
  orderedGroups
    .filter((group) => group.level === 0)
    .forEach((group) => {
      const groupToken = groupTokenById.get(group.id);
      const members = Array.isArray(group.members) ? group.members : [];

      members.forEach((label, index) => {
        const leafId = `${groupToken}-${index + 1}`;
        tiles.push({
          id: leafId,
          leafId,
          level: 0,
          label: String(label),
          groupToken,
        });
      });
    });

  return {
    puzzleId: puzzle.id,
    locale: puzzle.locale,
    size: String(puzzle.size).toLowerCase(),
    date,
    title: puzzle.title || "Globs",
    groups,
    tiles: seededShuffle(tiles, `${puzzle.id}:${date}`),
  };
}

export function validateGraph(puzzle) {
  if (
    !puzzle ||
    !Array.isArray(puzzle.groups) ||
    !puzzle.groups.length ||
    puzzle.groups.length > 85
  )
    throw new Error("Invalid puzzle group count.");
  const groups = new Map();
  let leaves = 0;
  for (const group of puzzle.groups) {
    if (
      typeof group.id !== "string" ||
      !group.id ||
      groups.has(group.id) ||
      !Number.isInteger(group.level) ||
      group.level < 0 ||
      group.level > 3 ||
      !Array.isArray(group.members) ||
      typeof group.themeLabel !== "string" ||
      !group.themeLabel.trim() ||
      group.themeLabel.length > 80
    )
      throw new Error("Invalid puzzle group.");
    groups.set(group.id, group);
    if (group.level === 0) {
      if (
        group.members.length < 2 ||
        group.members.length > 16 ||
        group.members.some(
          (m) => typeof m !== "string" || !m.trim() || m.length > 60,
        )
      )
        throw new Error("Invalid puzzle members.");
      leaves += group.members.length;
    }
  }
  if (leaves < 2 || leaves > 256) throw new Error("Invalid puzzle leaf count.");
  const roots = puzzle.groups.filter((g) => !g.parentGroupId);
  if (roots.length !== 1) throw new Error("A puzzle needs one root.");
  for (const group of puzzle.groups) {
    if (group.parentGroupId) {
      const parent = groups.get(group.parentGroupId);
      if (!parent || parent.level !== group.level + 1)
        throw new Error("Invalid puzzle hierarchy.");
    }
    if (
      group.level > 0 &&
      puzzle.groups.filter((child) => child.parentGroupId === group.id).length <
        2
    )
      throw new Error("Parent groups need at least two children.");
  }
}
