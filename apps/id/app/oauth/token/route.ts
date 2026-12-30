import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getIssuer, type IdUser, writeAuditLog } from "@/lib/auth";
import { sha256Hex, verifyPassword, verifyPkceS256 } from "@/lib/crypto";
import { findOAuthClient, mintTokenSet } from "@/lib/oidc";

export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
};

function oauthError(error: string, description: string, status = 400) {
  return NextResponse.json(
    { error, error_description: description },
    { status, headers: CORS_HEADERS }
  );
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

async function parseTokenBody(req: Request): Promise<Record<string, string>> {
  const ct = (req.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("application/json")) {
    const obj = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined && v !== null) out[k] = String(v);
    }
    return out;
  }
  const text = await req.text();
  const params = new URLSearchParams(text);
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) out[k] = v;
  return out;
}

function extractClientCredentials(req: Request, body: Record<string, string>) {
  let clientId = body.client_id || "";
  let clientSecret = body.client_secret || "";
  const auth = req.headers.get("authorization") || "";
  if (auth.startsWith("Basic ")) {
    try {
      const decoded = Buffer.from(auth.slice(6).trim(), "base64").toString("utf-8");
      const colonIdx = decoded.indexOf(":");
      if (colonIdx !== -1) {
        clientId = decodeURIComponent(decoded.slice(0, colonIdx));
        clientSecret = decodeURIComponent(decoded.slice(colonIdx + 1));
      }
    } catch {
      // ignore invalid basic header
    }
  }
  return { clientId: clientId.trim(), clientSecret };
}

export async function POST(req: Request) {
  const body = await parseTokenBody(req);
  const grantType = body.grant_type || "";
  const { clientId, clientSecret } = extractClientCredentials(req, body);

  if (!clientId) {
    return oauthError("invalid_client", "Missing client_id", 401);
  }

  const client = await findOAuthClient(clientId);
  if (!client) {
    return oauthError("invalid_client", "Unknown client_id", 401);
  }

  // Confidential clients must authenticate with client_secret
  if (!client.is_public) {
    if (!clientSecret || !client.client_secret_hash || !verifyPassword(clientSecret, client.client_secret_hash)) {
      return oauthError("invalid_client", "Invalid client credentials", 401);
    }
  }

  const issuer = getIssuer(req);

  if (grantType === "authorization_code") {
    const code = body.code || "";
    const redirectUri = body.redirect_uri || "";
    const codeVerifier = body.code_verifier || "";

    if (!code || !redirectUri) {
      return oauthError("invalid_request", "Missing code or redirect_uri");
    }

    const codeHash = sha256Hex(code);
    const codeRes = await query<{
      code_hash: string;
      client_id: string;
      user_id: string;
      redirect_uri: string;
      scope: string;
      nonce: string | null;
      code_challenge: string | null;
      code_challenge_method: string | null;
      used: boolean;
      expires_at: string;
    }>(`SELECT * FROM oauth_codes WHERE code_hash = $1`, [codeHash]);

    const row = codeRes.rows[0];
    if (!row || row.client_id !== client.client_id || row.redirect_uri !== redirectUri) {
      return oauthError("invalid_grant", "Invalid authorization code or redirect_uri");
    }
    if (row.used || new Date(row.expires_at).getTime() < Date.now()) {
      return oauthError("invalid_grant", "Authorization code expired or already used");
    }

    if (row.code_challenge) {
      if (row.code_challenge_method !== "S256" || !verifyPkceS256(codeVerifier, row.code_challenge)) {
        return oauthError("invalid_grant", "Invalid PKCE code_verifier");
      }
    } else if (client.is_public) {
      return oauthError("invalid_grant", "PKCE is required for public clients");
    }

    // Mark code as single-use atomically
    const upd = await query(
      `UPDATE oauth_codes SET used = TRUE WHERE code_hash = $1 AND used = FALSE`,
      [codeHash]
    );
    if (!upd.rowCount) {
      return oauthError("invalid_grant", "Authorization code already used");
    }

    const userRes = await query<IdUser>(
      `SELECT id, username, display_name, email, email_verified, role, bio, totp_enabled, created_at
       FROM users WHERE id = $1`,
      [row.user_id]
    );
    const user = userRes.rows[0];
    if (!user) return oauthError("invalid_grant", "User not found");

    const tokens = await mintTokenSet({
      issuer,
      clientId: client.client_id,
      user,
      scope: row.scope,
      nonce: row.nonce,
    });

    await writeAuditLog(user.id, "oauth.token_issued", `Issued tokens for ${client.name} (${client.client_id})`, req);
    return NextResponse.json(tokens, { status: 200, headers: CORS_HEADERS });
  }

  if (grantType === "refresh_token") {
    const refreshToken = body.refresh_token || "";
    if (!refreshToken) {
      return oauthError("invalid_request", "Missing refresh_token");
    }
    const tokenHash = sha256Hex(refreshToken);
    const tokRes = await query<{
      id: string;
      client_id: string;
      user_id: string;
      scope: string;
      family_id: string;
      revoked_at: string | null;
      expires_at: string;
    }>(
      `SELECT id, client_id, user_id, scope, family_id, revoked_at, expires_at
       FROM oauth_tokens WHERE token_hash = $1 AND kind = 'refresh'`,
      [tokenHash]
    );
    const row = tokRes.rows[0];
    if (!row || row.client_id !== client.client_id) {
      return oauthError("invalid_grant", "Invalid refresh_token");
    }
    if (row.revoked_at) {
      // Reuse detection: revoke entire token family!
      await query(
        `UPDATE oauth_tokens SET revoked_at = NOW() WHERE family_id = $1 AND revoked_at IS NULL`,
        [row.family_id]
      );
      return oauthError("invalid_grant", "Refresh token reuse detected; session revoked");
    }
    if (new Date(row.expires_at).getTime() < Date.now()) {
      return oauthError("invalid_grant", "Refresh token expired");
    }

    // Rotate refresh token
    await query(`UPDATE oauth_tokens SET revoked_at = NOW() WHERE id = $1`, [row.id]);

    const userRes = await query<IdUser>(
      `SELECT id, username, display_name, email, email_verified, role, bio, totp_enabled, created_at
       FROM users WHERE id = $1`,
      [row.user_id]
    );
    const user = userRes.rows[0];
    if (!user) return oauthError("invalid_grant", "User not found");

    const tokens = await mintTokenSet({
      issuer,
      clientId: client.client_id,
      user,
      scope: row.scope,
      familyId: row.family_id,
    });
    return NextResponse.json(tokens, { status: 200, headers: CORS_HEADERS });
  }

  return oauthError("unsupported_grant_type", "Supported grant types: authorization_code, refresh_token");
}
