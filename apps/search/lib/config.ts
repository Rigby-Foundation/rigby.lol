export function getSearchdUrl(): string {
  return (process.env.SEARCHD_URL || "http://rigby-searchd:8094").replace(/\/+$/, "");
}

export function getAdminSecret(): string {
  return process.env.SEARCHD_ADMIN_SECRET || "";
}

export function getSessionSecret(): string {
  return process.env.SESSION_SECRET || "rigby-search-session-secret";
}
