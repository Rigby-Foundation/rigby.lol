import { NextResponse } from "next/server";
import { clearCookieHeader, isRequestSecure } from "@rigby/auth/oidc";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const secure = isRequestSecure(req);
  const headers = new Headers();
  headers.set("Cache-Control", "no-store");
  headers.append("Set-Cookie", clearCookieHeader("rigby_mail_user", secure));
  headers.append("Set-Cookie", clearCookieHeader("rigby_mail_sess", secure));
  return NextResponse.json({ ok: true }, { status: 200, headers });
}
