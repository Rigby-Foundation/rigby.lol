import crypto from "node:crypto";
import { query } from "./db";

export const SESSION_COOKIE = "rigby_chess_sess";

function getSessionSecret(): string {
  return process.env.SESSION_SECRET || "rigby-chess-dev-secret-change-in-prod";
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function signSessionToken(userId: string): string {
  const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp })).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8"));
    if (!parsed.uid || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return String(parsed.uid);
  } catch {
    return null;
  }
}

export function getCookieFromRequest(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie") || "";
  const match = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function buildSessionCookieHeader(userId: string, secure = true): string {
  const token = signSessionToken(userId);
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; ${
    secure ? "Secure; " : ""
  }Max-Age=${30 * 86400}`;
}

export function buildClearSessionCookieHeader(secure = true): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; ${secure ? "Secure; " : ""}Max-Age=0`;
}

export interface SessionUser {
  id: string;
  username: string;
  email: string | null;
  role: string;
  fairplay_status: string;
  fairplay_score: number;
  bullet_rating: number;
  blitz_rating: number;
  rapid_rating: number;
  classical_rating: number;
  puzzle_rating: number;
  puzzle_rush_best: number;
}

export async function getSessionUser(req: Request): Promise<SessionUser | null> {
  const token = getCookieFromRequest(req, SESSION_COOKIE);
  if (!token) return null;
  const uid = verifySessionToken(token);
  if (!uid) return null;
  const res = await query<SessionUser>(
    `SELECT id, username, email, role, fairplay_status, fairplay_score,
            bullet_rating, blitz_rating, rapid_rating, classical_rating,
            puzzle_rating, puzzle_rush_best
     FROM users WHERE id = $1`,
    [uid]
  );
  return res.rows[0] || null;
}

export function getWebAuthnConfig(req: Request): { rpID: string; origin: string; rpName: string } {
  const hostHeader = req.headers.get("x-forwarded-host") || req.headers.get("host") || "chess.rigby.lol";
  const proto = req.headers.get("x-forwarded-proto") || (hostHeader.startsWith("localhost") ? "http" : "https");
  const hostname = hostHeader.split(":")[0];
  const rpID = process.env.WEBAUTHN_RP_ID || hostname;
  const origin = process.env.WEBAUTHN_ORIGIN || `${proto}://${hostHeader}`;
  return { rpID, origin, rpName: "Rigby Chess" };
}

export function isRequestSecure(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto === "https";
  return req.url.startsWith("https://");
}
