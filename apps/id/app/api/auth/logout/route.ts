import { NextResponse } from "next/server";
import { buildClearSessionCookie, revokeCurrentSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  await revokeCurrentSession(req);
  return NextResponse.json(
    { ok: true },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": buildClearSessionCookie(req),
      },
    }
  );
}
