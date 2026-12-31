import { DatabaseSync } from "node:sqlite";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import crypto from "node:crypto";

export const ALIAS_DOMAIN = (process.env.ALIAS_DOMAIN || "rigby.lol").toLowerCase();
export const MAX_ACTIVE_ALIASES_PER_USER = 25;

function getDataDir(): string {
  return process.env.DATA_DIR || "/data";
}

function getAliasMapPath(): string {
  return join(getDataDir(), "aliases.txt");
}

function getMailboxMapPath(): string {
  return join(getDataDir(), "mailboxes.txt");
}

let _db: DatabaseSync | null = null;
let _secret: string | null = null;
let _inboundSecret: string | null = null;

export function getInboundSecret(): string {
  if (process.env.INBOUND_SECRET) return process.env.INBOUND_SECRET.trim();
  if (_inboundSecret) return _inboundSecret;
  const dataDir = getDataDir();
  mkdirSync(dataDir, { recursive: true });
  const p = join(dataDir, ".inbound_secret");
  if (existsSync(p)) {
    _inboundSecret = readFileSync(p, "utf-8").trim();
  } else {
    _inboundSecret = crypto.randomBytes(32).toString("hex");
    writeFileSync(p, _inboundSecret, { mode: 0o600 });
  }
  return _inboundSecret;
}

export function getSessionSecret(): string {
  if (_secret) return _secret;
  const dataDir = getDataDir();
  mkdirSync(dataDir, { recursive: true });
  const secretPath = join(dataDir, ".session_secret");
  if (existsSync(secretPath)) {
    _secret = readFileSync(secretPath, "utf-8").trim();
  } else {
    _secret = crypto.randomBytes(32).toString("hex");
    writeFileSync(secretPath, _secret, { mode: 0o600 });
  }
  return _secret;
}

export function getDb(): DatabaseSync {
  if (_db) return _db;
  const dataDir = getDataDir();
  mkdirSync(dataDir, { recursive: true });

  const db = new DatabaseSync(join(dataDir, "mail.sqlite"));
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS login_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_codes_email ON login_codes(email);

    CREATE TABLE IF NOT EXISTS aliases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      local_part TEXT NOT NULL UNIQUE,
      address TEXT NOT NULL UNIQUE,
      target_email TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      deleted_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_aliases_target ON aliases(target_email);

    CREATE TABLE IF NOT EXISTS mailboxes (
      id TEXT PRIMARY KEY,
      owner_sub TEXT NOT NULL UNIQUE,
      local_part TEXT NOT NULL UNIQUE,
      address TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL DEFAULT '',
      public_key_spki TEXT NOT NULL,
      encrypted_private_key TEXT NOT NULL,
      key_salt TEXT NOT NULL,
      key_iv TEXT NOT NULL,
      recovery_encrypted_private_key TEXT NOT NULL,
      recovery_salt TEXT NOT NULL,
      recovery_iv TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_mailboxes_address ON mailboxes(address);

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
      folder TEXT NOT NULL DEFAULT 'inbox',
      from_addr TEXT NOT NULL,
      to_addr TEXT NOT NULL,
      message_id_hdr TEXT NOT NULL DEFAULT '',
      in_reply_to TEXT NOT NULL DEFAULT '',
      wrapped_key TEXT NOT NULL,
      iv TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      is_starred INTEGER NOT NULL DEFAULT 0,
      is_e2e INTEGER NOT NULL DEFAULT 0,
      has_attachments INTEGER NOT NULL DEFAULT 0,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_mb_folder ON messages(mailbox_id, folder, created_at DESC);

    CREATE TABLE IF NOT EXISTS external_messages (
      token TEXT PRIMARY KEY,
      sender_mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
      sender_address TEXT NOT NULL,
      sender_name TEXT NOT NULL DEFAULT '',
      sender_public_key TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      password_hint TEXT NOT NULL DEFAULT '',
      salt TEXT NOT NULL,
      iv TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);
  _db = db;
  syncPostfixMap();
  syncMailboxesMap();
  return _db;
}

export const RESERVED_LOCALS = new Set([
  "admin",
  "administrator",
  "root",
  "postmaster",
  "hostmaster",
  "webmaster",
  "abuse",
  "security",
  "privacy",
  "noreply",
  "no-reply",
  "support",
  "contact",
  "info",
  "mail",
  "billing",
  "legal",
  "dmca",
  "press",
  "team",
  "rigby",
  "turborigby",
  "founder",
  "staff",
  "mod",
  "moderator",
  "system",
  "daemon",
  "mailer-daemon",
  "www",
  "ftp",
  "api",
  "cdn",
  "dns",
  "drop",
  "ctf",
  "kage",
]);

const ADJECTIVES = [
  "amber", "brisk", "calm", "cobalt", "crisp", "cyber", "dark", "ember",
  "fast", "frost", "ghost", "iron", "jade", "lunar", "mist", "neon",
  "nova", "onyx", "quiet", "rapid", "shade", "sharp", "silent", "slate",
  "solar", "spark", "steel", "swift", "velvet", "vivid",
];

const NOUNS = [
  "anchor", "arrow", "beacon", "cipher", "comet", "crow", "drift", "echo",
  "falcon", "flare", "forge", "fox", "glider", "hawk", "kernel", "lynx",
  "moth", "node", "orbit", "owl", "packet", "pixel", "pulse", "raven",
  "relay", "ridge", "rover", "signal", "spark", "vector",
];

export function syncPostfixMap() {
  if (!_db) return;
  const rows = _db
    .prepare(
      "SELECT address, target_email FROM aliases WHERE enabled = 1 AND deleted_at IS NULL ORDER BY address ASC"
    )
    .all() as { address: string; target_email: string }[];

  const lines = [
    "# Managed automatically by Rigby Mail - do not edit manually",
    ...rows.map((r) => `${r.address} ${r.target_email}`),
    "",
  ];
  const target = getAliasMapPath();
  const tmpPath = `${target}.tmp`;
  writeFileSync(tmpPath, lines.join("\n"), { mode: 0o644 });
  chmodSync(tmpPath, 0o644);
  renameSync(tmpPath, target);
}

export function syncMailboxesMap() {
  if (!_db) return;
  const rows = _db
    .prepare("SELECT local_part, address FROM mailboxes ORDER BY address ASC")
    .all() as { local_part: string; address: string }[];

  const lines = [
    "# Managed automatically by Rigby Mail - active encrypted @rigby.lol mailboxes",
    ...rows.map((r) => `${r.address} ${ALIAS_DOMAIN}/${r.local_part}/`),
    "",
  ];
  const target = getMailboxMapPath();
  const tmpPath = `${target}.tmp`;
  writeFileSync(tmpPath, lines.join("\n"), { mode: 0o644 });
  chmodSync(tmpPath, 0o644);
  renameSync(tmpPath, target);
}

export interface MailboxRecord {
  id: string;
  owner_sub: string;
  local_part: string;
  address: string;
  display_name: string;
  public_key_spki: string;
  encrypted_private_key: string;
  key_salt: string;
  key_iv: string;
  recovery_encrypted_private_key: string;
  recovery_salt: string;
  recovery_iv: string;
  created_at: number;
}

export function getMailboxByOwner(ownerSub: string): MailboxRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM mailboxes WHERE owner_sub = ?")
    .get(ownerSub) as MailboxRecord | undefined;
  return row || null;
}

