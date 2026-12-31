import { NextResponse } from "next/server";
import { readAppSessionCookie } from "@rigby/auth/oidc";
import { getDb, getMailboxByOwner, getSessionSecret } from "@/lib/mail-store";

export const dynamic = "force-dynamic";

const ALLOWED_FOLDERS = new Set(["inbox", "sent", "drafts", "archive", "trash", "starred", "all"]);

export async function GET(req: Request) {
  const user = readAppSessionCookie(req, "rigby_mail_user", getSessionSecret());
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const mb = getMailboxByOwner(user.sub);
  if (!mb) return NextResponse.json({ error: "No mailbox configured" }, { status: 404 });

  const url = new URL(req.url);
  const folder = (url.searchParams.get("folder") || "inbox").toLowerCase();
  if (!ALLOWED_FOLDERS.has(folder)) {
    return NextResponse.json({ error: "Invalid folder" }, { status: 400 });
  }

  const db = getDb();
  let rows: Record<string, unknown>[];
  if (folder === "starred") {
    rows = db
      .prepare(
        `SELECT * FROM messages WHERE mailbox_id = ? AND is_starred = 1 AND folder != 'trash' ORDER BY created_at DESC LIMIT 200`
      )
      .all(mb.id) as Record<string, unknown>[];
  } else if (folder === "all") {
    rows = db
      .prepare(
        `SELECT * FROM messages WHERE mailbox_id = ? AND folder != 'trash' ORDER BY created_at DESC LIMIT 250`
      )
      .all(mb.id) as Record<string, unknown>[];
  } else {
    rows = db
      .prepare(
        `SELECT * FROM messages WHERE mailbox_id = ? AND folder = ? ORDER BY created_at DESC LIMIT 200`
      )
      .all(mb.id, folder) as Record<string, unknown>[];
  }

  const countRows = db
    .prepare(
      `SELECT folder, COUNT(*) AS total, SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) AS unread
       FROM messages WHERE mailbox_id = ? GROUP BY folder`
    )
    .all(mb.id) as { folder: string; total: number; unread: number }[];

  const counts: Record<string, { total: number; unread: number }> = {
    inbox: { total: 0, unread: 0 },
    sent: { total: 0, unread: 0 },
    drafts: { total: 0, unread: 0 },
    archive: { total: 0, unread: 0 },
    trash: { total: 0, unread: 0 },
  };
  for (const r of countRows) {
    counts[r.folder] = { total: Number(r.total || 0), unread: Number(r.unread || 0) };
  }
  const starredCnt = (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM messages WHERE mailbox_id = ? AND is_starred = 1 AND folder != 'trash'`
      )
      .get(mb.id) as { c: number }
  ).c;

  return NextResponse.json(
    {
      mailbox: mb.address,
      counts: { ...counts, starred: { total: Number(starredCnt || 0), unread: 0 } },
      messages: rows.map((m) => ({
        id: m.id,
        folder: m.folder,
        from: m.from_addr,
        to: m.to_addr,
        messageIdHdr: m.message_id_hdr,
        inReplyTo: m.in_reply_to,
        wk: m.wrapped_key,
        iv: m.iv,
        ct: m.ciphertext,
        isRead: Boolean(m.is_read),
        isStarred: Boolean(m.is_starred),
        isE2E: Boolean(m.is_e2e),
        hasAttachments: Boolean(m.has_attachments),
        sizeBytes: Number(m.size_bytes || 0),
        createdAt: Number(m.created_at),
      })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
