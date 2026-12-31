// Client-side WebCrypto implementation for Rigby Mail (Tuta-style Zero-Access & E2E Encryption)
// Uses RSA-OAEP-4096 (SHA-256) + AES-256-GCM + PBKDF2-SHA256 (310k iterations)

export interface MailAttachment {
  name: string;
  type: string;
  size: number;
  dataB64: string;
}

export interface DecryptedMailPayload {
  subject: string;
  text: string;
  html?: string;
  attachments?: MailAttachment[];
  replyTo?: string;
}

export interface EncryptedEnvelope {
  wk: string; // RSA-OAEP-4096 wrapped AES-256-GCM key (base64)
  iv: string; // 12-byte GCM IV (base64)
  ct: string; // AES-256-GCM ciphertext (base64)
}

export interface PasswordEncryptedBlob {
  salt: string; // 16-byte PBKDF2 salt (base64)
  iv: string;   // 12-byte GCM IV (base64)
  ct: string;   // AES-256-GCM ciphertext (base64)
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const clean = b64.replace(/\s+/g, "");
  const bin = atob(clean);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function generateRecoveryCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const raw = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return raw.match(/.{1,4}/g)?.join("-") || raw;
}

async function deriveWrappingKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations = 310_000): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export interface GeneratedVaultBundle {
  publicKeySpkiB64: string;
  encryptedPrivateKey: string;
  keySalt: string;
  keyIv: string;
  recoveryCode: string;
  recoveryEncryptedPrivateKey: string;
  recoverySalt: string;
  recoveryIv: string;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
}

// Generates a fresh RSA-OAEP-4096 keypair and wraps the private key with both
// the user's Vault Password and an offline Recovery Code.
export async function generateMailboxVault(vaultPassword: string): Promise<GeneratedVaultBundle> {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: "RSA-OAEP",
      modulusLength: 4096,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["encrypt", "decrypt"]
  );

  const spkiBuf = await crypto.subtle.exportKey("spki", keyPair.publicKey);
  const pkcs8Buf = await crypto.subtle.exportKey("pkcs8", keyPair.privateKey);
  const pkcs8Bytes = new Uint8Array(pkcs8Buf);

  // Wrap with Vault Password
  const saltBuf = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuf);
  crypto.getRandomValues(salt);
  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  crypto.getRandomValues(iv);
  const wrapKey = await deriveWrappingKey(vaultPassword, salt, 310_000);
  const encPriv = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrapKey, pkcs8Bytes);

  // Wrap with Recovery Code
  const recoveryCode = generateRecoveryCode();
  const recSaltBuf = new ArrayBuffer(16);
  const recSalt = new Uint8Array(recSaltBuf);
  crypto.getRandomValues(recSalt);
  const recIvBuf = new ArrayBuffer(12);
  const recIv = new Uint8Array(recIvBuf);
  crypto.getRandomValues(recIv);
  const recWrapKey = await deriveWrappingKey(recoveryCode.replace(/-/g, ""), recSalt, 310_000);
  const recEncPriv = await crypto.subtle.encrypt({ name: "AES-GCM", iv: recIv }, recWrapKey, pkcs8Bytes);

  return {
    publicKeySpkiB64: bytesToBase64(new Uint8Array(spkiBuf)),
    encryptedPrivateKey: bytesToBase64(new Uint8Array(encPriv)),
    keySalt: bytesToBase64(salt),
    keyIv: bytesToBase64(iv),
    recoveryCode,
    recoveryEncryptedPrivateKey: bytesToBase64(new Uint8Array(recEncPriv)),
    recoverySalt: bytesToBase64(recSalt),
    recoveryIv: bytesToBase64(recIv),
    privateKey: keyPair.privateKey,
    publicKey: keyPair.publicKey,
  };
}

