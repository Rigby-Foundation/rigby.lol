import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { generateRegistrationOptions } from "@simplewebauthn/server";
import { getSessionUser, getWebAuthnConfig } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  if (!user) {
    return NextResponse.json({ error: "Sign in first to register a passkey." }, { status: 401 });
  }

  const { rpID, rpName } = getWebAuthnConfig(req);
  const existing = await query<{ credential_id: string }>(
    "SELECT credential_id FROM passkeys WHERE user_id = $1",
    [user.id]
  );

  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: user.username,
    userDisplayName: user.username,
    attestationType: "none",
    excludeCredentials: existing.rows.map((r) => ({ id: r.credential_id })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "preferred",
    },
  });

  const challengeId = crypto.randomBytes(12).toString("base64url");
  await query("DELETE FROM webauthn_challenges WHERE expires_at < NOW()");
  await query(
    `INSERT INTO webauthn_challenges (id, user_id, challenge, kind, expires_at)
     VALUES ($1, $2, $3, 'register', NOW() + INTERVAL '5 minutes')`,
    [challengeId, user.id, options.challenge]
  );

  return NextResponse.json({ challengeId, options }, { headers: { "Cache-Control": "no-store" } });
}
