import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const res = await query<{
    id: string;
    event: string;
    detail: string;
    ip_address: string;
    created_at: string;
  }>(
    `SELECT id, event, detail, ip_address, created_at
     FROM audit_logs
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT 40`,
    [sess.user.id]
  );

  return NextResponse.json({ logs: res.rows }, { headers: { "Cache-Control": "no-store" } });
}
