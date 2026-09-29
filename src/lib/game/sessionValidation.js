export function validateSession(initial, saved) {
  const fail = (message) => {
    throw new Error(
      "Saved game: " + message + " Export the original data before resetting.",
    );
  };
  if (
    !saved ||
    typeof saved !== "object" ||
    Array.isArray(saved) ||
    saved.schemaVersion !== 1 ||
    saved.puzzleId !== initial.puzzleId
  )
    fail("incompatible puzzle or schema.");
  const bounded = (value, max = 1000000) =>
    Number.isSafeInteger(value) && value >= 0 && value <= max;
  const allLeaves = new Set(initial.board.flatMap((t) => t.leafIds));
  const originalIds = new Set(initial.board.map((t) => t.id));
  const leafGroups = new Map(
    initial.board.flatMap((t) => t.leafIds.map((leaf) => [leaf, t.groupToken])),
  );
  const groups = initial.groupsByToken;
  const knownTokens = (value) =>
    Array.isArray(value) &&
    value.length <= Object.keys(groups).length &&
    new Set(value).size === value.length &&
    value.every((token) => Object.hasOwn(groups, token));
  const inspectBoard = (board) => {
    if (
      !Array.isArray(board) ||
      !board.length ||
      board.length > initial.board.length
    )
      fail("invalid board size.");
    const ids = new Set(),
      leaves = new Set();
    for (const tile of board) {
      if (
        !tile ||
        typeof tile !== "object" ||
        typeof tile.id !== "string" ||
        !tile.id ||
        (!originalIds.has(tile.id) && !/^m[1-9]\d*$/.test(tile.id)) ||
        tile.id.length > 100 ||
        ids.has(tile.id) ||
        typeof tile.label !== "string" ||
        !tile.label ||
        tile.label.length > 500 ||
        !bounded(tile.level, 4) ||
        !Array.isArray(tile.leafIds) ||
        !tile.leafIds.length ||
        tile.leafIds.length > allLeaves.size ||
        !Array.isArray(tile.fragments) ||
        tile.fragments.length > allLeaves.size ||
        tile.fragments.some((f) => typeof f !== "string" || f.length > 500) ||
        ![null, "rose", "sky", "emerald", "amber"].includes(tile.colorTag)
      )
        fail("invalid tile.");
      ids.add(tile.id);
      if (
        tile.groupToken !== null &&
        (!Object.hasOwn(groups, tile.groupToken) ||
          groups[tile.groupToken].level !== tile.level)
      )
        fail("unknown tile group or level.");
      if (
        tile.groupToken === null &&
        (board.length !== 1 || tile.leafIds.length !== allLeaves.size)
      )
        fail("invalid completed tile.");
      for (const leaf of tile.leafIds) {
        if (!allLeaves.has(leaf) || leaves.has(leaf))
          fail("missing, duplicate or unknown leaves.");
        let expected = leafGroups.get(leaf);
        for (let level = 0; level < tile.level; level++) {
          if (expected === null) fail("tile level exceeds its ancestry.");
          expected = groups[expected].parentToken;
        }
        if (expected !== tile.groupToken)
          fail("tile contains leaves from a different group.");
        leaves.add(leaf);
      }
    }
    if (leaves.size !== allLeaves.size)
      fail("board does not preserve all original leaves.");
  };
  const inspectSnapshot = (value) => {
    if (
      !value ||
      !bounded(value.mistakes) ||
      !bounded(value.moveCount) ||
      !bounded(value.nextId) ||
      value.nextId < 1 ||
      !knownTokens(value.completedGroupTokens) ||
      !["IN_PROGRESS", "COMPLETED"].includes(value.status)
    )
      fail("invalid counters or completion state.");
    inspectBoard(value.board);
    if (
      value.board.some(
        (tile) =>
          /^m[1-9]\d*$/.test(tile.id) &&
          Number(tile.id.slice(1)) >= value.nextId,
      )
    )
      fail("merge identity would be reused.");
    const complete =
      value.board.length === 1 && value.board[0].groupToken === null;
    if (complete !== (value.status === "COMPLETED"))
      fail("completion does not match the board.");
    if (
      value.completedAt !== null &&
      (!Number.isSafeInteger(value.completedAt) ||
        value.completedAt < saved.startTime ||
        value.completedAt > Date.now() + 60000)
    )
      fail("invalid completion time.");
    if (complete !== (value.completedAt !== null))
      fail("completion time is inconsistent.");
  };
  if (
    !Number.isSafeInteger(saved.startTime) ||
    saved.startTime < 0 ||
    saved.startTime > Date.now() + 60000 ||
    !bounded(saved.hintsUsed, 3) ||
    !knownTokens(saved.revealedHintTokens) ||
    saved.hintsUsed !== saved.revealedHintTokens.length ||
    !Array.isArray(saved.undoStack) ||
    saved.undoStack.length > initial.board.length - 1
  )
    fail("invalid clock, hints or history.");
  inspectSnapshot(saved);
  for (const snapshot of saved.undoStack) inspectSnapshot(snapshot);
  return saved;
}
