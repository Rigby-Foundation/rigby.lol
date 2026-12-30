import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser(req);

  const suspiciousGames = await query(
    `SELECT id, category, time_control, result, white_id, black_id, white_name, black_name,
            white_accuracy, black_accuracy, white_fairplay_score, black_fairplay_score,
            fairplay_notes_json, created_at
     FROM games
     WHERE GREATEST(COALESCE(white_fairplay_score, 0), COALESCE(black_fairplay_score, 0)) >= 25
     ORDER BY GREATEST(COALESCE(white_fairplay_score, 0), COALESCE(black_fairplay_score, 0)) DESC, created_at DESC
     LIMIT 25`
  );

  const reports = await query(
    `SELECT r.id, r.game_id, r.reason, r.status, r.resolution_note, r.created_at,
            u.username AS reported_username, u.id AS reported_user_id, u.fairplay_status
     FROM fairplay_reports r
     LEFT JOIN users u ON u.id = r.reported_user_id
     ORDER BY r.created_at DESC LIMIT 30`
  );

  const statsRes = await query<{ total_games: string; flagged_users: string; refunded_count: string }>(
    `SELECT
       (SELECT COUNT(*) FROM games) AS total_games,
       (SELECT COUNT(*) FROM users WHERE fairplay_status = 'banned') AS flagged_users,
       (SELECT COUNT(*) FROM rating_refunds) AS refunded_count`
  );

  return NextResponse.json(
    {
      isAdmin: user?.role === "admin",
      stats: statsRes.rows[0],
      suspiciousGames: suspiciousGames.rows,
      reports: reports.rows,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  const body = (await req.json().catch(() => ({}))) as {
    action?: "report" | "ban_and_refund" | "clear";
    gameId?: string;
    reportedUsername?: string;
    reason?: string;
    userId?: string;
  };

  if (body.action === "report" || !body.action) {
    const reason = String(body.reason || "Suspected engine assistance").trim().slice(0, 300);
    let reportedUserId: string | null = body.userId || null;

    if (!reportedUserId && body.reportedUsername) {
      const r = await query<{ id: string }>(
        "SELECT id FROM users WHERE username_lower = $1 LIMIT 1",
        [body.reportedUsername.trim().toLowerCase()]
      );
      reportedUserId = r.rows[0]?.id || null;
    }

    await query(
      `INSERT INTO fairplay_reports (game_id, reported_user_id, reporter_user_id, reason)
       VALUES ($1, $2, $3, $4)`,
      [body.gameId || null, reportedUserId, user?.id || null, reason]
    );
    return NextResponse.json({ ok: true }, { status: 201 });
  }

  // Admin moderation actions: ban + automatic Glicko-2 rating refund to recent victims!
  if (!user || user.role !== "admin") {
    return NextResponse.json({ error: "Admin privileges required." }, { status: 403 });
  }

  if (body.action === "ban_and_refund" && body.userId) {
    const cheaterId = body.userId;
    await query("UPDATE users SET fairplay_status = 'banned', fairplay_score = 100 WHERE id = $1", [
      cheaterId,
    ]);

    // Refund rating points to opponents who lost to this cheater in rated games
    const lostGames = await query<{
      id: string;
      category: string;
      white_id: string | null;
      black_id: string | null;
      result: string;
      white_rating_delta: number;
      black_rating_delta: number;
    }>(
      `SELECT id, category, white_id, black_id, result, white_rating_delta, black_rating_delta
       FROM games
       WHERE rated = TRUE AND (
         (white_id = $1 AND result = '1-0' AND black_id IS NOT NULL)
         OR (black_id = $1 AND result = '0-1' AND white_id IS NOT NULL)
       )
       ORDER BY created_at DESC LIMIT 40`,
      [cheaterId]
    );

    let refundedPlayers = 0;
    for (const g of lostGames.rows) {
      const victimId = g.white_id === cheaterId ? g.black_id : g.white_id;
      const victimLoss = g.white_id === cheaterId ? Number(g.black_rating_delta) : Number(g.white_rating_delta);
      if (!victimId || victimLoss >= 0) continue;
      const refund = Math.min(40, Math.abs(victimLoss));
      const cat = ["bullet", "blitz", "rapid", "classical"].includes(g.category) ? g.category : "blitz";

      await query(`UPDATE users SET ${cat}_rating = ${cat}_rating + $1 WHERE id = $2`, [
        refund,
        victimId,
      ]);
      await query(
        `INSERT INTO rating_refunds (user_id, cheater_id, game_id, category, delta)
         VALUES ($1, $2, $3, $4, $5)`,
        [victimId, cheaterId, g.id, cat, refund]
      );
      refundedPlayers++;
    }

    await query(
      "UPDATE fairplay_reports SET status = 'confirmed', resolution_note = $1 WHERE reported_user_id = $2",
      [`Account flagged for FairPlay violation. ${refundedPlayers} rating refund(s) issued.`, cheaterId]
    );

    return NextResponse.json({ ok: true, refundedPlayers });
  }

  if (body.action === "clear" && body.userId) {
    await query("UPDATE users SET fairplay_status = 'clean', fairplay_score = 0 WHERE id = $1", [
      body.userId,
    ]);
    await query(
      "UPDATE fairplay_reports SET status = 'dismissed', resolution_note = 'Cleared after review' WHERE reported_user_id = $1",
      [body.userId]
    );
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Invalid action" }, { status: 400 });
}
