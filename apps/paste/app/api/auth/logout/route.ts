import { NextResponse } from "next/server";
import { clearCookieHeader, isRequestSecure } from "@rigby/auth/oidc";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const secure = isRequestSecure(req);
  return NextResponse.json(
    { ok: true },
    {
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": clearCookieHeader("rigby_paste_user", secure),
      },
    }
  );
}
