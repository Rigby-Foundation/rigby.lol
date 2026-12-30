import { Pool, type QueryResultRow } from "pg";
import { SEED_PUZZLES } from "./puzzles-seed";

const globalForPg = globalThis as unknown as {
  __rigbyChessPool?: Pool;
  __rigbyChessInitPromise?: Promise<void>;
};

export function getPool(): Pool {
  if (!globalForPg.__rigbyChessPool) {
    const connectionString =
      process.env.DATABASE_URL || "postgresql://rigby:rigby@rigby-chess-postgres:5432/rigby_chess";
    globalForPg.__rigbyChessPool = new Pool({
      connectionString,
      max: 15,
      idleTimeoutMillis: 30_000,
    });
  }
  return globalForPg.__rigbyChessPool;
}

export async function ensureDb(): Promise<Pool> {
  const pool = getPool();
  if (!globalForPg.__rigbyChessInitPromise) {
    globalForPg.__rigbyChessInitPromise = initSchema(pool).catch((err) => {
      globalForPg.__rigbyChessInitPromise = undefined;
      throw err;
    });
  }
  await globalForPg.__rigbyChessInitPromise;
  return pool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
) {
  const pool = await ensureDb();
  return pool.query<T>(text, params);
}

async function initSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      username_lower TEXT NOT NULL UNIQUE,
      email TEXT,
      password_hash TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      fairplay_status TEXT NOT NULL DEFAULT 'clean',
      fairplay_score REAL NOT NULL DEFAULT 0,
      bullet_rating REAL NOT NULL DEFAULT 1500,
      bullet_rd REAL NOT NULL DEFAULT 350,
      bullet_vol REAL NOT NULL DEFAULT 0.06,
      blitz_rating REAL NOT NULL DEFAULT 1500,
      blitz_rd REAL NOT NULL DEFAULT 350,
      blitz_vol REAL NOT NULL DEFAULT 0.06,
      rapid_rating REAL NOT NULL DEFAULT 1500,
      rapid_rd REAL NOT NULL DEFAULT 350,
      rapid_vol REAL NOT NULL DEFAULT 0.06,
      classical_rating REAL NOT NULL DEFAULT 1500,
      classical_rd REAL NOT NULL DEFAULT 350,
      classical_vol REAL NOT NULL DEFAULT 0.06,
      puzzle_rating REAL NOT NULL DEFAULT 1500,
      puzzle_rd REAL NOT NULL DEFAULT 350,
      puzzle_vol REAL NOT NULL DEFAULT 0.06,
      puzzle_rush_best INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS rigby_id_sub TEXT UNIQUE;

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

    CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL DEFAULT 'online',
      category TEXT NOT NULL DEFAULT 'blitz',
      time_control TEXT NOT NULL,
      initial_ms INTEGER NOT NULL,
      increment_ms INTEGER NOT NULL,
      rated BOOLEAN NOT NULL DEFAULT TRUE,
      status TEXT NOT NULL DEFAULT 'finished',
      result TEXT NOT NULL,
      termination TEXT NOT NULL,
      white_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      black_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      white_name TEXT NOT NULL,
      black_name TEXT NOT NULL,
      white_rating_before REAL,
      black_rating_before REAL,
      white_rating_delta REAL DEFAULT 0,
      black_rating_delta REAL DEFAULT 0,
      pgn TEXT NOT NULL,
      final_fen TEXT NOT NULL,
      moves_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      telemetry_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      white_fairplay_score REAL DEFAULT 0,
      black_fairplay_score REAL DEFAULT 0,
      fairplay_notes_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      white_accuracy REAL,
      black_accuracy REAL,
      opening_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_games_white ON games(white_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_games_black ON games(black_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_games_created ON games(created_at DESC);

    CREATE TABLE IF NOT EXISTS puzzles (
      id TEXT PRIMARY KEY,
      fen TEXT NOT NULL,
      moves TEXT[] NOT NULL,
      rating INTEGER NOT NULL,
      themes TEXT[] NOT NULL,
      title TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_puzzles_rating ON puzzles(rating);

    CREATE TABLE IF NOT EXISTS puzzle_attempts (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      puzzle_id TEXT NOT NULL REFERENCES puzzles(id) ON DELETE CASCADE,
      solved BOOLEAN NOT NULL,
      time_ms INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_puzzle_attempts_user ON puzzle_attempts(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS fairplay_reports (
      id BIGSERIAL PRIMARY KEY,
      game_id TEXT REFERENCES games(id) ON DELETE CASCADE,
      reported_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      reporter_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      resolution_note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS rating_refunds (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cheater_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      delta REAL NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Seed verified tactical puzzles idempotently
  for (const p of SEED_PUZZLES) {
    await pool.query(
      `INSERT INTO puzzles (id, fen, moves, rating, themes, title)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO NOTHING`,
      [p.id, p.fen, p.moves, p.rating, p.themes, p.title]
    );
  }
}
