import crypto from "node:crypto";
import { query } from "./db";
import { randomToken, sha256Hex, signRs256Jwt } from "./crypto";
import type { IdUser } from "./auth";

export const SUPPORTED_SCOPES = ["openid", "profile", "email"] as const;
export type SupportedScope = (typeof SUPPORTED_SCOPES)[number];

export interface OAuthClientRow {
  id: string;
  client_id: string;
  client_secret_hash: string | null;
  name: string;
  description: string;
  homepage_url: string;
  redirect_uris: string[];
  allowed_scopes: string[];
  is_public: boolean;
  is_first_party: boolean;
  owner_user_id: string | null;
  created_at: string;
}

export function parseScopes(raw: string | null, allowed: string[]): string[] {
  const requested = (raw || "openid profile")
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const unique: string[] = [];
  for (const s of requested) {
    if (allowed.includes(s) && !unique.includes(s)) unique.push(s);
  }
  if (!unique.includes("openid") && allowed.includes("openid")) {
    unique.unshift("openid");
  }
  return unique;
}

export async function getActiveSigningKey(): Promise<{
  kid: string;
  private_pem: string;
  public_jwk: Record<string, unknown>;
}> {
  const res = await query<{
    kid: string;
    private_pem: string;
    public_jwk: Record<string, unknown>;
  }>(`SELECT kid, private_pem, public_jwk FROM signing_keys WHERE active = TRUE ORDER BY created_at DESC LIMIT 1`);
  if (!res.rows[0]) throw new Error("No active signing key configured");
  return res.rows[0];
}

export async function getAllPublicJwks(): Promise<Record<string, unknown>[]> {
  const res = await query<{ public_jwk: Record<string, unknown> }>(
    `SELECT public_jwk FROM signing_keys ORDER BY created_at DESC LIMIT 5`
  );
  return res.rows.map((r) => r.public_jwk);
}

export async function findOAuthClient(clientId: string): Promise<OAuthClientRow | null> {
  const res = await query<OAuthClientRow>(
    `SELECT * FROM oauth_clients WHERE client_id = $1`,
    [clientId]
  );
  return res.rows[0] || null;
}

export async function issueAuthorizationCode(params: {
  clientId: string;
  userId: string;
  redirectUri: string;
  scope: string;
  nonce?: string | null;
  codeChallenge?: string | null;
  codeChallengeMethod?: string | null;
}): Promise<string> {
  const rawCode = `rgc_${randomToken(32)}`;
  const codeHash = sha256Hex(rawCode);
  const expiresAt = new Date(Date.now() + 5 * 60_000);

  await query(
    `INSERT INTO oauth_codes (
       code_hash, client_id, user_id, redirect_uri, scope, nonce,
       code_challenge, code_challenge_method, expires_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      codeHash,
      params.clientId,
      params.userId,
      params.redirectUri,
      params.scope,
      params.nonce || null,
      params.codeChallenge || null,
      params.codeChallengeMethod || null,
      expiresAt,
    ]
  );

  // Clean up expired codes opportunistically
  query(`DELETE FROM oauth_codes WHERE expires_at < NOW() - INTERVAL '1 hour'`).catch(() => {});
  return rawCode;
}

export function buildUserClaims(user: IdUser, scopes: string[]): Record<string, unknown> {
  const claims: Record<string, unknown> = {
    sub: user.id,
  };
  if (scopes.includes("profile")) {
    claims.preferred_username = user.username;
    claims.name = user.display_name || user.username;
    claims.role = user.role;
  }
  if (scopes.includes("email") && user.email) {
    claims.email = user.email;
    claims.email_verified = user.email_verified;
  }
  return claims;
}

export async function mintTokenSet(params: {
  issuer: string;
  clientId: string;
  user: IdUser;
  scope: string;
  nonce?: string | null;
  familyId?: string;
}): Promise<{
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  id_token: string;
  scope: string;
}> {
  const scopes = params.scope.split(/\s+/).filter(Boolean);
  const familyId = params.familyId || crypto.randomUUID();
  const nowSec = Math.floor(Date.now() / 1000);
  const accessTtlSec = 3600;
  const refreshTtlSec = 30 * 86400;

  const accessToken = `rga_${randomToken(32)}`;
  const refreshToken = `rgr_${randomToken(36)}`;

  await query(
    `INSERT INTO oauth_tokens (id, token_hash, kind, client_id, user_id, scope, family_id, expires_at)
     VALUES ($1, $2, 'access', $3, $4, $5, $6, $7),
            ($8, $9, 'refresh', $3, $4, $5, $6, $10)`,
    [
      crypto.randomUUID(),
      sha256Hex(accessToken),
      params.clientId,
      params.user.id,
      params.scope,
      familyId,
      new Date((nowSec + accessTtlSec) * 1000),
      crypto.randomUUID(),
      sha256Hex(refreshToken),
      new Date((nowSec + refreshTtlSec) * 1000),
    ]
  );

  const key = await getActiveSigningKey();
  const idClaims: Record<string, unknown> = {
    iss: params.issuer,
    aud: params.clientId,
    iat: nowSec,
    exp: nowSec + accessTtlSec,
    ...buildUserClaims(params.user, scopes),
  };
  if (params.nonce) idClaims.nonce = params.nonce;

  const idToken = signRs256Jwt(idClaims, key.private_pem, key.kid);

  return {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: accessTtlSec,
    refresh_token: refreshToken,
    id_token: idToken,
    scope: params.scope,
  };
}
