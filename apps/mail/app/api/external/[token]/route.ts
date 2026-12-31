import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { ALIAS_DOMAIN, getDb } from "@/lib/mail-store";
import type { EncryptedEnvelope } from "@/lib/crypto";

export const dynamic = "force-dynamic";

interface ExternalRow {
  token: string;
  sender_mailbox_id: string;
  sender_address: string;
  sender_name: string;
  sender_public_key: string;
  recipient_email: string;
  password_hint: string;
  salt: string;
  iv: string;
  ciphertext: string;
  expires_at: number;
  created_at: number;
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM external_messages WHERE token = ?")
    .get(token) as ExternalRow | undefined;

  if (!row || row.expires_at < Math.floor(Date.now() / 1000)) {
    return NextResponse.json({ error: "Encrypted message not found or expired." }, { status: 404 });
  }

  return NextResponse.json(
    {
      token: row.token,
      senderAddress: row.sender_address,
      senderName: row.sender_name,
      senderPublicKey: row.sender_public_key,
      recipientEmail: row.recipient_email,
      passwordHint: row.password_hint,
      salt: row.salt,
      iv: row.iv,
      ct: row.ciphertext,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

// External recipient replies E2E-encrypted right in their browser using the sender's RSA-OAEP public key!
export async function POST(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM external_messages WHERE token = ?")
    .get(token) as ExternalRow | undefined;

  if (!row || row.expires_at < Math.floor(Date.now() / 1000)) {
    return NextResponse.json({ error: "Message expired." }, { status: 404 });
  }

  let body: { envelope?: EncryptedEnvelope; hasAttachments?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!body.envelope?.wk || !body.envelope?.iv || !body.envelope?.ct) {
    return NextResponse.json({ error: "Missing encrypted reply envelope." }, { status: 400 });
  }

  const id = crypto.randomBytes(12).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  db.prepare(
    `INSERT INTO messages (
      id, mailbox_id, folder, from_addr, to_addr, message_id_hdr, in_reply_to,
      wrapped_key, iv, ciphertext, is_read, is_starred, is_e2e, has_attachments, size_bytes, created_at
    ) VALUES (?, ?, 'inbox', ?, ?, ?, '', ?, ?, ?, 0, 0, 1, ?, ?, ?)`
  ).run(
    id,
    row.sender_mailbox_id,
    row.recipient_email,
    row.sender_address,
    `<ext-reply-${id}@${ALIAS_DOMAIN}>`,
    body.envelope.wk,
    body.envelope.iv,
    body.envelope.ct,
    body.hasAttachments ? 1 : 0,
    body.envelope.ct.length,
    now
  );

  return NextResponse.json({ ok: true, id });
}
