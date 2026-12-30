import { NextResponse } from "next/server";
import { getDb, syncPostfixMap, verifySession } from "@/lib/mail-store";

export const dynamic = "force-dynamic";

interface AliasRow {
  id: number;
  enabled: number;
  note: string;
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const email = verifySession(req);
  if (!email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: rawId } = await context.params;
  if (!/^\d+$/.test(rawId)) {
    return NextResponse.json({ error: "Invalid alias ID." }, { status: 400 });
  }
  const id = Number(rawId);

  const body = (await req.json().catch(() => ({}))) as { enabled?: boolean; note?: string };
  const db = getDb();

  const existing = db
    .prepare("SELECT id, enabled, note FROM aliases WHERE id = ? AND target_email = ? AND deleted_at IS NULL")
    .get(id, email) as AliasRow | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Alias not found." }, { status: 404 });
  }

  const nextEnabled = typeof body.enabled === "boolean" ? (body.enabled ? 1 : 0) : existing.enabled;
  const nextNote = typeof body.note === "string" ? body.note.trim().slice(0, 120) : existing.note;

  db.prepare("UPDATE aliases SET enabled = ?, note = ? WHERE id = ?").run(nextEnabled, nextNote, id);
  syncPostfixMap();

  return NextResponse.json(
    { ok: true, enabled: nextEnabled, note: nextNote },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  const email = verifySession(req);
  if (!email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: rawId } = await context.params;
  if (!/^\d+$/.test(rawId)) {
    return NextResponse.json({ error: "Invalid alias ID." }, { status: 400 });
  }
  const id = Number(rawId);

  const db = getDb();
  const now = Math.floor(Date.now() / 1000);
  const info = db
    .prepare(
      "UPDATE aliases SET enabled = 0, deleted_at = ? WHERE id = ? AND target_email = ? AND deleted_at IS NULL"
    )
    .run(now, id, email);

  if (info.changes === 0) {
    return NextResponse.json({ error: "Alias not found." }, { status: 404 });
  }

  syncPostfixMap();
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
