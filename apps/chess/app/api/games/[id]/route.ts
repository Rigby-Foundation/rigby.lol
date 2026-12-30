import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { analyzeSideFairPlay, type MoveTelemetrySample } from "@/lib/fairplay";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const res = await query("SELECT * FROM games WHERE id = $1 LIMIT 1", [id]);
  if (!res.rows[0]) {
    return NextResponse.json({ error: "Game not found" }, { status: 404 });
  }
  return NextResponse.json({ game: res.rows[0] }, { headers: { "Cache-Control": "no-store" } });
}

// Feed local Stockfish Game Review accuracy back into Postgres + FairPlay score!
export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    whiteAccuracy?: number;
    blackAccuracy?: number;
    openingName?: string;
  };

  const res = await query<{
    id: string;
    white_id: string | null;
    black_id: string | null;
    white_rating_before: number | null;
    black_rating_before: number | null;
    telemetry_json: { w?: MoveTelemetrySample[]; b?: MoveTelemetrySample[] };
  }>(
    "SELECT id, white_id, black_id, white_rating_before, black_rating_before, telemetry_json FROM games WHERE id = $1",
    [id]
  );
  const g = res.rows[0];
  if (!g) return NextResponse.json({ error: "Game not found" }, { status: 404 });

  const whiteSamples = g.telemetry_json?.w || [];
  const blackSamples = g.telemetry_json?.b || [];

  const whiteFp = analyzeSideFairPlay(whiteSamples, {
    accuracy: typeof body.whiteAccuracy === "number" ? body.whiteAccuracy : undefined,
    playerRating: g.white_rating_before ?? 1500,
  });
  const blackFp = analyzeSideFairPlay(blackSamples, {
    accuracy: typeof body.blackAccuracy === "number" ? body.blackAccuracy : undefined,
    playerRating: g.black_rating_before ?? 1500,
  });

  await query(
    `UPDATE games
     SET white_accuracy = COALESCE($1, white_accuracy),
         black_accuracy = COALESCE($2, black_accuracy),
         opening_name = COALESCE($3, opening_name),
         white_fairplay_score = $4,
         black_fairplay_score = $5,
         fairplay_notes_json = $6::jsonb
     WHERE id = $7`,
    [
      typeof body.whiteAccuracy === "number" ? body.whiteAccuracy : null,
      typeof body.blackAccuracy === "number" ? body.blackAccuracy : null,
      body.openingName || null,
      whiteFp.score,
      blackFp.score,
      JSON.stringify({ white: whiteFp, black: blackFp }),
      id,
    ]
  );

  if (g.white_id && whiteFp.score > 0) {
    await query(
      "UPDATE users SET fairplay_score = GREATEST(fairplay_score, $1) WHERE id = $2",
      [whiteFp.score, g.white_id]
    );
  }
  if (g.black_id && blackFp.score > 0) {
    await query(
      "UPDATE users SET fairplay_score = GREATEST(fairplay_score, $1) WHERE id = $2",
      [blackFp.score, g.black_id]
    );
  }

  return NextResponse.json({ ok: true, fairplay: { white: whiteFp, black: blackFp } });
}
