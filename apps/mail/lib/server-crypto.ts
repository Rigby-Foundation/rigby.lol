import crypto from "node:crypto";
import type { DecryptedMailPayload, EncryptedEnvelope } from "./crypto";

// Server-side zero-access encryption: encrypts incoming external SMTP emails
// immediately upon arrival using the recipient's RSA-OAEP-4096 public key so
// zero plaintext is ever written to disk.
export function serverEncryptForPublicKey(
  publicKeySpkiB64: string,
  payload: DecryptedMailPayload
): EncryptedEnvelope {
  const der = Buffer.from(publicKeySpkiB64, "base64");
  const pubKey = crypto.createPublicKey({ key: der, format: "der", type: "spki" });

  const aesKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv("aes-256-gcm", aesKey, iv);
  const plain = Buffer.from(JSON.stringify(payload), "utf-8");
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  // WebCrypto AES-GCM expects ciphertext || 16-byte authTag
  const ctWithTag = Buffer.concat([enc, tag]);

  const wrappedKey = crypto.publicEncrypt(
    {
      key: pubKey,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    aesKey
  );

  return {
    wk: wrappedKey.toString("base64"),
    iv: iv.toString("base64"),
    ct: ctWithTag.toString("base64"),
  };
}
