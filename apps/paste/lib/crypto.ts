export type PasteMode = "code" | "diff";

export interface PastePayload {
  v: 1;
  title: string;
  language: string;
  mode: PasteMode;
  content: string;
  /** Only set when mode === "diff" (original/before text) */
  beforeContent?: string;
  createdAt: number;
  author?: string;
}

export interface EncryptedPaste {
  iv: string;
  ct: string;
  salt?: string;
}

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

export function generateKeyString(): string {
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  return toBase64Url(raw);
}

async function deriveFinalKey(
  urlKeyStr: string,
  passphrase: string,
  saltBytes: Uint8Array<ArrayBuffer> | null
): Promise<{ key: CryptoKey; salt?: string }> {
  const urlRaw = fromBase64Url(urlKeyStr);
  if (!passphrase) {
    const key = await crypto.subtle.importKey("raw", urlRaw, { name: "AES-GCM" }, false, [
      "encrypt",
      "decrypt",
    ]);
    return { key };
  }

  let salt = saltBytes;
  if (!salt) {
    const buf = new ArrayBuffer(16);
    salt = new Uint8Array(buf);
    crypto.getRandomValues(salt);
  }

  const passBytes = new TextEncoder().encode(passphrase);
  const combinedBuf = new ArrayBuffer(urlRaw.length + passBytes.length);
  const combined = new Uint8Array(combinedBuf);
  combined.set(urlRaw, 0);
  combined.set(passBytes, urlRaw.length);

  const baseKey = await crypto.subtle.importKey("raw", combined, "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
  return { key, salt: toBase64Url(salt) };
}

export async function encryptPaste(
  payload: PastePayload,
  passphrase = ""
): Promise<{ keyStr: string; encrypted: EncryptedPaste }> {
  const keyStr = generateKeyString();
  const { key, salt } = await deriveFinalKey(keyStr, passphrase, null);

  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  crypto.getRandomValues(iv);

  const plain = new TextEncoder().encode(JSON.stringify(payload));
  const ctBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
  return {
    keyStr,
    encrypted: {
      iv: toBase64Url(iv),
      ct: toBase64Url(new Uint8Array(ctBuf)),
      salt,
    },
  };
}

export async function decryptPaste(
  encrypted: EncryptedPaste,
  keyStr: string,
  passphrase = ""
): Promise<PastePayload> {
  const saltBytes = encrypted.salt ? fromBase64Url(encrypted.salt) : null;
  const { key } = await deriveFinalKey(keyStr, passphrase, saltBytes);
  const iv = fromBase64Url(encrypted.iv);
  const ct = fromBase64Url(encrypted.ct);
  const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return JSON.parse(new TextDecoder().decode(plainBuf)) as PastePayload;
}
