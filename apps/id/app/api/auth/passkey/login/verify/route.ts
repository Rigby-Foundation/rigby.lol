import { NextResponse } from "next/server";
import { verifyAuthenticationResponse } from "@simplewebauthn/server";
import { query } from "@/lib/db";
import { createSession, getWebAuthnConfig, writeAuditLog } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    challengeId?: string;
    response?: { id?: string };
  };
  if (!body.challengeId || !body.response?.id) {
    return NextResponse.json({ error: "Missing passkey assertion." }, { status: 400 });
  }

  const chRes = await query<{ challenge: string }>(
    `SELECT challenge FROM webauthn_challenges
     WHERE id = $1 AND kind = 'login' AND expires_at > NOW()`,
    [body.challengeId]
  );
  const expectedChallenge = chRes.rows[0]?.challenge;
  if (!expectedChallenge) {
    return NextResponse.json({ error: "Passkey challenge expired." }, { status: 400 });
  }

  const pkRes = await query<{
    id: string;
    user_id: string;
    credential_id: string;
    public_key: string;
    counter: string;
    transports: string[];
    device_name: string;
  }>(`SELECT * FROM passkeys WHERE credential_id = $1`, [body.response.id]);
  const pk = pkRes.rows[0];
  if (!pk) {
    return NextResponse.json({ error: "Passkey not recognized." }, { status: 404 });
  }

  const { rpID, origin } = getWebAuthnConfig(req);
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: body.response as Parameters<typeof verifyAuthenticationResponse>[0]["response"],
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: false,
      credential: {
        id: pk.credential_id,
        publicKey: new Uint8Array(Buffer.from(pk.public_key, "base64url")),
        counter: Number(pk.counter || 0),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Passkey login failed." },
      { status: 400 }
    );
  }

  if (!verification.verified) {
    return NextResponse.json({ error: "Passkey authentication failed." }, { status: 401 });
  }

  await query(
    `UPDATE passkeys SET counter = $1, last_used_at = NOW() WHERE id = $2`,
    [verification.authenticationInfo.newCounter, pk.id]
  );
  await query(`DELETE FROM webauthn_challenges WHERE id = $1`, [body.challengeId]);

  const { cookieHeader } = await createSession(pk.user_id, req);
  await writeAuditLog(pk.user_id, "auth.login_passkey", `Signed in with passkey "${pk.device_name}"`, req);

  return NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store", "Set-Cookie": cookieHeader } }
  );
}
