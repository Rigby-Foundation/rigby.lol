import crypto from "node:crypto";
import { query } from "./db";
import { randomToken, sha256Hex } from "./crypto";

export const SESSION_COOKIE = "rigby_id_sess";

export interface IdUser {
  id: string;
  username: string;
  display_name: string;
  email: string | null;
  email_verified: boolean;
  role: string;
  bio: string;
  totp_enabled: boolean;
  created_at: string;
}

export interface SessionInfo {
  sessionId: string;
  user: IdUser;
}

export function getClientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim().slice(0, 64);
  return (req.headers.get("x-real-ip") || "").slice(0, 64);
}

export function isRequestSecure(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return req.url.startsWith("https://");
}

export function getIssuer(req?: Request): string {
  if (process.env.RIGBY_ID_ISSUER) {
    return process.env.RIGBY_ID_ISSUER.replace(/\/+$/, "");
  }
  if (req) {
    const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "id.rigby.lol";
    const proto = isRequestSecure(req) ? "https" : "http";
    return `${proto}://${host}`;
  }
  return "https://id.rigby.lol";
}

export function getWebAuthnConfig(req: Request): { rpID: string; origin: string; rpName: string } {
  const hostHeader = req.headers.get("x-forwarded-host") || req.headers.get("host") || "id.rigby.lol";
  const proto = isRequestSecure(req) ? "https" : "http";
  const hostname = hostHeader.split(":")[0];
  const rpID = process.env.WEBAUTHN_RP_ID || hostname;
  const origin = process.env.WEBAUTHN_ORIGIN || `${proto}://${hostHeader}`;
  return { rpID, origin, rpName: "RigbyID" };
}

export function getCookieFromRequest(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie") || "";
  const match = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export async function createSession(
  userId: string,
  req: Request
): Promise<{ cookieHeader: string; sessionId: string }> {
  const rawToken = randomToken(32);
  const tokenHash = sha256Hex(rawToken);
  const sessionId = crypto.randomUUID();
  const ua = (req.headers.get("user-agent") || "Unknown device").slice(0, 240);
  const ip = getClientIp(req);
  const expiresAt = new Date(Date.now() + 30 * 86400 * 1000);

  await query(
    `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [sessionId, userId, tokenHash, ua, ip, expiresAt]
  );

  const secure = isRequestSecure(req);
  const cookieHeader = `${SESSION_COOKIE}=${rawToken}; Path=/; HttpOnly; SameSite=Lax; ${
    secure ? "Secure; " : ""
  }Max-Age=${30 * 86400}`;
  return { cookieHeader, sessionId };
}

export function buildClearSessionCookie(req: Request): string {
  const secure = isRequestSecure(req);
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; ${secure ? "Secure; " : ""}Max-Age=0`;
}

export async function getSession(req: Request): Promise<SessionInfo | null> {
  const rawToken = getCookieFromRequest(req, SESSION_COOKIE);
  if (!rawToken) return null;
  const tokenHash = sha256Hex(rawToken);

  const res = await query<IdUser & { session_id: string }>(
    `SELECT s.id AS session_id, u.id, u.username, u.display_name, u.email,
            u.email_verified, u.role, u.bio, u.totp_enabled, u.created_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > NOW()`,
    [tokenHash]
  );
  const row = res.rows[0];
  if (!row) return null;

  // Touch last_seen_at asynchronously
  query(`UPDATE sessions SET last_seen_at = NOW() WHERE id = $1`, [row.session_id]).catch(() => {});

  return {
    sessionId: row.session_id,
    user: {
      id: row.id,
      username: row.username,
      display_name: row.display_name,
      email: row.email,
      email_verified: row.email_verified,
      role: row.role,
      bio: row.bio,
      totp_enabled: row.totp_enabled,
      created_at: row.created_at,
    },
  };
}

export async function revokeCurrentSession(req: Request): Promise<void> {
  const rawToken = getCookieFromRequest(req, SESSION_COOKIE);
  if (!rawToken) return;
  await query(`UPDATE sessions SET revoked_at = NOW() WHERE token_hash = $1`, [sha256Hex(rawToken)]);
}

export async function writeAuditLog(
  userId: string,
  event: string,
  detail: string,
  req?: Request
): Promise<void> {
  const ip = req ? getClientIp(req) : "";
  await query(
    `INSERT INTO audit_logs (id, user_id, event, detail, ip_address) VALUES ($1, $2, $3, $4, $5)`,
    [crypto.randomUUID(), userId, event, detail.slice(0, 300), ip]
  ).catch(() => {});
}

// Short-lived signed pending-2FA token (valid 5 min) so password login -> TOTP verification is stateless
function getPendingSecret(): string {
  return process.env.SESSION_SECRET || "rigby-id-dev-secret-change-in-prod";
}

export function signPending2faToken(userId: string): string {
  const exp = Math.floor(Date.now() / 1000) + 300;
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp, kind: "2fa" })).toString("base64url");
  const sig = crypto.createHmac("sha256", getPendingSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyPending2faToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getPendingSecret())
    .update(payload)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8"));
    if (parsed.kind !== "2fa" || !parsed.uid || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return String(parsed.uid);
  } catch {
    return null;
  }
}
