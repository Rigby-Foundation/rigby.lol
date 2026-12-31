import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  getDb,
  getInboundSecret,
  getMailboxByAddress,
} from "@/lib/mail-store";
import { extractEmailAddress, parseRawMimeEmail } from "@/lib/mime";
import { serverEncryptForPublicKey } from "@/lib/server-crypto";

export const dynamic = "force-dynamic";

// Internal Postfix pipe webhook: receives raw RFC 5322 email for @rigby.lol mailboxes,
// immediately zero-access encrypts Subject + Body + Attachments to the recipient's
// RSA-OAEP-4096 public key, and writes ONLY ciphertext to disk.
export async function POST(req: Request) {
  const secret = req.headers.get("x-inbound-secret") || "";
  const expected = getInboundSecret();
  const a = Buffer.from(secret);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rcptHeader = (req.headers.get("x-envelope-to") || "").trim().toLowerCase();
  const senderHeader = (req.headers.get("x-envelope-from") || "").trim().toLowerCase();
  const rawMime = await req.text();
  if (!rawMime || rawMime.length > 20 * 1024 * 1024) {
    return NextResponse.json({ error: "Empty or oversized message" }, { status: 400 });
  }

  const parsed = parseRawMimeEmail(rawMime);
  const recipient = extractEmailAddress(rcptHeader || parsed.to);
  const fromAddr = extractEmailAddress(parsed.from || senderHeader) || senderHeader || "unknown@external";

  const mb = getMailboxByAddress(recipient);
  if (!mb) {
    return NextResponse.json({ error: "Unknown mailbox" }, { status: 404 });
  }

  const env = serverEncryptForPublicKey(mb.public_key_spki, {
    subject: parsed.subject || "(No subject)",
    text: parsed.text || "",
    html: parsed.html || undefined,
    attachments: parsed.attachments.length > 0 ? parsed.attachments : undefined,
    replyTo: parsed.from || fromAddr,
  });

  const db = getDb();
  const id = crypto.randomBytes(12).toString("base64url");
  const now = Math.floor(Date.now() / 1000);

  db.prepare(
    `INSERT INTO messages (
      id, mailbox_id, folder, from_addr, to_addr, message_id_hdr, in_reply_to,
      wrapped_key, iv, ciphertext, is_read, is_starred, is_e2e, has_attachments, size_bytes, created_at
    ) VALUES (?, ?, 'inbox', ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?)`
  ).run(
    id,
    mb.id,
    fromAddr,
    mb.address,
    parsed.messageId || "",
    parsed.inReplyTo || "",
    env.wk,
    env.iv,
    env.ct,
    parsed.attachments.length > 0 ? 1 : 0,
    env.ct.length,
    now
  );

  return NextResponse.json({ ok: true, id, mailbox: mb.address });
}
