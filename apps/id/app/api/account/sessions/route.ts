import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession, writeAuditLog } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const res = await query<{
    id: string;
    user_agent: string;
    ip_address: string;
    created_at: string;
    last_seen_at: string;
  }>(
    `SELECT id, user_agent, ip_address, created_at, last_seen_at
     FROM sessions
     WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
     ORDER BY last_seen_at DESC`,
    [sess.user.id]
  );

  return NextResponse.json(
    {
      sessions: res.rows.map((r) => ({ ...r, current: r.id === sess.sessionId })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(req: Request) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  const allOthers = url.searchParams.get("allOthers") === "1";

  if (allOthers) {
    await query(
      `UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
      [sess.user.id, sess.sessionId]
    );
    await writeAuditLog(sess.user.id, "security.sessions_revoked", "Revoked all other active sessions", req);
    return NextResponse.json({ ok: true });
  }

  if (!id) return NextResponse.json({ error: "Missing session id" }, { status: 400 });
  await query(
    `UPDATE sessions SET revoked_at = NOW() WHERE id = $1 AND user_id = $2`,
    [id, sess.user.id]
  );
  await writeAuditLog(sess.user.id, "security.session_revoked", `Revoked session ${id}`, req);
  return NextResponse.json({ ok: true });
}
