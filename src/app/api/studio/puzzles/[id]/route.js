import { prisma } from "@/lib/prisma";
import { handle, readJson, respond } from "@/lib/http";
import { deletePuzzle, getPuzzle, updatePuzzle } from "@/lib/puzzles/authoring";
import { object } from "@/lib/puzzles/validation";
export const dynamic = "force-dynamic";
export async function GET(request, context) {
  return handle(request, async () =>
    respond(await getPuzzle(prisma, (await context.params).id)),
  );
}
export async function PUT(request, context) {
  return handle(request, async () => {
    const input = object(await readJson(request), ["version", "draft"]);
    return respond(
      await updatePuzzle(
        prisma,
        (await context.params).id,
        input.version,
        input.draft,
      ),
    );
  });
}
export async function DELETE(request, context) {
  return handle(request, async () => {
    const input = object(await readJson(request), ["version"]);
    return respond(
      await deletePuzzle(prisma, (await context.params).id, input.version),
    );
  });
}
