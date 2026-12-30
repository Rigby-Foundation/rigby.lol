import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sess = await getSession(req);
  if (!sess) {
    return NextResponse.json(
      { authenticated: false, user: null, passkeys: [] },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const pkRes = await query<{
    id: string;
    device_name: string;
    created_at: string;
    last_used_at: string | null;
  }>(
    `SELECT id, device_name, created_at, last_used_at
     FROM passkeys WHERE user_id = $1 ORDER BY created_at DESC`,
    [sess.user.id]
  );

  return NextResponse.json(
    {
      authenticated: true,
      sessionId: sess.sessionId,
      user: sess.user,
      passkeys: pkRes.rows,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
