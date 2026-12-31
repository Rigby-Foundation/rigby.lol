import { NextResponse } from "next/server";
import { readAppSessionCookie } from "@rigby/auth/oidc";
import { getDb, getMailboxByOwner, getSessionSecret } from "@/lib/mail-store";

export const dynamic = "force-dynamic";

const VALID_FOLDERS = new Set(["inbox", "sent", "drafts", "archive", "trash"]);

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = readAppSessionCookie(req, "rigby_mail_user", getSessionSecret());
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const mb = getMailboxByOwner(user.sub);
  if (!mb) return NextResponse.json({ error: "No mailbox" }, { status: 404 });

  const { id } = await context.params;
  let body: { isRead?: boolean; isStarred?: boolean; folder?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT id FROM messages WHERE id = ? AND mailbox_id = ?")
    .get(id, mb.id);
  if (!existing) return NextResponse.json({ error: "Message not found" }, { status: 404 });

  if (typeof body.isRead === "boolean") {
    db.prepare("UPDATE messages SET is_read = ? WHERE id = ? AND mailbox_id = ?").run(
      body.isRead ? 1 : 0,
      id,
      mb.id
    );
  }
  if (typeof body.isStarred === "boolean") {
    db.prepare("UPDATE messages SET is_starred = ? WHERE id = ? AND mailbox_id = ?").run(
      body.isStarred ? 1 : 0,
      id,
      mb.id
    );
  }
  if (typeof body.folder === "string" && VALID_FOLDERS.has(body.folder)) {
    db.prepare("UPDATE messages SET folder = ? WHERE id = ? AND mailbox_id = ?").run(
      body.folder,
      id,
      mb.id
    );
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = readAppSessionCookie(req, "rigby_mail_user", getSessionSecret());
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const mb = getMailboxByOwner(user.sub);
  if (!mb) return NextResponse.json({ error: "No mailbox" }, { status: 404 });

  const { id } = await context.params;
  const db = getDb();
  db.prepare("DELETE FROM messages WHERE id = ? AND mailbox_id = ?").run(id, mb.id);
  return NextResponse.json({ ok: true });
}
