import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  ALIAS_DOMAIN,
  allowCodeRequest,
  getDb,
  hashLoginCode,
  isValidEmail,
} from "@/lib/mail-store";
import { sendMailViaSmtp } from "@/lib/smtp";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: string };
  const email = String(body.email || "").trim().toLowerCase();

  if (!isValidEmail(email)) {
    return NextResponse.json(
      { error: `Enter a valid external email address (cannot be @${ALIAS_DOMAIN}).` },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allowCodeRequest(ip) || !allowCodeRequest(email)) {
    return NextResponse.json(
      { error: "Too many code requests. Wait a few minutes." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = getDb();
  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = hashLoginCode(email, code);
  const now = Math.floor(Date.now() / 1000);

  db.prepare("DELETE FROM login_codes WHERE email = ? OR expires_at < ?").run(email, now);
  db.prepare(
    "INSERT INTO login_codes (email, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?)"
  ).run(email, codeHash, now + 600, now);

  try {
    await sendMailViaSmtp(
      email,
      `Your Rigby Mail login code: ${code}`,
      `Your verification code for Rigby Mail (mail.${ALIAS_DOMAIN}) is:\n\n${code}\n\nThis code expires in 10 minutes. If you did not request this, you can safely ignore this email.`
    );
  } catch (err) {
    console.error("SMTP send failed:", err);
    return NextResponse.json(
      { error: "Failed to deliver verification email. Please try again shortly." },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
