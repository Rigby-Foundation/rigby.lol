import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { verifyRegistrationResponse, type RegistrationResponseJSON } from "@simplewebauthn/server";
import { getSessionUser, getWebAuthnConfig } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    challengeId?: string;
    response?: RegistrationResponseJSON;
    deviceName?: string;
  };
  if (!body.challengeId || !body.response) {
    return NextResponse.json({ error: "Missing passkey response." }, { status: 400 });
  }

  const chRes = await query<{ challenge: string }>(
    `SELECT challenge FROM webauthn_challenges
     WHERE id = $1 AND user_id = $2 AND kind = 'register' AND expires_at > NOW()`,
    [body.challengeId, user.id]
  );
  const expectedChallenge = chRes.rows[0]?.challenge;
  if (!expectedChallenge) {
    return NextResponse.json({ error: "Passkey challenge expired. Try again." }, { status: 400 });
  }

  await query("DELETE FROM webauthn_challenges WHERE id = $1", [body.challengeId]);

  const { rpID, origin } = getWebAuthnConfig(req);
  try {
    const verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: false,
    });

    if (!verification.verified || !verification.registrationInfo) {
      return NextResponse.json({ error: "Passkey verification failed." }, { status: 400 });
    }

    const { credential } = verification.registrationInfo;
    const pkId = `pk_${crypto.randomBytes(8).toString("base64url")}`;
    const publicKeyB64 = Buffer.from(credential.publicKey).toString("base64url");
    const transports = credential.transports || [];
    const deviceName = String(body.deviceName || "Passkey").trim().slice(0, 60) || "Passkey";

    await query(
      `INSERT INTO passkeys (id, user_id, credential_id, public_key, counter, transports, device_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [pkId, user.id, credential.id, publicKeyB64, credential.counter, transports, deviceName]
    );

    return NextResponse.json({ ok: true, id: pkId, deviceName }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Passkey registration failed." },
      { status: 400 }
    );
  }
}
