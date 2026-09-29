import Link from "next/link";
import GameClient from "@/components/globs/GameClient";
import { resolveDailyPuzzle } from "@/lib/puzzles/resolveDailyPuzzle";
import { dailyFilters, InputError } from "@/lib/puzzles/validation";
export const dynamic = "force-dynamic";
export default async function Home({ searchParams }) {
  const values = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values ?? {})) {
    for (const item of Array.isArray(value) ? value : [value])
      params.append(key, item);
  }
  let puzzle, error;
  try {
    puzzle = await resolveDailyPuzzle(dailyFilters(params));
  } catch (e) {
    error =
      e instanceof InputError
        ? e.message
        : "The puzzle database is unavailable. Check your local setup and retry.";
  }
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-5 px-4 py-6 sm:px-6 lg:px-10">
      <nav className="flex gap-5">
        <Link href="/">Play</Link>
        <Link href="/studio">Puzzle studio</Link>
      </nav>
      {error ? (
        <section role="alert">
          <h1 className="text-2xl">Puzzle could not load</h1>
          <p>{error}</p>
          <Link href="/">Retry today</Link>
        </section>
      ) : !puzzle ? (
        <section>
          <h1 className="text-2xl">No puzzle available</h1>
          <p>
            Publish a puzzle for this date in the studio, or explicitly enable
            the sample mode described in the README.
          </p>
        </section>
      ) : (
        <>
          <p className="rounded-xl border border-slate-300 bg-white p-3">
            {puzzle.source === "demo"
              ? "Demo sample — this is practice content, not a published daily puzzle."
              : "Published daily puzzle"}
          </p>
          <GameClient key={puzzle.puzzleId} puzzle={puzzle} />
        </>
      )}
    </main>
  );
}
