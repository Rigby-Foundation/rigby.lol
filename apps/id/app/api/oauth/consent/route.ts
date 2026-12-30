import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession, writeAuditLog } from "@/lib/auth";
import { findOAuthClient, issueAuthorizationCode, parseScopes } from "@/lib/oidc";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const sess = await getSession(req);
  if (!sess) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    decision?: "allow" | "deny";
    client_id?: string;
    redirect_uri?: string;
    scope?: string;
    state?: string;
    nonce?: string;
    code_challenge?: string;
    code_challenge_method?: string;
  };

  const clientId = String(body.client_id || "").trim();
  const redirectUri = String(body.redirect_uri || "").trim();
  const client = await findOAuthClient(clientId);
  if (!client || !client.redirect_uris.includes(redirectUri)) {
    return NextResponse.json({ error: "Invalid client or redirect_uri" }, { status: 400 });
  }

  const redir = new URL(redirectUri);
  if (body.decision !== "allow") {
    redir.searchParams.set("error", "access_denied");
    redir.searchParams.set("error_description", "User denied authorization request");
    if (body.state) redir.searchParams.set("state", body.state);
    return NextResponse.json({ redirectUrl: redir.toString() });
  }

  const scopes = parseScopes(body.scope || "openid profile", client.allowed_scopes);
  await query(
    `INSERT INTO oauth_consents (user_id, client_id, scopes)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, client_id) DO UPDATE SET scopes = EXCLUDED.scopes, updated_at = NOW()`,
    [sess.user.id, client.client_id, scopes]
  );

  const code = await issueAuthorizationCode({
    clientId: client.client_id,
    userId: sess.user.id,
    redirectUri,
    scope: scopes.join(" "),
    nonce: body.nonce || null,
    codeChallenge: body.code_challenge || null,
    codeChallengeMethod: body.code_challenge_method || null,
  });

  await writeAuditLog(
    sess.user.id,
    "oauth.consent_granted",
    `Authorized ${client.name} (${scopes.join(", ")})`,
    req
  );

  redir.searchParams.set("code", code);
  if (body.state) redir.searchParams.set("state", body.state);
  return NextResponse.json({ redirectUrl: redir.toString() });
}
