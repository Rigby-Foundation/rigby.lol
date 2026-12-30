import { NextResponse } from "next/server";
import {
  clearCookieHeader,
  createAppSessionCookie,
  exchangeCodeForTokens,
  getRequestOrigin,
  getRigbyIdConfig,
  isRequestSecure,
  readOAuthStateCookie,
  verifyIdToken,
} from "@rigby/auth/oidc";
import { getSessionSecret } from "@/lib/config";

export const dynamic = "force-dynamic";

const STATE_COOKIE = "rigby_search_oidc_state";
const USER_COOKIE = "rigby_search_user";

export async function GET(req: Request) {
  const origin = getRequestOrigin(req);
  const secure = isRequestSecure(req);
  const url = new URL(req.url);
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const errParam = url.searchParams.get("error");

  if (errParam || !code || !state) {
    return NextResponse.redirect(`${origin}/`, {
      headers: { "Set-Cookie": clearCookieHeader(STATE_COOKIE, secure) },
    });
  }

  const saved = readOAuthStateCookie(req, STATE_COOKIE, getSessionSecret());
  if (!saved || saved.state !== state) {
    return NextResponse.redirect(`${origin}/`, {
      headers: { "Set-Cookie": clearCookieHeader(STATE_COOKIE, secure) },
    });
  }

  try {
    const { issuer, internalUrl } = getRigbyIdConfig();
    const clientId = process.env.RIGBY_ID_CLIENT_ID || "rigby-search";
    const clientSecret = process.env.RIGBY_ID_CLIENT_SECRET || undefined;
    const redirectUri = `${origin}/api/auth/rigby/callback`;

    const tokens = await exchangeCodeForTokens({
      internalUrl,
      clientId,
      clientSecret,
      code,
      redirectUri,
      codeVerifier: saved.codeVerifier,
    });

    const claims = await verifyIdToken({
      idToken: tokens.id_token,
      issuer,
      internalUrl,
      clientId,
      expectedNonce: saved.nonce,
    });

    const sessCookie = createAppSessionCookie(
      USER_COOKIE,
      {
        sub: claims.sub,
        username: claims.preferred_username,
        name: claims.name || claims.preferred_username,
        email: claims.email || null,
        role: claims.role || "user",
      },
      getSessionSecret(),
      secure
    );

    const returnTo =
      saved.returnTo && saved.returnTo.startsWith("/") && !saved.returnTo.startsWith("//")
        ? saved.returnTo
        : "/";

    const headers = new Headers();
    headers.set("Cache-Control", "no-store");
    headers.append("Set-Cookie", clearCookieHeader(STATE_COOKIE, secure));
    headers.append("Set-Cookie", sessCookie);
    return NextResponse.redirect(`${origin}${returnTo}`, { headers });
  } catch {
    return NextResponse.redirect(`${origin}/`, {
      headers: { "Set-Cookie": clearCookieHeader(STATE_COOKIE, secure) },
    });
  }
}
