export function getSessionSecret(): string {
  return process.env.SESSION_SECRET || "rigby-meet-session-secret";
}
