import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { readAppSessionCookie } from "@rigby/auth/oidc";
import {
  ALIAS_DOMAIN,
  getDb,
  getMailboxByOwner,
  getSessionSecret,
  RESERVED_LOCALS,
  syncMailboxesMap,
} from "@/lib/mail-store";
import { serverEncryptForPublicKey } from "@/lib/server-crypto";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = readAppSessionCookie(req, "rigby_mail_user", getSessionSecret());
  if (!user) {
    return NextResponse.json({ error: "Sign in with RigbyID first." }, { status: 401 });
  }

  if (getMailboxByOwner(user.sub)) {
    return NextResponse.json({ error: "Mailbox already exists for this account." }, { status: 409 });
  }

  let body: {
    localPart?: string;
    displayName?: string;
    publicKeySpki?: string;
    encryptedPrivateKey?: string;
    keySalt?: string;
    keyIv?: string;
    recoveryEncryptedPrivateKey?: string;
    recoverySalt?: string;
    recoveryIv?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const local = (body.localPart || user.username || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/.test(local) || local.includes("..")) {
    return NextResponse.json(
      { error: "Address must be 3–32 characters (letters, digits, dots, underscores, hyphens)." },
      { status: 400 }
    );
  }
  if (RESERVED_LOCALS.has(local) && user.role !== "admin") {
    return NextResponse.json({ error: "That address is reserved." }, { status: 400 });
  }

  if (
    !body.publicKeySpki ||
    !body.encryptedPrivateKey ||
    !body.keySalt ||
    !body.keyIv ||
    !body.recoveryEncryptedPrivateKey ||
    !body.recoverySalt ||
    !body.recoveryIv
  ) {
    return NextResponse.json({ error: "Missing encrypted vault keys." }, { status: 400 });
  }

  const db = getDb();
  const address = `${local}@${ALIAS_DOMAIN}`;

  // Ensure address does not collide with an existing mailbox or active forwarding alias
  const existingMb = db.prepare("SELECT id FROM mailboxes WHERE address = ?").get(address);
  if (existingMb) {
    return NextResponse.json({ error: `${address} is already taken.` }, { status: 409 });
  }
  const existingAlias = db
    .prepare("SELECT id FROM aliases WHERE address = ? AND deleted_at IS NULL")
    .get(address);
  if (existingAlias) {
    return NextResponse.json(
      { error: `${address} is currently in use as a forwarding alias.` },
      { status: 409 }
    );
  }

  const id = crypto.randomBytes(12).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const displayName = (body.displayName || user.name || local).trim().slice(0, 64);

  db.prepare(
    `INSERT INTO mailboxes (
      id, owner_sub, local_part, address, display_name,
      public_key_spki, encrypted_private_key, key_salt, key_iv,
      recovery_encrypted_private_key, recovery_salt, recovery_iv, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    user.sub,
    local,
    address,
    displayName,
    body.publicKeySpki,
    body.encryptedPrivateKey,
    body.keySalt,
    body.keyIv,
    body.recoveryEncryptedPrivateKey,
    body.recoverySalt,
    body.recoveryIv,
    now
  );

  // Immediately publish mailbox to Postfix virtual_mailbox_maps!
  syncMailboxesMap();

  // Drop a zero-access encrypted Welcome email into their new Inbox
  try {
    const welcomeEnv = serverEncryptForPublicKey(body.publicKeySpki, {
      subject: `Welcome to Rigby Mail (${address})`,
      text: [
        `Hi ${displayName},`,
        ``,
        `Your zero-access encrypted mailbox ${address} is live and ready to receive real email from anywhere on the internet.`,
        ``,
        `How your encryption works:`,
        `• Every incoming email is immediately encrypted to your RSA-OAEP-4096 public key before hitting disk (subject, body, and attachments).`,
        `• Emails sent to other @${ALIAS_DOMAIN} users are encrypted end-to-end directly in your browser — the server never sees plaintext.`,
        `• For external recipients (Gmail, etc.), you can send standard DKIM-signed email OR toggle "Password E2E" to send a Tuta-style encrypted link.`,
        ``,
        `Keep your Vault Password & Recovery Code somewhere safe — we cannot reset your vault password or read your messages.`,
        ``,
        `— Rigby Foundation`,
      ].join("\n"),
    });
    const msgId = crypto.randomBytes(12).toString("base64url");
    db.prepare(
      `INSERT INTO messages (
        id, mailbox_id, folder, from_addr, to_addr, message_id_hdr, in_reply_to,
        wrapped_key, iv, ciphertext, is_read, is_starred, is_e2e, has_attachments, size_bytes, created_at
      ) VALUES (?, ?, 'inbox', ?, ?, ?, '', ?, ?, ?, 0, 1, 1, 0, ?, ?)`
    ).run(
      msgId,
      id,
      `welcome@${ALIAS_DOMAIN}`,
      address,
      `<welcome-${msgId}@${ALIAS_DOMAIN}>`,
      welcomeEnv.wk,
      welcomeEnv.iv,
      welcomeEnv.ct,
      welcomeEnv.ct.length,
      now
    );
  } catch {
    // non-fatal
  }

  return NextResponse.json({ ok: true, id, address, displayName }, { status: 201 });
}
