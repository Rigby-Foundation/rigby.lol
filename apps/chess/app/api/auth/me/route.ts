import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) {
    return NextResponse.json({ authenticated: false, user: null, passkeys: [] });
  }
  const pkRes = await query<{ id: string; device_name: string; created_at: string; last_used_at: string | null }>(
    "SELECT id, device_name, created_at, last_used_at FROM passkeys WHERE user_id = $1 ORDER BY created_at DESC",
    [user.id]
  );
  return NextResponse.json(
    { authenticated: true, user, passkeys: pkRes.rows },
    { headers: { "Cache-Control": "no-store" } }
  );
}
