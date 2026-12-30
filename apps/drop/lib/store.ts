import { DatabaseSync } from "node:sqlite";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import crypto from "node:crypto";

export const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_BYTES || 100 * 1024 * 1024); // 100 MB
export const MAX_TOTAL_STORAGE_BYTES = Number(
  process.env.MAX_TOTAL_STORAGE_BYTES || 5 * 1024 * 1024 * 1024
); // 5 GB
export const ALLOWED_TTLS = new Set([600, 3600, 21600, 86400, 604800]); // 10m, 1h, 6h, 24h, 7d

function getDataDir(): string {
  return process.env.DATA_DIR || "/data";
}

function getBlobDir(): string {
  return join(getDataDir(), "blobs");
}

let _db: DatabaseSync | null = null;
let _sweeperStarted = false;

export function getDb(): DatabaseSync {
  if (_db) return _db;
  const dataDir = getDataDir();
  const blobDir = getBlobDir();
  mkdirSync(blobDir, { recursive: true });

  const db = new DatabaseSync(join(dataDir, "drop.sqlite"));
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS drops (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      header_json TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      max_views INTEGER NOT NULL,
      views INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_drops_expires ON drops(expires_at);
  `);
  _db = db;

  if (!_sweeperStarted) {
    _sweeperStarted = true;
    sweepExpired();
    setInterval(sweepExpired, 60_000);
  }

  return _db;
}

export function randomId(bytes = 7): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function getBlobPath(id: string): string {
  return join(getBlobDir(), `${id}.bin`);
}

export function writeBlob(id: string, data: Uint8Array) {
  mkdirSync(getBlobDir(), { recursive: true });
  writeFileSync(getBlobPath(id), data);
}

export function readBlob(id: string): Uint8Array | null {
  const p = getBlobPath(id);
  if (!existsSync(p)) return null;
  return readFileSync(p);
}

export function deleteDrop(id: string) {
  const db = getDb();
  db.prepare("DELETE FROM drops WHERE id = ?").run(id);
  const p = getBlobPath(id);
  if (existsSync(p)) {
    try {
      unlinkSync(p);
    } catch {
      // ignore
    }
  }
}

export function sweepExpired() {
  const db = getDb();
  const now = Math.floor(Date.now() / 1000);
  const expired = db
    .prepare("SELECT id FROM drops WHERE expires_at <= ? OR (max_views > 0 AND views >= max_views)")
    .all(now) as { id: string }[];
  for (const row of expired) {
    deleteDrop(row.id);
  }
  try {
    const activeSet = new Set(
      (db.prepare("SELECT id FROM drops").all() as { id: string }[]).map((r) => `${r.id}.bin`)
    );
    for (const file of readdirSync(getBlobDir())) {
      if (file.endsWith(".bin") && !activeSet.has(file)) {
        try {
          unlinkSync(join(getBlobDir(), file));
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
}

export function getCurrentStorageBytes(): number {
  const db = getDb();
  const row = db
    .prepare("SELECT COALESCE(SUM(size_bytes), 0) AS total FROM drops")
    .get() as { total: number };
  return Number(row?.total || 0);
}

// Simple IP upload rate limit (25 drops per 10 minutes)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + 10 * 60_000 });
    return true;
  }
  if (bucket.count >= 25) return false;
  bucket.count++;
  return true;
}

export interface DropRow {
  id: string;
  kind: string;
  header_json: string;
  size_bytes: number;
  max_views: number;
  views: number;
  created_at: number;
  expires_at: number;
}
