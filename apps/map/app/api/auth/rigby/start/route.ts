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

export const dynamic = "force-dynamic";

const STATE_COOKIE = "rigby_maps_oidc_state";

function getSecret() {
  return process.env.SESSION_SECRET || "rigby-maps-session-secret";
}

export async function GET(req: Request) {
  const { issuer } = getRigbyIdConfig();
  const origin = getRequestOrigin(req);
  const redirectUri = `${origin}/api/auth/rigby/callback`;
  const clientId = process.env.RIGBY_ID_CLIENT_ID || "rigby-maps";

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
    { state, nonce, codeVerifier, returnTo: "/" },
    getSecret(),
    isRequestSecure(req)
  );

  return NextResponse.redirect(authUrl, {
    headers: { "Cache-Control": "no-store", "Set-Cookie": cookie },
  });
}
