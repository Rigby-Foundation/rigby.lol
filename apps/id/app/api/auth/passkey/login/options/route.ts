import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { query } from "@/lib/db";
import { getWebAuthnConfig } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { rpID } = getWebAuthnConfig(req);
  const body = (await req.json().catch(() => ({}))) as { identifier?: string };
  const identifier = String(body.identifier || "").trim().toLowerCase();

  let allowCredentials: { id: string }[] | undefined;
  if (identifier) {
    const pkRes = await query<{ credential_id: string }>(
      `SELECT p.credential_id
       FROM passkeys p
       JOIN users u ON u.id = p.user_id
       WHERE u.username_lower = $1 OR u.email_lower = $1`,
      [identifier]
    );
    if (pkRes.rows.length > 0) {
      allowCredentials = pkRes.rows.map((r) => ({ id: r.credential_id }));
    }
  }

  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "preferred",
    allowCredentials,
  });

  const challengeId = crypto.randomUUID();
  await query(
    `INSERT INTO webauthn_challenges (id, user_id, challenge, kind, expires_at)
     VALUES ($1, NULL, $2, 'login', NOW() + INTERVAL '5 minutes')`,
    [challengeId, options.challenge]
  );

  return NextResponse.json({ challengeId, options }, { headers: { "Cache-Control": "no-store" } });
}
