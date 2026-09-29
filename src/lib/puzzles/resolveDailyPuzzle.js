import { buildPuzzlePayload } from "./payload.js";
import { SAMPLE_PUZZLES } from "./samplePuzzles.js";
import { dailyFilters } from "./validation.js";
import { prisma } from "../prisma.js";
export async function resolveDailyPuzzle(
  filters = {},
  db = prisma,
  { demo = process.env.GLOBS_DEMO_MODE === "true" } = {},
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined) params.set(key, value);
  }
  const { locale, size, date } = dailyFilters(params);
  if (demo) {
    const sample = SAMPLE_PUZZLES.find(
      (p) => p.locale === locale && p.size.toLowerCase() === size,
    );
    return sample
      ? {
          ...buildPuzzlePayload({
            ...sample,
            id: `demo-${date}-${locale}-${size}`,
            date,
          }),
          source: "demo",
        }
      : null;
  }
  const start = new Date(date + "T00:00:00.000Z"),
    end = new Date(start.getTime() + 86400000);
  const puzzle = await db.puzzle.findFirst({
    where: {
      locale,
      size: size.toUpperCase(),
      type: "DAILY",
      isPublished: true,
      date: { gte: start, lt: end },
    },
    include: { groups: true },
    orderBy: { id: "asc" },
  });
  return puzzle ? { ...buildPuzzlePayload(puzzle), source: "database" } : null;
}
