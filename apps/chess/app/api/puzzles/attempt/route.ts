import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { updateGlicko2 } from "@/lib/glicko2";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  const body = (await req.json().catch(() => ({}))) as {
    puzzleId?: string;
    solved?: boolean;
    timeMs?: number;
    rushScore?: number;
  };

  if (typeof body.rushScore === "number" && user) {
    await query(
      "UPDATE users SET puzzle_rush_best = GREATEST(puzzle_rush_best, $1) WHERE id = $2",
      [Math.max(0, Math.floor(body.rushScore)), user.id]
    );
    return NextResponse.json({ ok: true });
  }

  if (!body.puzzleId || typeof body.solved !== "boolean") {
    return NextResponse.json({ error: "Missing puzzle attempt payload" }, { status: 400 });
  }

  const pRes = await query<{ id: string; rating: number }>(
    "SELECT id, rating FROM puzzles WHERE id = $1",
    [body.puzzleId]
  );
  const puzzle = pRes.rows[0];
  if (!puzzle) return NextResponse.json({ error: "Puzzle not found" }, { status: 404 });

  let newRating: number | null = null;
  let delta = 0;

  if (user) {
    await query(
      "INSERT INTO puzzle_attempts (user_id, puzzle_id, solved, time_ms) VALUES ($1, $2, $3, $4)",
      [user.id, puzzle.id, body.solved, Math.max(0, Math.floor(Number(body.timeMs) || 0))]
    );

    const uRes = await query<{ puzzle_rating: number; puzzle_rd: number; puzzle_vol: number }>(
      "SELECT puzzle_rating, puzzle_rd, puzzle_vol FROM users WHERE id = $1",
      [user.id]
    );
    if (uRes.rows[0]) {
      const cur = {
        rating: Number(uRes.rows[0].puzzle_rating),
        rd: Number(uRes.rows[0].puzzle_rd),
        vol: Number(uRes.rows[0].puzzle_vol),
      };
      const next = updateGlicko2(
        cur,
        { rating: Number(puzzle.rating), rd: 85, vol: 0.06 },
        body.solved ? 1 : 0
      );
      delta = Math.round((next.rating - cur.rating) * 10) / 10;
      newRating = Math.round(next.rating);

      await query(
        "UPDATE users SET puzzle_rating = $1, puzzle_rd = $2, puzzle_vol = $3 WHERE id = $4",
        [next.rating, next.rd, next.vol, user.id]
      );
    }
  }

  return NextResponse.json({ ok: true, newRating, delta });
}
