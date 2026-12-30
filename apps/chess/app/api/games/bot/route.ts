import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  const body = (await req.json().catch(() => ({}))) as {
    pgn?: string;
    finalFen?: string;
    result?: string;
    termination?: string;
    playerColor?: "w" | "b";
    botName?: string;
    botElo?: number;
  };

  if (!body.pgn || !body.finalFen) {
    return NextResponse.json({ error: "Missing game data" }, { status: 400 });
  }

  const id = `bot_${crypto.randomBytes(5).toString("base64url")}`;
  const isWhite = body.playerColor !== "b";
  const playerName = user?.username || "Guest";
  const botName = body.botName || "Stockfish Bot";

  await query(
    `INSERT INTO games (
      id, mode, category, time_control, initial_ms, increment_ms, rated, status,
      result, termination, white_id, black_id, white_name, black_name,
      white_rating_before, black_rating_before, pgn, final_fen
    ) VALUES (
      $1, 'bot', 'rapid', 'Bot', 0, 0, FALSE, 'finished',
      $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
    )`,
    [
      id,
      body.result || "*",
      body.termination || "finished",
      isWhite ? user?.id || null : null,
      !isWhite ? user?.id || null : null,
      isWhite ? playerName : botName,
      isWhite ? botName : playerName,
      isWhite ? user?.rapid_rating || 1500 : body.botElo || 1500,
      isWhite ? body.botElo || 1500 : user?.rapid_rating || 1500,
      body.pgn,
      body.finalFen,
    ]
  );

  return NextResponse.json({ ok: true, id }, { status: 201 });
}
