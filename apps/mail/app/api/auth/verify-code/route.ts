import { NextResponse } from "next/server";
import { getDb, hashLoginCode, signSession } from "@/lib/mail-store";

export const dynamic = "force-dynamic";

interface LoginCodeRow {
  id: number;
  email: string;
  code_hash: string;
  expires_at: number;
  used: number;
  attempts: number;
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: string; code?: string };
  const email = String(body.email || "").trim().toLowerCase();
  const code = String(body.code || "").trim();

  if (!email || !/^\d{6}$/.test(code)) {
    return NextResponse.json(
      { error: "Invalid email or 6-digit code." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = getDb();
  const now = Math.floor(Date.now() / 1000);
  const row = db
    .prepare(
      "SELECT * FROM login_codes WHERE email = ? AND used = 0 AND expires_at > ? ORDER BY id DESC LIMIT 1"
    )
    .get(email, now) as LoginCodeRow | undefined;

  if (!row || row.attempts >= 5) {
    return NextResponse.json(
      { error: "Code expired or too many attempts. Request a new code." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const expectedHash = hashLoginCode(email, code);
  if (row.code_hash !== expectedHash) {
    db.prepare("UPDATE login_codes SET attempts = attempts + 1 WHERE id = ?").run(row.id);
    return NextResponse.json(
      { error: "Incorrect code." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  db.prepare("UPDATE login_codes SET used = 1 WHERE id = ?").run(row.id);
  const cookieVal = signSession(email);
  return NextResponse.json(
    { ok: true, email },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": `rigby_mail_sess=${cookieVal}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=${30 * 86400}`,
      },
    }
  );
}
