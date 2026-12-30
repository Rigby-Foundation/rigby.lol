import { NextResponse } from "next/server";
import { type DropRow, deleteDrop, getDb } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(id)) {
    return NextResponse.json({ error: "Invalid drop ID." }, { status: 400 });
  }

  const db = getDb();
  const now = Math.floor(Date.now() / 1000);
  const row = db
    .prepare(
      "SELECT id, kind, header_json, size_bytes, max_views, views, created_at, expires_at FROM drops WHERE id = ?"
    )
    .get(id) as DropRow | undefined;

  if (!row || row.expires_at <= now || (row.max_views > 0 && row.views >= row.max_views)) {
    if (row) deleteDrop(id);
    return NextResponse.json(
      { error: "Drop not found or expired." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    {
      id: row.id,
      kind: row.kind,
      header: JSON.parse(row.header_json),
      sizeBytes: row.size_bytes,
      maxViews: row.max_views,
      views: row.views,
      remainingViews: row.max_views > 0 ? Math.max(0, row.max_views - row.views) : null,
      expiresAt: row.expires_at,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
