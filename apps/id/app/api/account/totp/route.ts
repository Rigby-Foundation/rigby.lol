import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession, writeAuditLog } from "@/lib/auth";
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  verifyTotpCode,
} from "@/lib/crypto";

export const dynamic = "force-dynamic";

// POST: Start TOTP setup (returns secret + otpauth URI)
export async function POST(req: Request) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const secret = generateTotpSecret();
  await query(`UPDATE users SET totp_secret = $1, totp_enabled = FALSE WHERE id = $2`, [
    secret,
    sess.user.id,
  ]);
  const otpauthUri = buildOtpAuthUri(sess.user.username, secret);
  return NextResponse.json({ secret, otpauthUri }, { headers: { "Cache-Control": "no-store" } });
}

// PUT: Verify first 6-digit code & activate TOTP + return 8 recovery codes once
export async function PUT(req: Request) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { code?: string };
  const code = String(body.code || "").trim();

  const row = (
    await query<{ totp_secret: string | null }>(`SELECT totp_secret FROM users WHERE id = $1`, [
      sess.user.id,
    ])
  ).rows[0];
  if (!row?.totp_secret) {
    return NextResponse.json({ error: "Start 2FA setup first." }, { status: 400 });
  }
  if (!verifyTotpCode(row.totp_secret, code)) {
    return NextResponse.json({ error: "Invalid 6-digit code from authenticator app." }, { status: 400 });
  }

  const { plain, hashes } = generateRecoveryCodes();
  await query(
    `UPDATE users SET totp_enabled = TRUE, recovery_codes_json = $1::jsonb WHERE id = $2`,
    [JSON.stringify(hashes), sess.user.id]
  );

  await writeAuditLog(sess.user.id, "security.totp_enabled", "Enabled TOTP 2FA authenticator", req);
  return NextResponse.json(
    { ok: true, recoveryCodes: plain },
    { headers: { "Cache-Control": "no-store" } }
  );
}

// DELETE: Disable TOTP 2FA
export async function DELETE(req: Request) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await query(
    `UPDATE users SET totp_enabled = FALSE, totp_secret = NULL, recovery_codes_json = '[]'::jsonb WHERE id = $1`,
    [sess.user.id]
  );
  await writeAuditLog(sess.user.id, "security.totp_disabled", "Disabled TOTP 2FA", req);
  return NextResponse.json({ ok: true });
}
