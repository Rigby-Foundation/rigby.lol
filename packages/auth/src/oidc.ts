import crypto from "node:crypto";

export interface RigbyIdClaims {
  sub: string;
  preferred_username: string;
  name?: string;
  email?: string;
  email_verified?: boolean;
  role?: string;
  iss: string;
  aud: string | string[];
  exp: number;
  iat: number;
  nonce?: string;
}

export interface RigbyAppUser {
  sub: string;
  username: string;
  name: string;
  email: string | null;
  role: string;
}

export interface OAuthStatePayload {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
  exp: number;
}

export function getRigbyIdConfig() {
  const issuer = (process.env.RIGBY_ID_ISSUER || "https://id.rigby.lol").replace(/\/+$/, "");
  const internalUrl = (process.env.RIGBY_ID_INTERNAL_URL || issuer).replace(/\/+$/, "");
  return { issuer, internalUrl };
}

export function isRequestSecure(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return req.url.startsWith("https://");
}

export function getRequestOrigin(req: Request): string {
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "localhost:3000";
  const proto = isRequestSecure(req) ? "https" : "http";
  return `${proto}://${host}`;
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function getCookie(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie") || "";
  const match = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function signPayload(payloadObj: unknown, secret: string): string {
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyPayload<T>(token: string, secret: string): T | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf-8")) as T;
  } catch {
    return null;
  }
}

export function createOAuthStateCookie(
  cookieName: string,
  payload: Omit<OAuthStatePayload, "exp">,
  secret: string,
  secure: boolean
): string {
  const full: OAuthStatePayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + 600,
  };
  const signed = signPayload(full, secret);
  return `${cookieName}=${signed}; Path=/; HttpOnly; SameSite=Lax; ${
    secure ? "Secure; " : ""
  }Max-Age=600`;
}

export function readOAuthStateCookie(
  req: Request,
  cookieName: string,
  secret: string
): OAuthStatePayload | null {
  const raw = getCookie(req, cookieName);
  if (!raw) return null;
  const parsed = verifyPayload<OAuthStatePayload>(raw, secret);
  if (!parsed || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
  return parsed;
}

export function clearCookieHeader(cookieName: string, secure: boolean): string {
  return `${cookieName}=; Path=/; HttpOnly; SameSite=Lax; ${secure ? "Secure; " : ""}Max-Age=0`;
}

export function buildAuthorizationUrl(params: {
  issuer: string;
  clientId: string;
  redirectUri: string;
  scope?: string;
  state: string;
  nonce: string;
  codeChallenge: string;
}): string {
  const url = new URL(`${params.issuer.replace(/\/+$/, "")}/oauth/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("scope", params.scope || "openid profile email");
  url.searchParams.set("state", params.state);
  url.searchParams.set("nonce", params.nonce);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
  id_token: string;
  scope: string;
}

export async function exchangeCodeForTokens(params: {
  internalUrl: string;
  clientId: string;
  clientSecret?: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<TokenResponse> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: params.clientId,
    code_verifier: params.codeVerifier,
  });
  if (params.clientSecret) {
    body.set("client_secret", params.clientSecret);
  }

  const res = await fetch(`${params.internalUrl.replace(/\/+$/, "")}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  });

  const data = (await res.json().catch(() => ({}))) as TokenResponse & {
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !data.id_token) {
    throw new Error(data.error_description || data.error || `Token exchange failed (${res.status})`);
  }
  return data;
}

interface JwkKey {
  kty?: string;
  n?: string;
  e?: string;
  kid?: string;
  use?: string;
  alg?: string;
  [k: string]: unknown;
}

const jwksCache = new Map<string, { keys: JwkKey[]; fetchedAt: number }>();

async function fetchJwks(internalUrl: string, force = false): Promise<JwkKey[]> {
  const now = Date.now();
  const cached = jwksCache.get(internalUrl);
  if (!force && cached && now - cached.fetchedAt < 5 * 60_000) {
    return cached.keys;
  }
  const res = await fetch(`${internalUrl.replace(/\/+$/, "")}/.well-known/jwks.json`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Failed to fetch JWKS (${res.status})`);
  const data = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache.set(internalUrl, { keys, fetchedAt: now });
  return keys;
}

export async function verifyIdToken(params: {
  idToken: string;
  issuer: string;
  internalUrl: string;
  clientId: string;
  expectedNonce?: string;
}): Promise<RigbyIdClaims> {
  const parts = params.idToken.split(".");
  if (parts.length !== 3) throw new Error("Malformed ID token");
  const [headerB64, payloadB64, sigB64] = parts;

  const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf-8")) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== "RS256") throw new Error("Unsupported ID token algorithm");

  let keys = await fetchJwks(params.internalUrl, false);
  let jwk = keys.find((k) => (!header.kid || k.kid === header.kid) && k.kty === "RSA");
  if (!jwk) {
    keys = await fetchJwks(params.internalUrl, true);
    jwk = keys.find((k) => (!header.kid || k.kid === header.kid) && k.kty === "RSA");
  }
  if (!jwk) throw new Error("Signing key not found in JWKS");

  const publicKey = crypto.createPublicKey({
    key: jwk as crypto.JsonWebKeyInput["key"],
    format: "jwk",
  });
  const verified = crypto.verify(
    "RSA-SHA256",
    Buffer.from(`${headerB64}.${payloadB64}`),
    publicKey,
    Buffer.from(sigB64, "base64url")
  );
  if (!verified) throw new Error("Invalid ID token signature");

  const claims = JSON.parse(
    Buffer.from(payloadB64, "base64url").toString("utf-8")
  ) as RigbyIdClaims;

  const expectedIss = params.issuer.replace(/\/+$/, "");
  if (claims.iss.replace(/\/+$/, "") !== expectedIss) {
    throw new Error("ID token issuer mismatch");
  }
  const audMatch = Array.isArray(claims.aud)
    ? claims.aud.includes(params.clientId)
    : claims.aud === params.clientId;
  if (!audMatch) throw new Error("ID token audience mismatch");

  const now = Math.floor(Date.now() / 1000);
  if (!claims.exp || claims.exp < now - 30) {
    throw new Error("ID token expired");
  }
  if (params.expectedNonce && claims.nonce !== params.expectedNonce) {
    throw new Error("ID token nonce mismatch");
  }
  return claims;
}

export function createAppSessionCookie(
  cookieName: string,
  user: RigbyAppUser,
  secret: string,
  secure: boolean,
  maxAgeSec = 30 * 86400
): string {
  const signed = signPayload({ user, exp: Math.floor(Date.now() / 1000) + maxAgeSec }, secret);
  return `${cookieName}=${signed}; Path=/; HttpOnly; SameSite=Lax; ${
    secure ? "Secure; " : ""
  }Max-Age=${maxAgeSec}`;
}

export function readAppSessionCookie(
  req: Request,
  cookieName: string,
  secret: string
): RigbyAppUser | null {
  const raw = getCookie(req, cookieName);
  if (!raw) return null;
  const parsed = verifyPayload<{ user?: RigbyAppUser; exp?: number }>(raw, secret);
  if (!parsed?.user || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
    return null;
  }
  return parsed.user;
}
