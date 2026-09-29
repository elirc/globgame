import { prisma } from "@/lib/prisma";
import { handle, readJson, respond } from "@/lib/http";
import { publishPuzzle } from "@/lib/puzzles/authoring";
import { object } from "@/lib/puzzles/validation";
export const dynamic = "force-dynamic";
export async function PUT(request, context) {
  return handle(request, async () => {
    const input = object(await readJson(request), ["version", "published"]);
    return respond(
      await publishPuzzle(
        prisma,
        (await context.params).id,
        input.version,
        input.published,
      ),
    );
  });
}
