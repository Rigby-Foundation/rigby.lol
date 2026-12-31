import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import crypto from "node:crypto";
import { getDataDir } from "./config";

export interface PasteRecord {
  id: string;
  iv: string;
  ct: string;
  salt: string | null;
  has_passphrase: number;
  burn_after_read: number;
  max_views: number;
  views: number;
  expires_at: number | null;
  owner_sub: string | null;
  delete_token_hash: string;
  size_bytes: number;
  created_at: number;
}

let _db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (_db) return _db;
  const dir = getDataDir();
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "paste.sqlite"));
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS pastes (
      id TEXT PRIMARY KEY,
      iv TEXT NOT NULL,
      ct TEXT NOT NULL,
      salt TEXT,
      has_passphrase INTEGER NOT NULL DEFAULT 0,
      burn_after_read INTEGER NOT NULL DEFAULT 0,
      max_views INTEGER NOT NULL DEFAULT 0,
      views INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER,
      owner_sub TEXT,
      delete_token_hash TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pastes_expires ON pastes(expires_at);
    CREATE INDEX IF NOT EXISTS idx_pastes_owner ON pastes(owner_sub);
  `);
  _db = db;
  return db;
}

export function purgeExpired(): void {
  const db = getDb();
  const now = Date.now();
  db.prepare("DELETE FROM pastes WHERE expires_at IS NOT NULL AND expires_at <= ?").run(now);
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generatePasteId(): string {
  return crypto.randomBytes(6).toString("base64url");
}

export function generateDeleteToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export function getPasteMeta(id: string): Omit<PasteRecord, "iv" | "ct" | "delete_token_hash"> | null {
  purgeExpired();
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, salt, has_passphrase, burn_after_read, max_views, views, expires_at, owner_sub, size_bytes, created_at
       FROM pastes WHERE id = ?`
    )
    .get(id) as Omit<PasteRecord, "iv" | "ct" | "delete_token_hash"> | undefined;
  if (!row) return null;
  if (row.max_views > 0 && row.views >= row.max_views) {
    db.prepare("DELETE FROM pastes WHERE id = ?").run(id);
    return null;
  }
  return row;
}

export function consumePaste(id: string): PasteRecord | null {
  purgeExpired();
  const db = getDb();
  const row = db.prepare("SELECT * FROM pastes WHERE id = ?").get(id) as PasteRecord | undefined;
  if (!row) return null;
  if (row.max_views > 0 && row.views >= row.max_views) {
    db.prepare("DELETE FROM pastes WHERE id = ?").run(id);
    return null;
  }
  const nextViews = row.views + 1;
  if (row.burn_after_read || (row.max_views > 0 && nextViews >= row.max_views)) {
    db.prepare("DELETE FROM pastes WHERE id = ?").run(id);
  } else {
    db.prepare("UPDATE pastes SET views = ? WHERE id = ?").run(nextViews, id);
  }
  return { ...row, views: nextViews };
}
