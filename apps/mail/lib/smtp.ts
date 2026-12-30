import crypto from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import { ALIAS_DOMAIN } from "./mail-store";

export async function sendMailViaSmtp(
  to: string,
  subject: string,
  textBody: string
): Promise<void> {
  const smtpHost = process.env.SMTP_HOST || "localhost";
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpUser = process.env.SMTP_USER || "";
  const smtpPass = process.env.SMTP_PASS || "";
  const smtpFrom = process.env.SMTP_FROM || `noreply@${ALIAS_DOMAIN}`;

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
      try {
        sock.destroy();
      } catch {
        // ignore
      }
      reject(err);
    };

    const done = () => {
      if (settled) return;
      settled = true;
      try {
        sock.end();
      } catch {
        // ignore
      }
      resolve();
    };

    sock.setTimeout(15_000, () => fail(new Error("SMTP connection timeout")));

    const writeLine = (line: string) => sock.write(`${line}\r\n`);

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
        writeLine(`MAIL FROM:<${smtpFrom}>`);
      } else if (step === "mail_from") {
        if (code !== 250) return fail(new Error(`SMTP MAIL FROM error: ${fullResp}`));
        step = "rcpt_to";
        writeLine(`RCPT TO:<${to}>`);
      } else if (step === "rcpt_to") {
        if (code !== 250 && code !== 251) return fail(new Error(`SMTP RCPT TO error: ${fullResp}`));
        step = "data_cmd";
        writeLine("DATA");
      } else if (step === "data_cmd") {
        if (code !== 354) return fail(new Error(`SMTP DATA error: ${fullResp}`));
        step = "data_body";
        const msgId = `<${crypto.randomBytes(12).toString("hex")}@${ALIAS_DOMAIN}>`;
        const dateHdr = new Date().toUTCString();
        const safeBody = textBody.replace(/^\./gm, "..");
        const raw = [
          `From: Rigby Mail <${smtpFrom}>`,
          `To: <${to}>`,
          `Subject: ${subject}`,
          `Date: ${dateHdr}`,
          `Message-ID: ${msgId}`,
          `MIME-Version: 1.0`,
          `Content-Type: text/plain; charset=utf-8`,
          ``,
          safeBody,
          `.`,
        ].join("\r\n");
        sock.write(`${raw}\r\n`);
      } else if (step === "data_body") {
        if (code !== 250) return fail(new Error(`SMTP send error: ${fullResp}`));
        step = "quit";
        writeLine("QUIT");
        done();
      }
    };

    const attachListeners = (s: net.Socket | tls.TLSSocket) => {
      s.on("error", (err) => fail(err));
      s.on("data", (chunk) => {
        buffer += chunk.toString("utf-8");
        const lines = buffer.split("\r\n");
        buffer = lines.pop() || "";
        let multi: string[] = [];
        for (const line of lines) {
          if (!line) continue;
          multi.push(line);
          if (line.length >= 4 && line[3] === " ") {
            const full = multi.join("\n");
            multi = [];
            onLine(full);
          }
        }
        if (multi.length) {
          buffer = multi.join("\r\n") + (buffer ? "\r\n" + buffer : "");
        }
      });
    };

    attachListeners(sock);
  });
}
