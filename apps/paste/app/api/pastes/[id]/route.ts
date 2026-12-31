import { NextResponse } from "next/server";
import { readAppSessionCookie } from "@rigby/auth/oidc";
import { getSessionSecret } from "@/lib/config";
import { consumePaste, getDb, getPasteMeta, hashToken } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!/^[A-Za-z0-9_-]{4,32}$/.test(id)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const url = new URL(req.url);
  const peek = url.searchParams.get("peek") === "1";
  const meta = getPasteMeta(id);
  if (!meta) {
    return NextResponse.json({ error: "Paste not found or expired" }, { status: 404 });
  }

  // Never consume burn-after-read or limited-view pastes on a passive GET
  if (peek || meta.burn_after_read || meta.max_views > 0) {
    return NextResponse.json(
      {
        id: meta.id,
        needsConfirm: Boolean(meta.burn_after_read || meta.max_views > 0),
        burnAfterRead: Boolean(meta.burn_after_read),
        hasPassphrase: Boolean(meta.has_passphrase),
        views: meta.views,
        maxViews: meta.max_views,
        expiresAt: meta.expires_at,
        sizeBytes: meta.size_bytes,
        createdAt: meta.created_at,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const rec = consumePaste(id);
  if (!rec) {
    return NextResponse.json({ error: "Paste not found or expired" }, { status: 404 });
  }

  return NextResponse.json(
    {
      id: rec.id,
      iv: rec.iv,
      ct: rec.ct,
      salt: rec.salt,
      hasPassphrase: Boolean(rec.has_passphrase),
      burnAfterRead: Boolean(rec.burn_after_read),
      views: rec.views,
      maxViews: rec.max_views,
      expiresAt: rec.expires_at,
      sizeBytes: rec.size_bytes,
      createdAt: rec.created_at,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!/^[A-Za-z0-9_-]{4,32}$/.test(id)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const rec = consumePaste(id);
  if (!rec) {
    return NextResponse.json({ error: "Paste not found, expired, or already burned" }, { status: 404 });
  }

  return NextResponse.json(
    {
      id: rec.id,
      iv: rec.iv,
      ct: rec.ct,
      salt: rec.salt,
      hasPassphrase: Boolean(rec.has_passphrase),
      burnAfterRead: Boolean(rec.burn_after_read),
      views: rec.views,
      maxViews: rec.max_views,
      expiresAt: rec.expires_at,
      sizeBytes: rec.size_bytes,
      createdAt: rec.created_at,
      burnedNow: Boolean(rec.burn_after_read || (rec.max_views > 0 && rec.views >= rec.max_views)),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!/^[A-Za-z0-9_-]{4,32}$/.test(id)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const db = getDb();
  const row = db
    .prepare("SELECT owner_sub, delete_token_hash FROM pastes WHERE id = ?")
    .get(id) as { owner_sub: string | null; delete_token_hash: string } | undefined;

  if (!row) {
    return NextResponse.json({ ok: true, alreadyGone: true });
  }

  const deleteToken = req.headers.get("x-delete-token") || "";
  const user = readAppSessionCookie(req, "rigby_paste_user", getSessionSecret());
  const tokenOk = deleteToken.length > 0 && hashToken(deleteToken) === row.delete_token_hash;
  const ownerOk = Boolean(user && row.owner_sub && user.sub === row.owner_sub);

  if (!tokenOk && !ownerOk) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  db.prepare("DELETE FROM pastes WHERE id = ?").run(id);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
