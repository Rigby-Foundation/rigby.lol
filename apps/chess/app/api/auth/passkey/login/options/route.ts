import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { getWebAuthnConfig } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { username?: string };
  const username = String(body.username || "").trim().toLowerCase();
  const { rpID } = getWebAuthnConfig(req);

  let allowCredentials: { id: string }[] | undefined;
  let userId: string | null = null;

  if (username) {
    const uRes = await query<{ id: string }>(
      "SELECT id FROM users WHERE username_lower = $1 LIMIT 1",
      [username]
    );
    if (uRes.rows[0]) {
      userId = uRes.rows[0].id;
      const pkRes = await query<{ credential_id: string }>(
        "SELECT credential_id FROM passkeys WHERE user_id = $1",
        [userId]
      );
      if (pkRes.rows.length > 0) {
        allowCredentials = pkRes.rows.map((r) => ({ id: r.credential_id }));
      }
    }
  }

  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "preferred",
    allowCredentials,
  });

  const challengeId = crypto.randomBytes(12).toString("base64url");
  await query("DELETE FROM webauthn_challenges WHERE expires_at < NOW()");
  await query(
    `INSERT INTO webauthn_challenges (id, user_id, challenge, kind, expires_at)
     VALUES ($1, $2, $3, 'login', NOW() + INTERVAL '5 minutes')`,
    [challengeId, userId, options.challenge]
  );

  return NextResponse.json({ challengeId, options }, { headers: { "Cache-Control": "no-store" } });
}
