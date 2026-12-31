import crypto from "node:crypto";
import { Pool, type QueryResultRow } from "pg";

const globalForPg = globalThis as unknown as {
  __rigbyIdPool?: Pool;
  __rigbyIdInitPromise?: Promise<void>;
};

export function getPool(): Pool {
  if (!globalForPg.__rigbyIdPool) {
    const connectionString =
      process.env.DATABASE_URL || "postgresql://rigby:rigby@rigby-id-postgres:5432/rigby_id";
    globalForPg.__rigbyIdPool = new Pool({
      connectionString,
      max: 15,
      idleTimeoutMillis: 30_000,
    });
  }
  return globalForPg.__rigbyIdPool;
}

export async function ensureDb(): Promise<Pool> {
  const pool = getPool();
  if (!globalForPg.__rigbyIdInitPromise) {
    globalForPg.__rigbyIdInitPromise = initSchema(pool).catch((err) => {
      globalForPg.__rigbyIdInitPromise = undefined;
      throw err;
    });
  }
  await globalForPg.__rigbyIdInitPromise;
  return pool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
) {
  const pool = await ensureDb();
  return pool.query<T>(text, params);
}

const FIRST_PARTY_CLIENTS = [
  {
    client_id: "rigby-chess",
    name: "Rigby Chess",
    description: "Zero-paywall online chess, Stockfish 19 Game Review, bots & puzzles.",
    homepage_url: "https://chess.rigby.lol",
    redirect_uris: [
      "https://chess.rigby.lol/api/auth/rigby/callback",
      "http://localhost:3003/api/auth/rigby/callback",
    ],
  },
  {
    client_id: "rigby-mail",
    name: "Rigby Mail",
    description: "Private @rigby.lol forwarding aliases dashboard.",
    homepage_url: "https://mail.rigby.lol",
    redirect_uris: [
      "https://mail.rigby.lol/api/auth/rigby/callback",
      "http://localhost:3002/api/auth/rigby/callback",
    ],
  },
  {
    client_id: "rigby-drop",
    name: "Rigby Drop",
    description: "Zero-knowledge AES-256-GCM encrypted drops and WebRTC P2P streaming.",
    homepage_url: "https://drop.rigby.lol",
    redirect_uris: [
      "https://drop.rigby.lol/api/auth/rigby/callback",
      "http://localhost:3001/api/auth/rigby/callback",
    ],
  },
  {
    client_id: "rigby-maps",
    name: "Rigby Maps",
    description: "Client-side tactical & measurement map with geodesic ruler and km² tools.",
    homepage_url: "https://maps.rigby.lol",
    redirect_uris: [
      "https://maps.rigby.lol/api/auth/rigby/callback",
      "http://localhost:3004/api/auth/rigby/callback",
    ],
  },
  {
    client_id: "rigby-search",
    name: "RigbySearch",
    description: "Independent from-scratch web search engine with 3-tier RAM/SSD/HDD storage.",
    homepage_url: "https://search.rigby.lol",
    redirect_uris: [
      "https://search.rigby.lol/api/auth/rigby/callback",
      "http://localhost:3006/api/auth/rigby/callback",
    ],
  },
  {
    client_id: "rigby-notes",
    name: "Rigby Notes",
    description: "Zero-knowledge AES-256-GCM encrypted collaborative Markdown workspace.",
    homepage_url: "https://notes.rigby.lol",
    redirect_uris: [
      "https://notes.rigby.lol/api/auth/rigby/callback",
      "http://localhost:3007/api/auth/rigby/callback",
    ],
  },
  {
    client_id: "rigby-meet",
    name: "Rigby Meet",
    description: "Peer-to-peer WebRTC voice, video, and screen-sharing rooms with zero recording.",
    homepage_url: "https://meet.rigby.lol",
    redirect_uris: [
      "https://meet.rigby.lol/api/auth/rigby/callback",
      "http://localhost:3008/api/auth/rigby/callback",
    ],
  },
  {
    client_id: "rigby-paste",
    name: "Rigby Paste",
    description: "Zero-knowledge AES-256-GCM encrypted code & diff pastebin with burn-after-read.",
    homepage_url: "https://paste.rigby.lol",
    redirect_uris: [
      "https://paste.rigby.lol/api/auth/rigby/callback",
      "http://localhost:3009/api/auth/rigby/callback",
    ],
  },
  {
    client_id: "rigby-cal",
    name: "Rigby Calendar",
    description: "Zero-knowledge encrypted calendar with Month/Week/Agenda views, Meet rooms, and .ics.",
    homepage_url: "https://cal.rigby.lol",
    redirect_uris: [
      "https://cal.rigby.lol/api/auth/rigby/callback",
      "http://localhost:3010/api/auth/rigby/callback",
    ],
  },
];

