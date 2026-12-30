import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  buildAuthorizationUrl,
  createOAuthStateCookie,
  generatePkcePair,
  getRequestOrigin,
  getRigbyIdConfig,
  isRequestSecure,
} from "@rigby/auth/oidc";
import { getSessionSecret } from "@/lib/config";

export const dynamic = "force-dynamic";

const STATE_COOKIE = "rigby_search_oidc_state";

export async function GET(req: Request) {
  const { issuer } = getRigbyIdConfig();
  const origin = getRequestOrigin(req);
  const redirectUri = `${origin}/api/auth/rigby/callback`;
  const clientId = process.env.RIGBY_ID_CLIENT_ID || "rigby-search";
  const url = new URL(req.url);
  const returnTo = url.searchParams.get("next") || "/";

  const { codeVerifier, codeChallenge } = generatePkcePair();
  const state = crypto.randomBytes(16).toString("base64url");
  const nonce = crypto.randomBytes(16).toString("base64url");

  const authUrl = buildAuthorizationUrl({
    issuer,
    clientId,
    redirectUri,
    scope: "openid profile email",
    state,
    nonce,
    codeChallenge,
  });

  const cookie = createOAuthStateCookie(
    STATE_COOKIE,
    { state, nonce, codeVerifier, returnTo },
    getSessionSecret(),
    isRequestSecure(req)
  );

  return NextResponse.redirect(authUrl, {
    headers: { "Cache-Control": "no-store", "Set-Cookie": cookie },
  });
}
