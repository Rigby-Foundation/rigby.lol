import { NextResponse } from "next/server";
import { buildClearSessionCookieHeader, isRequestSecure } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return NextResponse.json(
    { ok: true },
    {
      headers: {
        "Set-Cookie": buildClearSessionCookieHeader(isRequestSecure(req)),
        "Cache-Control": "no-store",
      },
    }
  );
}
