import crypto from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import { ALIAS_DOMAIN } from "./mail-store";
import type { MailAttachment } from "./crypto";

export interface OutgoingSmtpMessage {
  fromAddress?: string;
  fromName?: string;
  to: string;
  subject: string;
  textBody: string;
  htmlBody?: string;
  inReplyTo?: string;
  attachments?: MailAttachment[];
}

function encodeHeaderUtf8(val: string): string {
  if (/^[\x20-\x7E]*$/.test(val)) return val;
  return `=?UTF-8?B?${Buffer.from(val, "utf-8").toString("base64")}?=`;
}

function foldBase64(b64: string): string {
  return b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();
}

export async function sendMailViaSmtp(
  toOrMsg: string | OutgoingSmtpMessage,
  subjectArg?: string,
  textBodyArg?: string
): Promise<string> {
  const msg: OutgoingSmtpMessage =
    typeof toOrMsg === "string"
      ? { to: toOrMsg, subject: subjectArg || "", textBody: textBodyArg || "" }
      : toOrMsg;

  const smtpHost = process.env.SMTP_HOST || "localhost";
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpUser = process.env.SMTP_USER || "";
  const smtpPass = process.env.SMTP_PASS || "";
  const defaultFrom = process.env.SMTP_FROM || `noreply@${ALIAS_DOMAIN}`;
  const envelopeFrom = (msg.fromAddress || defaultFrom).trim().toLowerCase();
  const displayFrom = msg.fromName
    ? `${encodeHeaderUtf8(msg.fromName)} <${envelopeFrom}>`
    : `<${envelopeFrom}>`;
  const messageId = `<${crypto.randomBytes(12).toString("hex")}@${ALIAS_DOMAIN}>`;

  if (!smtpUser || !smtpPass) {
    throw new Error("SMTP credentials are not configured.");
  }

  return new Promise((resolve, reject) => {
    let sock: net.Socket | tls.TLSSocket = net.createConnection({
      host: smtpHost,
      port: smtpPort,
    });
    let buffer = "";
    let step = "greet";
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch { /* ignore */ }
      reject(err);
    };

    const done = () => {
      if (settled) return;
      settled = true;
      try { sock.end(); } catch { /* ignore */ }
      resolve(messageId);
    };

    sock.setTimeout(20_000, () => fail(new Error("SMTP connection timeout")));

    const writeLine = (line: string) => sock.write(`${line}\r\n`);

    const buildMimePayload = (): string => {
      const headers = [
        `From: ${displayFrom}`,
        `To: <${msg.to}>`,
        `Subject: ${encodeHeaderUtf8(msg.subject)}`,
        `Date: ${new Date().toUTCString()}`,
        `Message-ID: ${messageId}`,
        `MIME-Version: 1.0`,
      ];
      if (msg.inReplyTo) {
        headers.push(`In-Reply-To: ${msg.inReplyTo}`);
        headers.push(`References: ${msg.inReplyTo}`);
      }

      const hasAtt = Boolean(msg.attachments && msg.attachments.length > 0);
      const hasHtml = Boolean(msg.htmlBody);

      if (!hasAtt && !hasHtml) {
        headers.push(`Content-Type: text/plain; charset=UTF-8`);
        headers.push(`Content-Transfer-Encoding: base64`);
        return `${headers.join("\r\n")}\r\n\r\n${foldBase64(Buffer.from(msg.textBody, "utf-8").toString("base64"))}`;
      }

      const mixedBoundary = `rigby_mix_${crypto.randomBytes(8).toString("hex")}`;
      const altBoundary = `rigby_alt_${crypto.randomBytes(8).toString("hex")}`;

      const buildAltBlock = () => {
        if (!hasHtml) {
          return [
            `Content-Type: text/plain; charset=UTF-8`,
            `Content-Transfer-Encoding: base64`,
            ``,
            foldBase64(Buffer.from(msg.textBody, "utf-8").toString("base64")),
          ].join("\r\n");
        }
        return [
          `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
          ``,
          `--${altBoundary}`,
          `Content-Type: text/plain; charset=UTF-8`,
          `Content-Transfer-Encoding: base64`,
          ``,
          foldBase64(Buffer.from(msg.textBody, "utf-8").toString("base64")),
          `--${altBoundary}`,
          `Content-Type: text/html; charset=UTF-8`,
          `Content-Transfer-Encoding: base64`,
          ``,
          foldBase64(Buffer.from(msg.htmlBody!, "utf-8").toString("base64")),
          `--${altBoundary}--`,
        ].join("\r\n");
      };

      if (!hasAtt) {
        return `${headers.join("\r\n")}\r\n${buildAltBlock()}`;
      }

      headers.push(`Content-Type: multipart/mixed; boundary="${mixedBoundary}"`);
      const parts = [
        `${headers.join("\r\n")}\r\n\r\n--${mixedBoundary}\r\n${buildAltBlock()}`,
      ];
      for (const att of msg.attachments!) {
        const safeName = att.name.replace(/["\r\n\\]/g, "_");
        const safeType = att.type || "application/octet-stream";
        parts.push(
          [
            `--${mixedBoundary}`,
            `Content-Type: ${safeType}; name="${safeName}"`,
            `Content-Disposition: attachment; filename="${safeName}"`,
            `Content-Transfer-Encoding: base64`,
            ``,
            foldBase64(att.dataB64),
          ].join("\r\n")
        );
      }
      parts.push(`--${mixedBoundary}--`);
      return parts.join("\r\n");
    };

    const onLine = (fullResp: string) => {
      const code = Number(fullResp.slice(0, 3));
      if (step === "greet") {
        if (code !== 220) return fail(new Error(`SMTP greet error: ${fullResp}`));
        step = "ehlo1";
        writeLine(`EHLO mail.${ALIAS_DOMAIN}`);
      } else if (step === "ehlo1") {
        if (code !== 250) return fail(new Error(`SMTP EHLO error: ${fullResp}`));
        if (smtpPort === 587 && fullResp.includes("STARTTLS")) {
          step = "starttls";
          writeLine("STARTTLS");
        } else {
          step = "auth";
          writeLine("AUTH LOGIN");
        }
      } else if (step === "starttls") {
        if (code !== 220) return fail(new Error(`SMTP STARTTLS error: ${fullResp}`));
        const upgraded = tls.connect({
          socket: sock as net.Socket,
          servername: smtpHost,
          rejectUnauthorized: false,
        });
        sock = upgraded;
        buffer = "";
        attachListeners(upgraded);
        upgraded.once("secureConnect", () => {
          step = "ehlo2";
          writeLine(`EHLO mail.${ALIAS_DOMAIN}`);
        });
      } else if (step === "ehlo2") {
        if (code !== 250) return fail(new Error(`SMTP EHLO2 error: ${fullResp}`));
        step = "auth";
        writeLine("AUTH LOGIN");
      } else if (step === "auth") {
        if (code !== 334) return fail(new Error(`SMTP AUTH error: ${fullResp}`));
        step = "auth_user";
        writeLine(Buffer.from(smtpUser).toString("base64"));
      } else if (step === "auth_user") {
        if (code !== 334) return fail(new Error(`SMTP USER error: ${fullResp}`));
        step = "auth_pass";
        writeLine(Buffer.from(smtpPass).toString("base64"));
      } else if (step === "auth_pass") {
        if (code !== 235) return fail(new Error(`SMTP AUTH failed: ${fullResp}`));
        step = "mail_from";
        writeLine(`MAIL FROM:<${envelopeFrom}>`);
      } else if (step === "mail_from") {
        if (code !== 250) return fail(new Error(`SMTP MAIL FROM error: ${fullResp}`));
        step = "rcpt_to";
        writeLine(`RCPT TO:<${msg.to}>`);
      } else if (step === "rcpt_to") {
        if (code !== 250 && code !== 251) return fail(new Error(`SMTP RCPT TO error: ${fullResp}`));
        step = "data_cmd";
        writeLine("DATA");
      } else if (step === "data_cmd") {
        if (code !== 354) return fail(new Error(`SMTP DATA error: ${fullResp}`));
        step = "data_body";
        const body = buildMimePayload().replace(/^\./gm, "..");
        sock.write(`${body}\r\n.\r\n`);
      } else if (step === "data_body") {
        if (code !== 250) return fail(new Error(`SMTP send failed: ${fullResp}`));
        step = "quit";
        writeLine("QUIT");
        done();
      }
    };

    let multiBuf = "";
    const attachListeners = (s: net.Socket | tls.TLSSocket) => {
      s.on("data", (chunk: Buffer) => {
        buffer += chunk.toString("utf-8");
        let idx: number;
        while ((idx = buffer.indexOf("\r\n")) !== -1) {
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          multiBuf += (multiBuf ? "\n" : "") + line;
          if (line.length >= 4 && line[3] === " ") {
            const full = multiBuf;
            multiBuf = "";
            onLine(full);
          }
        }
      });
      s.on("error", (err) => fail(err));
      s.on("close", () => {
        if (!settled) fail(new Error("SMTP connection closed unexpectedly"));
      });
    };

    attachListeners(sock);
  });
}