async function initSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      username_lower TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      email TEXT,
      email_lower TEXT UNIQUE,
      email_verified BOOLEAN NOT NULL DEFAULT FALSE,
      password_hash TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      bio TEXT NOT NULL DEFAULT '',
      totp_secret TEXT,
      totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      recovery_codes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      user_agent TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS passkeys (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      credential_id TEXT NOT NULL UNIQUE,
      public_key TEXT NOT NULL,
      counter BIGINT NOT NULL DEFAULT 0,
      transports TEXT[] NOT NULL DEFAULT '{}',
      device_name TEXT NOT NULL DEFAULT 'Passkey',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_used_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_passkeys_user ON passkeys(user_id);

    CREATE TABLE IF NOT EXISTS webauthn_challenges (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      challenge TEXT NOT NULL,
      kind TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_webauthn_exp ON webauthn_challenges(expires_at);

    CREATE TABLE IF NOT EXISTS signing_keys (
      kid TEXT PRIMARY KEY,
      alg TEXT NOT NULL DEFAULT 'RS256',
      public_jwk JSONB NOT NULL,
      private_pem TEXT NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS oauth_clients (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL UNIQUE,
      client_secret_hash TEXT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      homepage_url TEXT NOT NULL DEFAULT '',
      redirect_uris TEXT[] NOT NULL DEFAULT '{}',
      allowed_scopes TEXT[] NOT NULL DEFAULT ARRAY['openid','profile','email'],
      is_public BOOLEAN NOT NULL DEFAULT FALSE,
      is_first_party BOOLEAN NOT NULL DEFAULT FALSE,
      owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_oauth_clients_owner ON oauth_clients(owner_user_id);

    CREATE TABLE IF NOT EXISTS oauth_consents (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      client_id TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
      scopes TEXT[] NOT NULL DEFAULT '{}',
      granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, client_id)
    );

    CREATE TABLE IF NOT EXISTS oauth_codes (
      code_hash TEXT PRIMARY KEY,
      client_id TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      redirect_uri TEXT NOT NULL,
      scope TEXT NOT NULL,
      nonce TEXT,
      code_challenge TEXT,
      code_challenge_method TEXT,
      used BOOLEAN NOT NULL DEFAULT FALSE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_oauth_codes_exp ON oauth_codes(expires_at);

    CREATE TABLE IF NOT EXISTS oauth_tokens (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL,
      client_id TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scope TEXT NOT NULL,
      family_id TEXT NOT NULL,
      revoked_at TIMESTAMPTZ,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_oauth_tokens_user ON oauth_tokens(user_id);
    CREATE INDEX IF NOT EXISTS idx_oauth_tokens_family ON oauth_tokens(family_id);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id, created_at DESC);
  `);

  // Ensure an active RS256 signing key exists
  const keyRes = await pool.query<{ kid: string }>(
    `SELECT kid FROM signing_keys WHERE active = TRUE LIMIT 1`
  );
  if (keyRes.rows.length === 0) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    const kid = `rigby-${crypto.randomBytes(6).toString("hex")}`;
    const pubJwk = crypto.createPublicKey(publicKey).export({ format: "jwk" });
    await pool.query(
      `INSERT INTO signing_keys (kid, alg, public_jwk, private_pem, active)
       VALUES ($1, 'RS256', $2::jsonb, $3, TRUE)
       ON CONFLICT (kid) DO NOTHING`,
      [
        kid,
        JSON.stringify({ ...pubJwk, kid, use: "sig", alg: "RS256" }),
        privateKey,
      ]
    );
  }

  // Seed trusted first-party Rigby ecosystem OIDC clients (PKCE S256)
  for (const c of FIRST_PARTY_CLIENTS) {
    await pool.query(
      `INSERT INTO oauth_clients (
         id, client_id, client_secret_hash, name, description, homepage_url,
         redirect_uris, allowed_scopes, is_public, is_first_party
       ) VALUES ($1, $2, NULL, $3, $4, $5, $6, ARRAY['openid','profile','email'], TRUE, TRUE)
       ON CONFLICT (client_id) DO UPDATE SET
         redirect_uris = EXCLUDED.redirect_uris,
         homepage_url = EXCLUDED.homepage_url,
         description = EXCLUDED.description,
         is_first_party = TRUE`,
      [crypto.randomUUID(), c.client_id, c.name, c.description, c.homepage_url, c.redirect_uris]
    );
  }
}
