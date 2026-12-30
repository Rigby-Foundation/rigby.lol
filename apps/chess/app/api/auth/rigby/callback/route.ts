import crypto from "node:crypto";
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
import { buildSessionCookieHeader, getSessionUser } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

const STATE_COOKIE = "rigby_chess_oidc_state";

function getStateSecret() {
  return process.env.SESSION_SECRET || "rigby-chess-dev-secret-change-in-prod";
}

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

  const saved = readOAuthStateCookie(req, STATE_COOKIE, getStateSecret());
  if (!saved || saved.state !== state) {
    return NextResponse.redirect(`${origin}/?rigby_err=invalid_state`, {
      headers: { "Set-Cookie": clearCookieHeader(STATE_COOKIE, secure) },
    });
  }

  try {
    const { issuer, internalUrl } = getRigbyIdConfig();
    const clientId = process.env.RIGBY_ID_CLIENT_ID || "rigby-chess";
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

    let userId: string | null = null;

    // 1. Existing chess user already linked to this RigbyID
    const bySub = await query<{ id: string }>(
      `SELECT id FROM users WHERE rigby_id_sub = $1`,
      [claims.sub]
    );
    if (bySub.rows[0]) {
      userId = bySub.rows[0].id;
    } else {
      // 2. If user is already signed in to Chess, link RigbyID to current account
      const current = await getSessionUser(req);
      if (current) {
        await query(`UPDATE users SET rigby_id_sub = $1 WHERE id = $2`, [claims.sub, current.id]);
        userId = current.id;
      } else {
        // 3. Create new chess user (or adopt matching unlinked username)
        const baseName = (claims.preferred_username || "player")
          .replace(/[^a-zA-Z0-9_-]/g, "")
          .slice(0, 20) || "player";

        let candidate = baseName;
        const clash = await query<{ id: string; rigby_id_sub: string | null }>(
          `SELECT id, rigby_id_sub FROM users WHERE username_lower = $1`,
          [candidate.toLowerCase()]
        );
        if (clash.rows[0]) {
          candidate = `${baseName.slice(0, 15)}_${crypto.randomBytes(2).toString("hex")}`;
        }

        const countRes = await query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM users`);
        const isFirst = Number(countRes.rows[0]?.cnt || 0) === 0;
        const role = isFirst || claims.role === "admin" ? "admin" : "user";

        userId = crypto.randomUUID();
        await query(
          `INSERT INTO users (id, username, username_lower, email, password_hash, role, rigby_id_sub)
           VALUES ($1, $2, $3, $4, NULL, $5, $6)`,
          [userId, candidate, candidate.toLowerCase(), claims.email || null, role, claims.sub]
        );
      }
    }

    const returnTo =
      saved.returnTo && saved.returnTo.startsWith("/") && !saved.returnTo.startsWith("//")
        ? saved.returnTo
        : "/";

    const headers = new Headers();
    headers.set("Cache-Control", "no-store");
    headers.append("Set-Cookie", clearCookieHeader(STATE_COOKIE, secure));
    headers.append("Set-Cookie", buildSessionCookieHeader(userId, secure));

    return NextResponse.redirect(`${origin}${returnTo}`, { headers });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "oidc_error";
    return NextResponse.redirect(`${origin}/?rigby_err=${encodeURIComponent(msg)}`, {
      headers: { "Set-Cookie": clearCookieHeader(STATE_COOKIE, secure) },
    });
  }
}
