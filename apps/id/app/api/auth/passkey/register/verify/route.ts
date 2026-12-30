import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { verifyRegistrationResponse } from "@simplewebauthn/server";
import { query } from "@/lib/db";
import { getSession, getWebAuthnConfig, writeAuditLog } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    challengeId?: string;
    response?: unknown;
    deviceName?: string;
  };
  if (!body.challengeId || !body.response) {
    return NextResponse.json({ error: "Missing passkey response." }, { status: 400 });
  }

  const chRes = await query<{ challenge: string }>(
    `SELECT challenge FROM webauthn_challenges
     WHERE id = $1 AND user_id = $2 AND kind = 'register' AND expires_at > NOW()`,
    [body.challengeId, sess.user.id]
  );
  const expectedChallenge = chRes.rows[0]?.challenge;
  if (!expectedChallenge) {
    return NextResponse.json({ error: "Passkey challenge expired." }, { status: 400 });
  }

  const { rpID, origin } = getWebAuthnConfig(req);
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: body.response as Parameters<typeof verifyRegistrationResponse>[0]["response"],
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: false,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Passkey verification failed." },
      { status: 400 }
    );
  }

  if (!verification.verified || !verification.registrationInfo) {
    return NextResponse.json({ error: "Passkey not verified." }, { status: 400 });
  }

  const { credential } = verification.registrationInfo;
  const deviceName = String(body.deviceName || "Passkey").trim().slice(0, 60) || "Passkey";

  await query(
    `INSERT INTO passkeys (id, user_id, credential_id, public_key, counter, transports, device_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (credential_id) DO NOTHING`,
    [
      crypto.randomUUID(),
      sess.user.id,
      credential.id,
      Buffer.from(credential.publicKey).toString("base64url"),
      credential.counter,
      credential.transports || [],
      deviceName,
    ]
  );

  await query(`DELETE FROM webauthn_challenges WHERE id = $1`, [body.challengeId]);
  await writeAuditLog(sess.user.id, "passkey.added", `Registered passkey "${deviceName}"`, req);

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
