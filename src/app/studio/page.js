import Link from "next/link";
import PuzzleStudio from "@/components/globs/PuzzleStudio";
export default function StudioPage() {
  return (
    <main className="studio">
      <nav>
        <Link href="/">← Play puzzles</Link>
      </nav>
      <header>
        <p className="eyebrow">AUTHORING WORKSHOP</p>
        <h1>Puzzle studio</h1>
        <p>
          Build a sixteen-word mini puzzle, review its groups, then publish an
          immutable daily edition.
        </p>
      </header>
      <PuzzleStudio />
    </main>
  );
}
