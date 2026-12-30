import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const theme = (url.searchParams.get("theme") || "").trim();
  const mode = (url.searchParams.get("mode") || "rated").trim(); // rated | rush
  const rushStep = Math.max(0, Number(url.searchParams.get("step")) || 0);
  const exclude = (url.searchParams.get("exclude") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 60);

  const user = await getSessionUser(req);
  const targetRating =
    mode === "rush" ? 750 + rushStep * 75 : Math.round(user?.puzzle_rating || 1200);

  const params: unknown[] = [targetRating];
  const conditions: string[] = [];

  if (theme && theme !== "all") {
    params.push(theme);
    conditions.push(`$${params.length} = ANY(themes)`);
  }
  if (exclude.length > 0) {
    params.push(exclude);
    conditions.push(`NOT (id = ANY($${params.length}::text[]))`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  let res = await query(
    `SELECT id, fen, moves, rating, themes, title
     FROM puzzles ${where}
     ORDER BY ABS(rating - $1) + RANDOM() * 180 ASC
     LIMIT 1`,
    params
  );

  // Fallback if all puzzles excluded
  if (!res.rows[0]) {
    res = await query("SELECT id, fen, moves, rating, themes, title FROM puzzles ORDER BY RANDOM() LIMIT 1");
  }

  return NextResponse.json(
    { puzzle: res.rows[0] || null, userPuzzleRating: user ? Math.round(user.puzzle_rating) : null },
    { headers: { "Cache-Control": "no-store" } }
  );
}
