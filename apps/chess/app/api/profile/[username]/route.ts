import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, context: { params: Promise<{ username: string }> }) {
  const { username } = await context.params;
  const uRes = await query(
    `SELECT id, username, role, fairplay_status, fairplay_score,
            bullet_rating, blitz_rating, rapid_rating, classical_rating,
            puzzle_rating, puzzle_rush_best, created_at
     FROM users WHERE username_lower = $1 LIMIT 1`,
    [username.toLowerCase()]
  );
  const profile = uRes.rows[0];
  if (!profile) {
    return NextResponse.json({ error: "Player not found" }, { status: 404 });
  }

  const gamesRes = await query(
    `SELECT id, mode, category, time_control, rated, result, termination,
            white_id, black_id, white_name, black_name,
            white_rating_before, black_rating_before,
            white_rating_delta, black_rating_delta,
            white_accuracy, black_accuracy,
            white_fairplay_score, black_fairplay_score,
            opening_name, created_at
     FROM games
     WHERE white_id = $1 OR black_id = $1
     ORDER BY created_at DESC LIMIT 40`,
    [profile.id]
  );

  let wins = 0;
  let losses = 0;
  let draws = 0;
  for (const g of gamesRes.rows) {
    const isWhite = g.white_id === profile.id;
    if (g.result === "1/2-1/2") draws++;
    else if ((isWhite && g.result === "1-0") || (!isWhite && g.result === "0-1")) wins++;
    else if (g.result === "1-0" || g.result === "0-1") losses++;
  }

  const refundsRes = await query(
    `SELECT game_id, category, delta, created_at FROM rating_refunds
     WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10`,
    [profile.id]
  );

  return NextResponse.json(
    {
      profile,
      stats: { wins, losses, draws, total: gamesRes.rows.length },
      games: gamesRes.rows,
      refunds: refundsRes.rows,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
