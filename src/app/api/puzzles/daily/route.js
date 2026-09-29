import { resolveDailyPuzzle } from "@/lib/puzzles/resolveDailyPuzzle";
import { dailyFilters } from "@/lib/puzzles/validation";
import { handle, respond } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET(request) {
  return handle(
    request,
    async () => {
      const puzzle = await resolveDailyPuzzle(
        dailyFilters(new URL(request.url).searchParams),
      );
      return puzzle
        ? respond(puzzle)
        : respond({ error: "No published puzzle matches these filters." }, 404);
    },
    { author: false },
  );
}
