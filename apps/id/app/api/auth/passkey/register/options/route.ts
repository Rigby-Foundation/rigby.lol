import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { generateRegistrationOptions } from "@simplewebauthn/server";
import { query } from "@/lib/db";
import { getSession, getWebAuthnConfig } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { rpID, rpName } = getWebAuthnConfig(req);
  const existing = await query<{ credential_id: string }>(
    `SELECT credential_id FROM passkeys WHERE user_id = $1`,
    [sess.user.id]
  );

  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: sess.user.username,
    userDisplayName: sess.user.display_name || sess.user.username,
    attestationType: "none",
    excludeCredentials: existing.rows.map((r) => ({ id: r.credential_id })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "preferred",
    },
  });

  const challengeId = crypto.randomUUID();
  await query(
    `INSERT INTO webauthn_challenges (id, user_id, challenge, kind, expires_at)
     VALUES ($1, $2, $3, 'register', NOW() + INTERVAL '5 minutes')`,
    [challengeId, sess.user.id, options.challenge]
  );

  return NextResponse.json({ challengeId, options }, { headers: { "Cache-Control": "no-store" } });
}
