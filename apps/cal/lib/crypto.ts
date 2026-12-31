import type { CalendarEvent } from "./types";

const VERIFIER_CANARY = "rigby-cal-vault-v1";

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(b64u: string): Uint8Array<ArrayBuffer> {
  const b64 = b64u.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  const bin = atob(b64 + pad);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function generateSalt(): string {
  const buf = new ArrayBuffer(16);
  const arr = new Uint8Array(buf);
  crypto.getRandomValues(arr);
  return toBase64Url(arr);
}

export async function deriveVaultKey(passphrase: string, saltB64u: string): Promise<CryptoKey> {
  const salt = fromBase64Url(saltB64u);
  const baseKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptJson(
  key: CryptoKey,
  data: unknown
): Promise<{ iv: string; ct: string }> {
  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  crypto.getRandomValues(iv);
  const plain = new TextEncoder().encode(JSON.stringify(data));
  const ctBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
  return {
    iv: toBase64Url(iv),
    ct: toBase64Url(new Uint8Array(ctBuf)),
  };
}

export async function decryptJson<T>(
  key: CryptoKey,
  blob: { iv: string; ct: string }
): Promise<T> {
  const iv = fromBase64Url(blob.iv);
  const ct = fromBase64Url(blob.ct);
  const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return JSON.parse(new TextDecoder().decode(plainBuf)) as T;
}

export async function createVaultVerifier(
  key: CryptoKey
): Promise<{ iv: string; ct: string }> {
  return encryptJson(key, { canary: VERIFIER_CANARY });
}

export async function verifyVaultKey(
  key: CryptoKey,
  verifier: { iv: string; ct: string }
): Promise<boolean> {
  try {
    const out = await decryptJson<{ canary?: string }>(key, verifier);
    return out.canary === VERIFIER_CANARY;
  } catch {
    return false;
  }
}

export function encodeInviteFragment(ev: CalendarEvent): string {
  const payload = {
    title: ev.title,
    startDate: ev.startDate,
    startTime: ev.startTime,
    endDate: ev.endDate,
    endTime: ev.endTime,
    allDay: ev.allDay,
    category: ev.category,
    location: ev.location,
    meetUrl: ev.meetUrl,
    description: ev.description,
    recurrence: ev.recurrence,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  return toBase64Url(bytes);
}

export function decodeInviteFragment(b64u: string): Partial<CalendarEvent> | null {
  try {
    const bytes = fromBase64Url(b64u);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<CalendarEvent>;
    if (!parsed || typeof parsed.title !== "string" || typeof parsed.startDate !== "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
