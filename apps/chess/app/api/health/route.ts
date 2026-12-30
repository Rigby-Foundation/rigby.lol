import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const r = await query<{ cnt: string }>("SELECT COUNT(*) AS cnt FROM puzzles");
    return NextResponse.json({ ok: true, db: "postgres", puzzles: Number(r.rows[0]?.cnt || 0) });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "DB error" },
      { status: 500 }
    );
  }
}
