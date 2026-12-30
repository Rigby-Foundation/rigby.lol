import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const mineOnly = url.searchParams.get("mine") === "1";
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit")) || 20));

  if (mineOnly) {
    const user = await getSessionUser(req);
    if (!user) return NextResponse.json({ games: [] });
    const res = await query(
      `SELECT id, mode, category, time_control, rated, result, termination,
              white_name, black_name, white_rating_before, black_rating_before,
              white_rating_delta, black_rating_delta, white_accuracy, black_accuracy,
              white_fairplay_score, black_fairplay_score, opening_name, created_at
       FROM games
       WHERE white_id = $1 OR black_id = $1
       ORDER BY created_at DESC LIMIT $2`,
      [user.id, limit]
    );
    return NextResponse.json({ games: res.rows }, { headers: { "Cache-Control": "no-store" } });
  }

  const res = await query(
    `SELECT id, mode, category, time_control, rated, result, termination,
            white_name, black_name, white_rating_before, black_rating_before,
            white_rating_delta, black_rating_delta, white_accuracy, black_accuracy,
            white_fairplay_score, black_fairplay_score, opening_name, created_at
     FROM games
     ORDER BY created_at DESC LIMIT $1`,
    [limit]
  );
  return NextResponse.json({ games: res.rows }, { headers: { "Cache-Control": "no-store" } });
}
