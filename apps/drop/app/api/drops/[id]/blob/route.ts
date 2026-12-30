import { NextResponse } from "next/server";
import { type DropRow, deleteDrop, getDb, readBlob } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(id)) {
    return NextResponse.json({ error: "Invalid drop ID." }, { status: 400 });
  }

  const db = getDb();
  const now = Math.floor(Date.now() / 1000);
  const row = db
    .prepare(
      "SELECT id, kind, header_json, size_bytes, max_views, views, expires_at FROM drops WHERE id = ?"
    )
    .get(id) as DropRow | undefined;

  if (!row || row.expires_at <= now || (row.max_views > 0 && row.views >= row.max_views)) {
    if (row) deleteDrop(id);
    return NextResponse.json(
      { error: "Drop not found or already burned." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const data = readBlob(id);
  if (!data) {
    deleteDrop(id);
    return NextResponse.json(
      { error: "Encrypted payload missing." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const nextViews = row.views + 1;
  const burned = row.max_views > 0 && nextViews >= row.max_views;
  if (burned) {
    deleteDrop(id);
  } else {
    db.prepare("UPDATE drops SET views = ? WHERE id = ?").run(nextViews, id);
  }

  const body = new Uint8Array(data).buffer;
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Drop-Burned": burned ? "1" : "0",
    },
  });
}
