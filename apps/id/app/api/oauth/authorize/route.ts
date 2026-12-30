import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { findOAuthClient, issueAuthorizationCode, parseScopes } from "@/lib/oidc";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const clientId = (url.searchParams.get("client_id") || "").trim();
  const redirectUri = (url.searchParams.get("redirect_uri") || "").trim();
  const responseType = (url.searchParams.get("response_type") || "").trim();
  const state = url.searchParams.get("state") || "";
  const nonce = url.searchParams.get("nonce") || "";
  const scopeRaw = url.searchParams.get("scope") || "openid profile";
  const codeChallenge = url.searchParams.get("code_challenge") || "";
  const codeChallengeMethod = url.searchParams.get("code_challenge_method") || "";

  if (!clientId || !redirectUri) {
    return NextResponse.json({ error: "Missing client_id or redirect_uri." }, { status: 400 });
  }
  if (responseType !== "code") {
    return NextResponse.json({ error: "Only response_type=code is supported." }, { status: 400 });
  }

  const client = await findOAuthClient(clientId);
  if (!client) {
    return NextResponse.json({ error: "Unknown OAuth client_id." }, { status: 400 });
  }
  if (!client.redirect_uris.includes(redirectUri)) {
    return NextResponse.json({ error: "redirect_uri is not registered for this application." }, { status: 400 });
  }
  if (client.is_public && (!codeChallenge || codeChallengeMethod !== "S256")) {
    return NextResponse.json(
      { error: "Public OAuth clients must provide PKCE (code_challenge_method=S256)." },
      { status: 400 }
    );
  }
  if (codeChallenge && codeChallengeMethod !== "S256") {
    return NextResponse.json({ error: "Only code_challenge_method=S256 is supported." }, { status: 400 });
  }

  const scopes = parseScopes(scopeRaw, client.allowed_scopes);
  const sess = await getSession(req);

  if (!sess) {
    return NextResponse.json(
      {
        authenticated: false,
        client: {
          client_id: client.client_id,
          name: client.name,
          description: client.description,
          homepage_url: client.homepage_url,
          is_first_party: client.is_first_party,
        },
        scopes,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  // Check if user already consented to all requested scopes (or client is trusted first-party)
  let autoApprove = client.is_first_party;
  if (!autoApprove) {
    const cRes = await query<{ scopes: string[] }>(
      `SELECT scopes FROM oauth_consents WHERE user_id = $1 AND client_id = $2`,
      [sess.user.id, client.client_id]
    );
    if (cRes.rows[0]) {
      const granted = new Set(cRes.rows[0].scopes);
      if (scopes.every((s) => granted.has(s))) autoApprove = true;
    }
  }

  if (autoApprove) {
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
      nonce: nonce || null,
      codeChallenge: codeChallenge || null,
      codeChallengeMethod: codeChallengeMethod || null,
    });
    const redir = new URL(redirectUri);
    redir.searchParams.set("code", code);
    if (state) redir.searchParams.set("state", state);
    return NextResponse.json(
      { authenticated: true, autoApproved: true, redirectUrl: redir.toString() },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    {
      authenticated: true,
      autoApproved: false,
      user: {
        username: sess.user.username,
        display_name: sess.user.display_name,
        email: sess.user.email,
      },
      client: {
        client_id: client.client_id,
        name: client.name,
        description: client.description,
        homepage_url: client.homepage_url,
        is_first_party: client.is_first_party,
      },
      scopes,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
