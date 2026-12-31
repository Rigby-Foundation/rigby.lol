import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getRequestOrigin, readAppSessionCookie } from "@rigby/auth/oidc";
import {
  ALIAS_DOMAIN,
  getDb,
  getMailboxByAddress,
  getMailboxByOwner,
  getSessionSecret,
} from "@/lib/mail-store";
import { sendMailViaSmtp } from "@/lib/smtp";
import type { EncryptedEnvelope, MailAttachment, PasswordEncryptedBlob } from "@/lib/crypto";

export const dynamic = "force-dynamic";

interface SendBody {
  mode: "internal-e2e" | "external-plain" | "external-e2e" | "draft";
  to: string;
  inReplyTo?: string;
  hasAttachments?: boolean;
  senderEnvelope: EncryptedEnvelope;
  recipientEnvelope?: EncryptedEnvelope; // for internal-e2e
  plain?: {
    subject: string;
    text: string;
    attachments?: MailAttachment[];
  }; // for external-plain
  externalBlob?: PasswordEncryptedBlob; // for external-e2e
  passwordHint?: string;
}

export async function POST(req: Request) {
  const user = readAppSessionCookie(req, "rigby_mail_user", getSessionSecret());
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const senderMb = getMailboxByOwner(user.sub);
  if (!senderMb) return NextResponse.json({ error: "Set up your mailbox first." }, { status: 400 });

  let body: SendBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const to = (body.to || "").trim().toLowerCase();
  if (!body.senderEnvelope?.wk || !body.senderEnvelope?.iv || !body.senderEnvelope?.ct) {
    return NextResponse.json({ error: "Missing encrypted Sent copy." }, { status: 400 });
  }

  const db = getDb();
  const now = Math.floor(Date.now() / 1000);
  const sentId = crypto.randomBytes(12).toString("base64url");
  const msgHdrId = `<${crypto.randomBytes(12).toString("hex")}@${ALIAS_DOMAIN}>`;
  const hasAtt = body.hasAttachments ? 1 : 0;

  // 1. Save encrypted draft
  if (body.mode === "draft") {
    db.prepare(
      `INSERT INTO messages (
        id, mailbox_id, folder, from_addr, to_addr, message_id_hdr, in_reply_to,
        wrapped_key, iv, ciphertext, is_read, is_starred, is_e2e, has_attachments, size_bytes, created_at
      ) VALUES (?, ?, 'drafts', ?, ?, ?, ?, ?, ?, ?, 1, 0, 1, ?, ?, ?)`
    ).run(
      sentId,
      senderMb.id,
      senderMb.address,
      to || "(draft)",
      msgHdrId,
      body.inReplyTo || "",
      body.senderEnvelope.wk,
      body.senderEnvelope.iv,
      body.senderEnvelope.ct,
      hasAtt,
      body.senderEnvelope.ct.length,
      now
    );
    return NextResponse.json({ ok: true, id: sentId, mode: "draft" });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) {
    return NextResponse.json({ error: "Enter a valid recipient email address." }, { status: 400 });
  }

  // 2. Internal @rigby.lol -> @rigby.lol (TRUE End-to-End Encrypted!)
  if (body.mode === "internal-e2e") {
    const rcptMb = getMailboxByAddress(to);
    if (!rcptMb) {
      return NextResponse.json({ error: `No Rigby Mail mailbox found for ${to}.` }, { status: 404 });
    }
    if (!body.recipientEnvelope?.wk || !body.recipientEnvelope?.iv || !body.recipientEnvelope?.ct) {
      return NextResponse.json({ error: "Missing recipient E2E envelope." }, { status: 400 });
    }

    const inboxId = crypto.randomBytes(12).toString("base64url");
    db.prepare(
      `INSERT INTO messages (
        id, mailbox_id, folder, from_addr, to_addr, message_id_hdr, in_reply_to,
        wrapped_key, iv, ciphertext, is_read, is_starred, is_e2e, has_attachments, size_bytes, created_at
      ) VALUES (?, ?, 'inbox', ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?, ?)`
    ).run(
      inboxId,
      rcptMb.id,
      senderMb.address,
      rcptMb.address,
      msgHdrId,
      body.inReplyTo || "",
      body.recipientEnvelope.wk,
      body.recipientEnvelope.iv,
      body.recipientEnvelope.ct,
      hasAtt,
      body.recipientEnvelope.ct.length,
      now
    );

    db.prepare(
      `INSERT INTO messages (
        id, mailbox_id, folder, from_addr, to_addr, message_id_hdr, in_reply_to,
        wrapped_key, iv, ciphertext, is_read, is_starred, is_e2e, has_attachments, size_bytes, created_at
      ) VALUES (?, ?, 'sent', ?, ?, ?, ?, ?, ?, ?, 1, 0, 1, ?, ?, ?)`
    ).run(
      sentId,
      senderMb.id,
      senderMb.address,
      rcptMb.address,
      msgHdrId,
      body.inReplyTo || "",
      body.senderEnvelope.wk,
      body.senderEnvelope.iv,
      body.senderEnvelope.ct,
      hasAtt,
      body.senderEnvelope.ct.length,
      now
    );

    return NextResponse.json({ ok: true, id: sentId, mode: "internal-e2e" });
  }

  // 3. External Password-Encrypted Email (Tuta-style encrypted web portal!)
  if (body.mode === "external-e2e") {
    if (!body.externalBlob?.salt || !body.externalBlob?.iv || !body.externalBlob?.ct) {
      return NextResponse.json({ error: "Missing encrypted external payload." }, { status: 400 });
    }
    const token = crypto.randomBytes(16).toString("base64url");
    const expiresAt = now + 30 * 86400; // 30 days
    const hint = (body.passwordHint || "").trim().slice(0, 120);
    const origin = getRequestOrigin(req);
    const link = `${origin}/m/${token}`;

    db.prepare(
      `INSERT INTO external_messages (
        token, sender_mailbox_id, sender_address, sender_name, sender_public_key,
        recipient_email, password_hint, salt, iv, ciphertext, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      token,
      senderMb.id,
      senderMb.address,
      senderMb.display_name,
      senderMb.public_key_spki,
      to,
      hint,
      body.externalBlob.salt,
      body.externalBlob.iv,
      body.externalBlob.ct,
      expiresAt,
      now
    );

    try {
      await sendMailViaSmtp({
        fromAddress: senderMb.address,
        fromName: senderMb.display_name || senderMb.local_part,
        to,
        subject: `Confidential encrypted message from ${senderMb.display_name || senderMb.address}`,
        textBody: [
          `${senderMb.display_name || senderMb.address} (${senderMb.address}) sent you an end-to-end encrypted email via Rigby Mail.`,
          ``,
          `Open & decrypt in your browser (expires in 30 days):`,
          link,
          hint ? `\nPassword hint: ${hint}` : "",
          ``,
          `Only you and the sender know the shared password — Rigby Mail cannot read this message.`,
        ].join("\n"),
        inReplyTo: body.inReplyTo,
      });
    } catch (err) {
      db.prepare("DELETE FROM external_messages WHERE token = ?").run(token);
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "SMTP delivery failed." },
        { status: 502 }
      );
    }

    db.prepare(
      `INSERT INTO messages (
        id, mailbox_id, folder, from_addr, to_addr, message_id_hdr, in_reply_to,
        wrapped_key, iv, ciphertext, is_read, is_starred, is_e2e, has_attachments, size_bytes, created_at
      ) VALUES (?, ?, 'sent', ?, ?, ?, ?, ?, ?, ?, 1, 0, 1, ?, ?, ?)`
    ).run(
      sentId,
      senderMb.id,
      senderMb.address,
      to,
      msgHdrId,
      body.inReplyTo || "",
      body.senderEnvelope.wk,
      body.senderEnvelope.iv,
      body.senderEnvelope.ct,
      hasAtt,
      body.senderEnvelope.ct.length,
      now
    );

    return NextResponse.json({ ok: true, id: sentId, mode: "external-e2e", link });
  }

  // 4. External Standard Email (sent via Postfix DKIM/SPF, Sent copy encrypted to sender)
  if (!body.plain || typeof body.plain.subject !== "string" || typeof body.plain.text !== "string") {
    return NextResponse.json({ error: "Missing email subject or body." }, { status: 400 });
  }
  try {
    const sentHdr = await sendMailViaSmtp({
      fromAddress: senderMb.address,
      fromName: senderMb.display_name || senderMb.local_part,
      to,
      subject: body.plain.subject,
      textBody: body.plain.text,
      inReplyTo: body.inReplyTo,
      attachments: body.plain.attachments,
    });

    db.prepare(
      `INSERT INTO messages (
        id, mailbox_id, folder, from_addr, to_addr, message_id_hdr, in_reply_to,
        wrapped_key, iv, ciphertext, is_read, is_starred, is_e2e, has_attachments, size_bytes, created_at
      ) VALUES (?, ?, 'sent', ?, ?, ?, ?, ?, ?, ?, 1, 0, 0, ?, ?, ?)`
    ).run(
      sentId,
      senderMb.id,
      senderMb.address,
      to,
      sentHdr,
      body.inReplyTo || "",
      body.senderEnvelope.wk,
      body.senderEnvelope.iv,
      body.senderEnvelope.ct,
      hasAtt,
      body.senderEnvelope.ct.length,
      now
    );

    return NextResponse.json({ ok: true, id: sentId, mode: "external-plain" });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to send email via SMTP." },
      { status: 502 }
    );
  }
}
