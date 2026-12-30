import { NextResponse } from "next/server";
import { verifyAuthenticationResponse, type AuthenticationResponseJSON } from "@simplewebauthn/server";
import { buildSessionCookieHeader, getWebAuthnConfig, isRequestSecure } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    challengeId?: string;
    response?: AuthenticationResponseJSON;
  };
  if (!body.challengeId || !body.response) {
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
  await query("DELETE FROM webauthn_challenges WHERE id = $1", [body.challengeId]);

  const pkRes = await query<{
    id: string;
    user_id: string;
    credential_id: string;
    public_key: string;
    counter: string;
    username: string;
  }>(
    `SELECT p.id, p.user_id, p.credential_id, p.public_key, p.counter, u.username
     FROM passkeys p JOIN users u ON u.id = p.user_id
     WHERE p.credential_id = $1 LIMIT 1`,
    [body.response.id]
  );
  const pk = pkRes.rows[0];
  if (!pk) {
    return NextResponse.json({ error: "Passkey not recognized." }, { status: 401 });
  }

  const { rpID, origin } = getWebAuthnConfig(req);
  try {
    const verification = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: false,
      credential: {
        id: pk.credential_id,
        publicKey: new Uint8Array(Buffer.from(pk.public_key, "base64url")),
        counter: Number(pk.counter),
      },
    });

    if (!verification.verified) {
      return NextResponse.json({ error: "Passkey authentication failed." }, { status: 401 });
    }

    await query(
      "UPDATE passkeys SET counter = $1, last_used_at = NOW() WHERE id = $2",
      [verification.authenticationInfo.newCounter, pk.id]
    );

    return NextResponse.json(
      { ok: true, user: { id: pk.user_id, username: pk.username } },
      {
        status: 200,
        headers: {
          "Set-Cookie": buildSessionCookieHeader(pk.user_id, isRequestSecure(req)),
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Passkey login failed." },
      { status: 401 }
    );
  }
}
