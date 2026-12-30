import { NextResponse } from "next/server";
import { readAppSessionCookie } from "@rigby/auth/oidc";

export const dynamic = "force-dynamic";

function getSecret() {
  return process.env.SESSION_SECRET || "rigby-drop-session-secret";
}

export async function GET(req: Request) {
  const user = readAppSessionCookie(req, "rigby_drop_user", getSecret());
  return NextResponse.json(
    { authenticated: Boolean(user), user },
    { headers: { "Cache-Control": "no-store" } }
  );
}
