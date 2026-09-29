import { prisma } from "@/lib/prisma";
import { handle, readJson, respond } from "@/lib/http";
import { createPuzzle, listPuzzles } from "@/lib/puzzles/authoring";
import { listFilters } from "@/lib/puzzles/validation";
export const dynamic = "force-dynamic";
export async function GET(request) {
  return handle(request, async () =>
    respond(
      await listPuzzles(prisma, listFilters(new URL(request.url).searchParams)),
    ),
  );
}
export async function POST(request) {
  return handle(request, async () => {
    const result = await createPuzzle(prisma, await readJson(request));
    return respond(result, 201, {
      Location: "/api/studio/puzzles/" + result.id,
    });
  });
}
