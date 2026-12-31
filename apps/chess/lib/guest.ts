const GUEST_ID_KEY = "rigby_chess_guest_id_v1";

export function getOrCreateGuestId(): string {
  if (typeof window === "undefined") return "";
  try {
    const existing = localStorage.getItem(GUEST_ID_KEY);
    if (existing && /^[A-Za-z0-9_-]{8,40}$/.test(existing)) {
      return existing;
    }
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    const id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(GUEST_ID_KEY, id);
    return id;
  } catch {
    return "";
  }
}

export function buildChessWsUrl(): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const guestId = getOrCreateGuestId();
  const qs = guestId ? `?guestId=${encodeURIComponent(guestId)}` : "";
  return `${proto}//${window.location.host}/ws/chess${qs}`;
}
