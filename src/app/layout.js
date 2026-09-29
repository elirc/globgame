import "./globals.css";
export const metadata = {
  title: "Globs Puzzle Studio",
  description: "Daily grouping puzzles and a local puzzle-authoring workshop.",
};
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
