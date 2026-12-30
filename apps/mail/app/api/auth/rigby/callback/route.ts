import { NextResponse } from "next/server";
import {
  clearCookieHeader,
  exchangeCodeForTokens,
  getRequestOrigin,
  getRigbyIdConfig,
  isRequestSecure,
  readOAuthStateCookie,
  verifyIdToken,
} from "@rigby/auth/oidc";
import { getSessionSecret, isValidEmail, signSession } from "@/lib/mail-store";

export const dynamic = "force-dynamic";

const STATE_COOKIE = "rigby_mail_oidc_state";

export async function GET(req: Request) {
  const origin = getRequestOrigin(req);
  const secure = isRequestSecure(req);
  const url = new URL(req.url);
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const errParam = url.searchParams.get("error");

  if (errParam || !code || !state) {
    return NextResponse.redirect(`${origin}/?rigby_err=${encodeURIComponent(errParam || "canceled")}`, {
      headers: { "Set-Cookie": clearCookieHeader(STATE_COOKIE, secure) },
    });
  }

  const saved = readOAuthStateCookie(req, STATE_COOKIE, getSessionSecret());
  if (!saved || saved.state !== state) {
    return NextResponse.redirect(`${origin}/?rigby_err=invalid_state`, {
      headers: { "Set-Cookie": clearCookieHeader(STATE_COOKIE, secure) },
    });
  }

  try {
    const { issuer, internalUrl } = getRigbyIdConfig();
    const clientId = process.env.RIGBY_ID_CLIENT_ID || "rigby-mail";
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

    const email = (claims.email || "").trim().toLowerCase();
    if (!email || !isValidEmail(email)) {
      return NextResponse.redirect(`${origin}/?rigby_err=no_email`, {
        headers: { "Set-Cookie": clearCookieHeader(STATE_COOKIE, secure) },
      });
    }

    const cookieVal = signSession(email);
    const headers = new Headers();
    headers.set("Cache-Control", "no-store");
    headers.append("Set-Cookie", clearCookieHeader(STATE_COOKIE, secure));
    headers.append(
      "Set-Cookie",
      `rigby_mail_sess=${cookieVal}; Path=/; HttpOnly; SameSite=Lax; ${
        secure ? "Secure; " : ""
      }Max-Age=${30 * 86400}`
    );

    return NextResponse.redirect(`${origin}/`, { headers });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "oidc_error";
    return NextResponse.redirect(`${origin}/?rigby_err=${encodeURIComponent(msg)}`, {
      headers: { "Set-Cookie": clearCookieHeader(STATE_COOKIE, secure) },
    });
  }
}
