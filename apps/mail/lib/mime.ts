import type { MailAttachment } from "./crypto";

export interface ParsedMimeEmail {
  from: string;
  to: string;
  subject: string;
  messageId: string;
  inReplyTo: string;
  text: string;
  html: string;
  attachments: MailAttachment[];
}

function decodeRfc2047(raw: string): string {
  return raw.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, _charset, enc, text) => {
    try {
      if (enc.toUpperCase() === "B") {
        return Buffer.from(text, "base64").toString("utf-8");
      }
      const qp = text.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_m: string, hex: string) =>
        String.fromCharCode(parseInt(hex, 16))
      );
      return Buffer.from(qp, "latin1").toString("utf-8");
    } catch {
      return text;
    }
  });
}

function decodeQuotedPrintable(input: string): Buffer {
  const unfolded = input.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < unfolded.length; i++) {
    if (unfolded[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(unfolded.charCodeAt(i) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

function decodeBody(raw: string, encoding: string): Buffer {
  const enc = encoding.trim().toLowerCase();
  if (enc === "base64") {
    return Buffer.from(raw.replace(/\s+/g, ""), "base64");
  }
  if (enc === "quoted-printable") {
    return decodeQuotedPrintable(raw);
  }
  return Buffer.from(raw, "utf-8");
}

function splitHeadersAndBody(raw: string): { headers: Record<string, string>; body: string } {
  const norm = raw.replace(/\r\n/g, "\n");
  const idx = norm.indexOf("\n\n");
  const headStr = idx >= 0 ? norm.slice(0, idx) : norm;
  const body = idx >= 0 ? norm.slice(idx + 2) : "";

  // Unfold continuation lines
  const lines = headStr.replace(/\n[ \t]+/g, " ").split("\n");
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (!headers[key]) headers[key] = val;
  }
  return { headers, body };
}

function extractParam(headerVal: string, param: string): string {
  const re = new RegExp(`${param}\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^;\\s]+))`, "i");
  const m = headerVal.match(re);
  return (m?.[1] || m?.[2] || m?.[3] || "").trim();
}

export function extractEmailAddress(raw: string): string {
  const angle = raw.match(/<([^>\s]+@[^>\s]+)>/);
  if (angle) return angle[1].trim().toLowerCase();
  const bare = raw.match(/([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/);
  return bare ? bare[1].trim().toLowerCase() : raw.trim().toLowerCase();
}

export function parseRawMimeEmail(raw: string): ParsedMimeEmail {
  const { headers, body } = splitHeadersAndBody(raw);
  const result: ParsedMimeEmail = {
    from: decodeRfc2047(headers["from"] || ""),
    to: decodeRfc2047(headers["to"] || ""),
    subject: decodeRfc2047(headers["subject"] || "(No subject)"),
    messageId: headers["message-id"] || "",
    inReplyTo: headers["in-reply-to"] || "",
    text: "",
    html: "",
    attachments: [],
  };

  let totalAttBytes = 0;

  const parsePart = (partHeaders: Record<string, string>, partBody: string, depth: number) => {
    if (depth > 5) return;
    const ct = partHeaders["content-type"] || "text/plain; charset=utf-8";
    const ctLower = ct.toLowerCase();
    const cte = partHeaders["content-transfer-encoding"] || "7bit";
    const disp = (partHeaders["content-disposition"] || "").toLowerCase();

    if (ctLower.startsWith("multipart/")) {
      const boundary = extractParam(ct, "boundary");
      if (!boundary) return;
      const delim = `--${boundary}`;
      const segments = partBody.split(delim);
      for (let i = 1; i < segments.length; i++) {
        const seg = segments[i];
        if (seg.startsWith("--")) break; // closing boundary
        const trimmed = seg.replace(/^\r?\n/, "");
        const sub = splitHeadersAndBody(trimmed);
        parsePart(sub.headers, sub.body.replace(/\r?\n$/, ""), depth + 1);
      }
      return;
    }

    const decodedBuf = decodeBody(partBody, cte);
    const filename = decodeRfc2047(
      extractParam(partHeaders["content-disposition"] || "", "filename") ||
        extractParam(ct, "name") ||
        ""
    );
    const isAttachment = disp.startsWith("attachment") || (filename !== "" && !ctLower.startsWith("text/"));

    if (isAttachment) {
      if (result.attachments.length < 10 && totalAttBytes + decodedBuf.length <= 10 * 1024 * 1024) {
        totalAttBytes += decodedBuf.length;
        result.attachments.push({
          name: filename || `attachment-${result.attachments.length + 1}`,
          type: ct.split(";")[0].trim() || "application/octet-stream",
          size: decodedBuf.length,
          dataB64: decodedBuf.toString("base64"),
        });
      }
      return;
    }

    if (ctLower.startsWith("text/html")) {
      if (!result.html) result.html = decodedBuf.toString("utf-8");
    } else if (ctLower.startsWith("text/plain")) {
      if (!result.text) result.text = decodedBuf.toString("utf-8");
    }
  };

  parsePart(headers, body, 0);

  if (!result.text && result.html) {
    result.text = result.html
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  return result;
}
