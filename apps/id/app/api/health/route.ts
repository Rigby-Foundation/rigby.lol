import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [clients, keys] = await Promise.all([
      query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM oauth_clients`),
      query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM signing_keys WHERE active = TRUE`),
    ]);
    return NextResponse.json(
      {
        ok: true,
        db: "postgres",
        clients: Number(clients.rows[0]?.cnt || 0),
        signingKeys: Number(keys.rows[0]?.cnt || 0),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "DB error" },
      { status: 500 }
    );
  }
}
