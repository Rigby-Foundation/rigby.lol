import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession, writeAuditLog } from "@/lib/auth";

export const dynamic = "force-dynamic";

function sanitizeRedirectUris(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
    ? raw.split(/\r?\n|,/)
    : [];
  const valid: string[] = [];
  for (const item of list) {
    const s = String(item || "").trim();
    if (!s) continue;
    try {
      const u = new URL(s);
      if (u.protocol === "https:" || u.hostname === "localhost" || u.hostname === "127.0.0.1") {
        if (!valid.includes(u.toString())) valid.push(u.toString());
      }
    } catch {
      // skip invalid url
    }
  }
  return valid;
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;

  const existing = (
    await query<{ id: string; owner_user_id: string | null; client_id: string; is_first_party: boolean }>(
      `SELECT id, owner_user_id, client_id, is_first_party FROM oauth_clients WHERE id = $1`,
      [id]
    )
  ).rows[0];

  if (!existing) return NextResponse.json({ error: "App not found" }, { status: 404 });
  if (sess.user.role !== "admin" && existing.owner_user_id !== sess.user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    description?: string;
    homepageUrl?: string;
    redirectUris?: string[] | string;
    isFirstParty?: boolean;
  };

  const redirectUris =
    body.redirectUris !== undefined ? sanitizeRedirectUris(body.redirectUris) : undefined;
  if (redirectUris !== undefined && redirectUris.length === 0) {
    return NextResponse.json({ error: "At least one valid redirect URI is required." }, { status: 400 });
  }

  const nextFirstParty =
    sess.user.role === "admin" && body.isFirstParty !== undefined
      ? Boolean(body.isFirstParty)
      : existing.is_first_party;

  await query(
    `UPDATE oauth_clients
     SET name = COALESCE($1, name),
         description = COALESCE($2, description),
         homepage_url = COALESCE($3, homepage_url),
         redirect_uris = COALESCE($4, redirect_uris),
         is_first_party = $5
     WHERE id = $6`,
    [
      body.name ? String(body.name).trim().slice(0, 64) : null,
      body.description !== undefined ? String(body.description).trim().slice(0, 200) : null,
      body.homepageUrl !== undefined ? String(body.homepageUrl).trim().slice(0, 200) : null,
      redirectUris ?? null,
      nextFirstParty,
      id,
    ]
  );

  await writeAuditLog(sess.user.id, "developer.app_updated", `Updated OAuth app ${existing.client_id}`, req);
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;

  const existing = (
    await query<{ id: string; owner_user_id: string | null; client_id: string }>(
      `SELECT id, owner_user_id, client_id FROM oauth_clients WHERE id = $1`,
      [id]
    )
  ).rows[0];
  if (!existing) return NextResponse.json({ error: "App not found" }, { status: 404 });
  if (sess.user.role !== "admin" && existing.owner_user_id !== sess.user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await query(`DELETE FROM oauth_clients WHERE id = $1`, [id]);
  await writeAuditLog(sess.user.id, "developer.app_deleted", `Deleted OAuth app ${existing.client_id}`, req);
  return NextResponse.json({ ok: true });
}
