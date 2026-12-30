import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import {
  createSession,
  signPending2faToken,
  verifyPending2faToken,
  writeAuditLog,
} from "@/lib/auth";
import { sha256Hex, verifyPassword, verifyTotpCode } from "@/lib/crypto";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    identifier?: string;
    password?: string;
    pendingToken?: string;
    totpCode?: string;
  };

  // Step 2: Verify TOTP 2FA or recovery code
  if (body.pendingToken) {
    const uid = verifyPending2faToken(String(body.pendingToken));
    if (!uid) {
      return NextResponse.json(
        { error: "2FA session expired. Please sign in again." },
        { status: 401 }
      );
    }
    const code = String(body.totpCode || "").trim();
    const res = await query<{
      id: string;
      username: string;
      totp_secret: string | null;
      totp_enabled: boolean;
      recovery_codes_json: string[];
    }>(
      `SELECT id, username, totp_secret, totp_enabled, recovery_codes_json FROM users WHERE id = $1`,
      [uid]
    );
    const user = res.rows[0];
    if (!user || !user.totp_enabled || !user.totp_secret) {
      return NextResponse.json({ error: "Invalid 2FA state." }, { status: 400 });
    }

    let valid = verifyTotpCode(user.totp_secret, code);
    let usedRecovery = false;
    if (!valid && code.length >= 6) {
      const normalized = code.toUpperCase();
      const hashed = sha256Hex(normalized);
      const codes = Array.isArray(user.recovery_codes_json) ? user.recovery_codes_json : [];
      const idx = codes.indexOf(hashed);
      if (idx !== -1) {
        valid = true;
        usedRecovery = true;
        const nextCodes = codes.filter((_, i) => i !== idx);
        await query(`UPDATE users SET recovery_codes_json = $1::jsonb WHERE id = $2`, [
          JSON.stringify(nextCodes),
          user.id,
        ]);
      }
    }

    if (!valid) {
      return NextResponse.json({ error: "Invalid 2FA or recovery code." }, { status: 401 });
    }

    const { cookieHeader } = await createSession(user.id, req);
    await writeAuditLog(
      user.id,
      "auth.login_2fa",
      usedRecovery ? "Signed in with 2FA recovery code" : "Signed in with password + TOTP 2FA",
      req
    );
    return NextResponse.json(
      { ok: true },
      { status: 200, headers: { "Cache-Control": "no-store", "Set-Cookie": cookieHeader } }
    );
  }

  // Step 1: Verify username/email + password
  const identifier = String(body.identifier || "").trim().toLowerCase();
  const password = String(body.password || "");
  if (!identifier || !password) {
    return NextResponse.json({ error: "Username/email and password required." }, { status: 400 });
  }

  const res = await query<{
    id: string;
    username: string;
    password_hash: string | null;
    totp_enabled: boolean;
  }>(
    `SELECT id, username, password_hash, totp_enabled
     FROM users
     WHERE username_lower = $1 OR email_lower = $1
     LIMIT 1`,
    [identifier]
  );
  const user = res.rows[0];
  if (!user || !user.password_hash || !verifyPassword(password, user.password_hash)) {
    return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
  }

  if (user.totp_enabled) {
    return NextResponse.json(
      { requiresTotp: true, pendingToken: signPending2faToken(user.id) },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { cookieHeader } = await createSession(user.id, req);
  await writeAuditLog(user.id, "auth.login", "Signed in with password", req);

  return NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store", "Set-Cookie": cookieHeader } }
  );
}