export async function unlockPrivateKey(
  passwordOrRecovery: string,
  encryptedPrivateKeyB64: string,
  saltB64: string,
  ivB64: string,
  isRecovery = false
): Promise<CryptoKey> {
  const secret = isRecovery ? passwordOrRecovery.trim().toUpperCase().replace(/-/g, "") : passwordOrRecovery;
  const salt = base64ToBytes(saltB64);
  const iv = base64ToBytes(ivB64);
  const ct = base64ToBytes(encryptedPrivateKeyB64);
  const wrapKey = await deriveWrappingKey(secret, salt, 310_000);
  const pkcs8Buf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, wrapKey, ct);
  return crypto.subtle.importKey(
    "pkcs8",
    pkcs8Buf,
    { name: "RSA-OAEP", hash: "SHA-256" },
    true,
    ["decrypt"]
  );
}

export async function exportPrivateKeyJwk(key: CryptoKey): Promise<string> {
  const jwk = await crypto.subtle.exportKey("jwk", key);
  return JSON.stringify(jwk);
}

export async function importPrivateKeyJwk(jwkStr: string): Promise<CryptoKey> {
  const jwk = JSON.parse(jwkStr) as JsonWebKey;
  return crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSA-OAEP", hash: "SHA-256" },
    true,
    ["decrypt"]
  );
}

export async function importPublicKeySpki(spkiB64: string): Promise<CryptoKey> {
  const bytes = base64ToBytes(spkiB64);
  return crypto.subtle.importKey(
    "spki",
    bytes,
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"]
  );
}

// Encrypts a mail payload for a given recipient's RSA-OAEP-4096 public key.
export async function encryptMailForPublicKey(
  recipientPublicKey: CryptoKey,
  payload: DecryptedMailPayload
): Promise<EncryptedEnvelope> {
  const rawAesBuf = new ArrayBuffer(32);
  const rawAes = new Uint8Array(rawAesBuf);
  crypto.getRandomValues(rawAes);

  const aesKey = await crypto.subtle.importKey("raw", rawAes, { name: "AES-GCM" }, false, ["encrypt"]);
  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  crypto.getRandomValues(iv);

  const plainBytes = new TextEncoder().encode(JSON.stringify(payload));
  const ctBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aesKey, plainBytes);
  const wkBuf = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, recipientPublicKey, rawAes);

  return {
    wk: bytesToBase64(new Uint8Array(wkBuf)),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ctBuf)),
  };
}

// Decrypts an EncryptedEnvelope using the user's unlocked RSA-OAEP-4096 private key.
export async function decryptMailEnvelope(
  privateKey: CryptoKey,
  env: EncryptedEnvelope
): Promise<DecryptedMailPayload> {
  const rawAesBuf = await crypto.subtle.decrypt(
    { name: "RSA-OAEP" },
    privateKey,
    base64ToBytes(env.wk)
  );
  const aesKey = await crypto.subtle.importKey("raw", rawAesBuf, { name: "AES-GCM" }, false, ["decrypt"]);
  const plainBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(env.iv) },
    aesKey,
    base64ToBytes(env.ct)
  );
  return JSON.parse(new TextDecoder().decode(plainBuf)) as DecryptedMailPayload;
}

// Password-based E2E encryption for Tuta-style external encrypted emails.
export async function encryptMailWithPassword(
  password: string,
  payload: DecryptedMailPayload
): Promise<PasswordEncryptedBlob> {
  const saltBuf = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuf);
  crypto.getRandomValues(salt);
  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  crypto.getRandomValues(iv);
  const key = await deriveWrappingKey(password, salt, 250_000);
  const ctBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(payload))
  );
  return {
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ctBuf)),
  };
}

export async function decryptMailWithPassword(
  password: string,
  blob: PasswordEncryptedBlob
): Promise<DecryptedMailPayload> {
  const key = await deriveWrappingKey(password, base64ToBytes(blob.salt), 250_000);
  const plainBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(blob.iv) },
    key,
    base64ToBytes(blob.ct)
  );
  return JSON.parse(new TextDecoder().decode(plainBuf)) as DecryptedMailPayload;
}
