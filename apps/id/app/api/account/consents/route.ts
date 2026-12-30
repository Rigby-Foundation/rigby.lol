import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession, writeAuditLog } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const res = await query<{
    client_id: string;
    name: string;
    description: string;
    homepage_url: string;
    is_first_party: boolean;
    scopes: string[];
    granted_at: string;
    updated_at: string;
  }>(
    `SELECT c.client_id, a.name, a.description, a.homepage_url, a.is_first_party,
            c.scopes, c.granted_at, c.updated_at
     FROM oauth_consents c
     JOIN oauth_clients a ON a.client_id = c.client_id
     WHERE c.user_id = $1
     ORDER BY c.updated_at DESC`,
    [sess.user.id]
  );

  return NextResponse.json({ consents: res.rows }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(req: Request) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const clientId = (url.searchParams.get("clientId") || "").trim();
  if (!clientId) return NextResponse.json({ error: "Missing clientId" }, { status: 400 });

  await query(`DELETE FROM oauth_consents WHERE user_id = $1 AND client_id = $2`, [
    sess.user.id,
    clientId,
  ]);
  await query(
    `UPDATE oauth_tokens SET revoked_at = NOW() WHERE user_id = $1 AND client_id = $2 AND revoked_at IS NULL`,
    [sess.user.id, clientId]
  );
  await writeAuditLog(sess.user.id, "oauth.app_revoked", `Revoked access for ${clientId}`, req);
  return NextResponse.json({ ok: true });
}
