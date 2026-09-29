import { PrismaClient } from "@prisma/client";
import { SAMPLE_PUZZLES } from "../src/lib/puzzles/samplePuzzles.js";
const db = new PrismaClient();
try {
  let created = 0;
  for (const sample of SAMPLE_PUZZLES) {
    await db.$transaction(async (tx) => {
      if (await tx.puzzle.findUnique({ where: { id: sample.id } })) return;
      const { groups, ...data } = sample;
      await tx.puzzle.create({
        data: {
          ...data,
          date: new Date(sample.date + "T00:00:00.000Z"),
          publishedAt: new Date(),
        },
      });
      await tx.puzzleGroup.createMany({
        data: groups.map((g) => ({ ...g, puzzleId: sample.id })),
      });
      await tx.puzzleAudit.create({
        data: { puzzleId: sample.id, action: "SEED", version: 1 },
      });
      created++;
    });
  }
  console.log(
    `Created ${created} sample editions; existing records were left unchanged.`,
  );
} catch (error) {
  console.error(
    "Seed failed. Check the local database and date uniqueness; existing data was not replaced.",
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
