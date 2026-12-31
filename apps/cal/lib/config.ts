export function getSessionSecret(): string {
  return process.env.SESSION_SECRET || "rigby-cal-session-secret";
}

export function getDataDir(): string {
  return process.env.DATA_DIR || "/data";
}
