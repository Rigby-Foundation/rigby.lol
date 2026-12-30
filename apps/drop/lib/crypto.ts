export const MAX_TEMP_BYTES = 100 * 1024 * 1024;
export const CHUNK_SIZE = 64 * 1024; // 64 KB
export const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.cloudflare.com:3478" },
    { urls: "stun:stun.l.google.com:19302" },
  ],
};

export interface DropHeader {
  v: number;
  mode: "raw" | "pass";
  iv: string;
  salt?: string;
}

export interface DropMetaEnvelope {
  kind: "text" | "file";
  name?: string;
  mime?: string;
  size?: number;
}

export function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes || 0} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let val = bytes / 1024;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(val >= 100 ? 0 : 1)} ${units[i]}`;
}

export function randomRoomId(): string {
  const b = new Uint8Array(9);
  crypto.getRandomValues(b);
  return b64urlEncode(b);
}

export async function deriveKeyFromPass(
  rawKeyBytes: Uint8Array,
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>
): Promise<CryptoKey> {
  const passBytes = new TextEncoder().encode(passphrase);
  const combined = new Uint8Array(rawKeyBytes.length + passBytes.length);
  combined.set(rawKeyBytes, 0);
  combined.set(passBytes, rawKeyBytes.length);

  const baseKey = await crypto.subtle.importKey("raw", combined, "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function importRawAesKey(rawBytes: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", rawBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

function packEnvelope(metaObj: DropMetaEnvelope, payloadBytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const metaBytes = new TextEncoder().encode(JSON.stringify(metaObj));
  const buf = new ArrayBuffer(4 + metaBytes.length + payloadBytes.length);
  const out = new Uint8Array(buf);
  const view = new DataView(buf);
  view.setUint32(0, metaBytes.length, false);
  out.set(metaBytes, 4);
  out.set(payloadBytes, 4 + metaBytes.length);
  return out;
}

function unpackEnvelope(plainBuf: ArrayBuffer): { meta: DropMetaEnvelope; payload: Uint8Array<ArrayBuffer> } {
  const bytes = new Uint8Array(plainBuf);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const metaLen = view.getUint32(0, false);
  const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + metaLen))) as DropMetaEnvelope;
  const sliced = bytes.slice(4 + metaLen);
  return { meta, payload: sliced };
}

export async function encryptDrop(
  metaObj: DropMetaEnvelope,
  payloadBytes: Uint8Array,
  passphrase: string
): Promise<{ cipherBytes: Uint8Array<ArrayBuffer>; header: DropHeader; keyFragment: string }> {
  const rawKey = new Uint8Array(new ArrayBuffer(32));
  crypto.getRandomValues(rawKey);
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(iv);

  let key: CryptoKey;
  const header: DropHeader = {
    v: 1,
    mode: passphrase ? "pass" : "raw",
    iv: b64urlEncode(iv),
  };

  if (passphrase) {
    const salt = new Uint8Array(new ArrayBuffer(16));
    crypto.getRandomValues(salt);
    header.salt = b64urlEncode(salt);
    key = await deriveKeyFromPass(rawKey, passphrase, salt);
  } else {
    key = await importRawAesKey(rawKey);
  }

  const envelope = packEnvelope(metaObj, payloadBytes);
  const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, envelope);
  return {
    cipherBytes: new Uint8Array(cipherBuf),
    header,
    keyFragment: b64urlEncode(rawKey),
  };
}

export async function decryptDrop(
  cipherBuf: ArrayBuffer,
  header: DropHeader,
  keyFragment: string,
  passphrase: string
): Promise<{ meta: DropMetaEnvelope; payload: Uint8Array<ArrayBuffer> }> {
  const rawKey = b64urlDecode(keyFragment);
  const iv = b64urlDecode(header.iv);
  let key: CryptoKey;

  if (header.mode === "pass") {
    if (!passphrase) throw new Error("Passphrase required");
    if (!header.salt) throw new Error("Missing key derivation salt");
    const salt = b64urlDecode(header.salt);
    key = await deriveKeyFromPass(rawKey, passphrase, salt);
  } else {
    key = await importRawAesKey(rawKey);
  }

  const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipherBuf);
  return unpackEnvelope(plainBuf);
}

export interface CreateDropResponse {
  id: string;
  kind: "text" | "file";
  sizeBytes: number;
  maxViews: number;
  expiresAt: number;
}

export function uploadDropWithProgress(
  cipherBytes: Uint8Array<ArrayBuffer>,
  metaHeaderObj: {
    kind: "text" | "file";
    header: DropHeader;
    ttlSeconds: number;
    maxViews: number;
  },
  onProgress?: (fraction: number) => void
): Promise<CreateDropResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/drops");
    const jsonBytes = new TextEncoder().encode(JSON.stringify(metaHeaderObj));
    let bin = "";
    for (let i = 0; i < jsonBytes.length; i++) bin += String.fromCharCode(jsonBytes[i]);
    const b64Meta = btoa(bin);
    xhr.setRequestHeader("X-Drop-Meta", b64Meta);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(ev.loaded / ev.total);
      }
    };

    xhr.onload = () => {
      try {
        const res = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) resolve(res);
        else reject(new Error(res.error || `Upload failed (${xhr.status})`));
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error("Network error during upload"));
    xhr.send(cipherBytes);
  });
}