export function getMailboxByAddress(address: string): MailboxRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM mailboxes WHERE address = ?")
    .get(address.trim().toLowerCase()) as MailboxRecord | undefined;
  return row || null;
}

export function signSession(email: string): string {
  const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
  const payload = Buffer.from(JSON.stringify({ email, exp })).toString("base64url");
  const sig = crypto.createHmac("sha256", getSessionSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySession(req: Request): string | null {
  const cookieHeader = req.headers.get("cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)rigby_mail_sess=([^;]+)/);
  if (!match) return null;
  const parts = match[1].split(".");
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
    if (!parsed.email || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return String(parsed.email).toLowerCase();
  } catch {
    return null;
  }
}

export function hashLoginCode(email: string, code: string): string {
  return crypto
    .createHash("sha256")
    .update(`${email}:${code}:${getSessionSecret()}`)
    .digest("hex");
}

export function isValidEmail(email: string): boolean {
  if (!email || email.length > 200) return false;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return false;
  const domain = email.split("@")[1]?.toLowerCase();
  if (domain === ALIAS_DOMAIN) return false;
  return true;
}

export function generateRandomLocal(style: "words" | "hex"): string {
  if (style === "hex") {
    return crypto.randomBytes(5).toString("hex");
  }
  const adj = ADJECTIVES[crypto.randomInt(ADJECTIVES.length)];
  const noun = NOUNS[crypto.randomInt(NOUNS.length)];
  const num = crypto.randomInt(100, 999);
  return `${adj}.${noun}.${num}`;
}

const codeRate = new Map<string, { count: number; resetAt: number }>();

export function allowCodeRequest(key: string): boolean {
  const now = Date.now();
  const b = codeRate.get(key);
  if (!b || now > b.resetAt) {
    codeRate.set(key, { count: 1, resetAt: now + 15 * 60_000 });
    return true;
  }
  if (b.count >= 5) return false;
  b.count++;
  return true;
}
