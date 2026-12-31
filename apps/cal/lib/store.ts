import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { getDataDir } from "./config";

export interface VaultRow {
  owner_sub: string;
  salt: string;
  verifier_iv: string;
  verifier_ct: string;
  updated_at: number;
}

export interface EncryptedEventRow {
  id: string;
  owner_sub: string;
  iv: string;
  ct: string;
  updated_at: number;
  deleted: number;
}

let _db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (_db) return _db;
  const dir = getDataDir();
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "cal.sqlite"));
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS cal_vaults (
      owner_sub TEXT PRIMARY KEY,
      salt TEXT NOT NULL,
      verifier_iv TEXT NOT NULL,
      verifier_ct TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cal_events (
      id TEXT NOT NULL,
      owner_sub TEXT NOT NULL,
      iv TEXT NOT NULL,
      ct TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (owner_sub, id)
    );
    CREATE INDEX IF NOT EXISTS idx_cal_events_owner ON cal_events(owner_sub, updated_at);
  `);
  _db = db;
  return db;
}
