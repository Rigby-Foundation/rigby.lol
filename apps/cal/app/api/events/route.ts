import { NextResponse } from "next/server";
import { readAppSessionCookie } from "@rigby/auth/oidc";
import { getSessionSecret } from "@/lib/config";
import { getDb, type EncryptedEventRow } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = readAppSessionCookie(req, "rigby_cal_user", getSessionSecret());
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = getDb();
  const rows = db
    .prepare(
      "SELECT id, iv, ct, updated_at, deleted FROM cal_events WHERE owner_sub = ? AND deleted = 0 ORDER BY updated_at DESC"
    )
    .all(user.sub) as unknown as EncryptedEventRow[];

  return NextResponse.json(
    {
      events: rows.map((r) => ({
        id: r.id,
        iv: r.iv,
        ct: r.ct,
        updatedAt: r.updated_at,
      })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: Request) {
  const user = readAppSessionCookie(req, "rigby_cal_user", getSessionSecret());
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json()) as {
    id?: string;
    iv?: string;
    ct?: string;
    updatedAt?: number;
  };
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const iv = typeof body.iv === "string" ? body.iv.trim() : "";
  const ct = typeof body.ct === "string" ? body.ct.trim() : "";

  if (!id || id.length > 64 || !iv || !ct || ct.length > 200_000) {
    return NextResponse.json({ error: "Invalid encrypted event" }, { status: 400 });
  }

  const db = getDb();
  const now = typeof body.updatedAt === "number" ? body.updatedAt : Date.now();
  db.prepare(
    `INSERT INTO cal_events (id, owner_sub, iv, ct, updated_at, deleted)
     VALUES (?, ?, ?, ?, ?, 0)
     ON CONFLICT(owner_sub, id) DO UPDATE SET
       iv = excluded.iv,
       ct = excluded.ct,
       updated_at = excluded.updated_at,
       deleted = 0`
  ).run(id, user.sub, iv, ct, now);

  return NextResponse.json({ ok: true, id, updatedAt: now }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(req: Request) {
  const user = readAppSessionCookie(req, "rigby_cal_user", getSessionSecret());
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const id = (url.searchParams.get("id") || "").trim();
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  const db = getDb();
  db.prepare("DELETE FROM cal_events WHERE owner_sub = ? AND id = ?").run(user.sub, id);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
