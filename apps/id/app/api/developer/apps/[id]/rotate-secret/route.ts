import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession, writeAuditLog } from "@/lib/auth";
import { hashPassword, randomToken } from "@/lib/crypto";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;

  const existing = (
    await query<{ id: string; owner_user_id: string | null; client_id: string; is_public: boolean }>(
      `SELECT id, owner_user_id, client_id, is_public FROM oauth_clients WHERE id = $1`,
      [id]
    )
  ).rows[0];

  if (!existing) return NextResponse.json({ error: "App not found" }, { status: 404 });
  if (sess.user.role !== "admin" && existing.owner_user_id !== sess.user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (existing.is_public) {
    return NextResponse.json({ error: "Public PKCE apps do not use a client secret." }, { status: 400 });
  }

  const clientSecret = `rgs_${randomToken(32)}`;
  await query(`UPDATE oauth_clients SET client_secret_hash = $1 WHERE id = $2`, [
    hashPassword(clientSecret),
    id,
  ]);
  await writeAuditLog(
    sess.user.id,
    "developer.secret_rotated",
    `Rotated client_secret for ${existing.client_id}`,
    req
  );

  return NextResponse.json({ ok: true, clientSecret }, { headers: { "Cache-Control": "no-store" } });
}
