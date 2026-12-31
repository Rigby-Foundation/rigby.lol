import { NextResponse } from "next/server";
import { readAppSessionCookie } from "@rigby/auth/oidc";
import { getSessionSecret } from "@/lib/config";
import { getDb, type VaultRow } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = readAppSessionCookie(req, "rigby_cal_user", getSessionSecret());
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = getDb();
  const row = db
    .prepare("SELECT owner_sub, salt, verifier_iv, verifier_ct, updated_at FROM cal_vaults WHERE owner_sub = ?")
    .get(user.sub) as VaultRow | undefined;

  if (!row) {
    return NextResponse.json({ exists: false }, { headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json(
    {
      exists: true,
      salt: row.salt,
      verifierIv: row.verifier_iv,
      verifierCt: row.verifier_ct,
      updatedAt: row.updated_at,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: Request) {
  const user = readAppSessionCookie(req, "rigby_cal_user", getSessionSecret());
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json()) as {
    salt?: string;
    verifierIv?: string;
    verifierCt?: string;
  };
  if (!body.salt || !body.verifierIv || !body.verifierCt) {
    return NextResponse.json({ error: "Missing vault parameters" }, { status: 400 });
  }

  const db = getDb();
  const now = Date.now();
  db.prepare(
    `INSERT INTO cal_vaults (owner_sub, salt, verifier_iv, verifier_ct, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(owner_sub) DO UPDATE SET
       salt = excluded.salt,
       verifier_iv = excluded.verifier_iv,
       verifier_ct = excluded.verifier_ct,
       updated_at = excluded.updated_at`
  ).run(user.sub, body.salt, body.verifierIv, body.verifierCt, now);

  return NextResponse.json({ ok: true, updatedAt: now }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(req: Request) {
  const user = readAppSessionCookie(req, "rigby_cal_user", getSessionSecret());
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = getDb();
  db.prepare("DELETE FROM cal_events WHERE owner_sub = ?").run(user.sub);
  db.prepare("DELETE FROM cal_vaults WHERE owner_sub = ?").run(user.sub);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
