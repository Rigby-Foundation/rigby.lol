import { NextResponse } from "next/server";
import { readAppSessionCookie } from "@rigby/auth/oidc";
import { getSessionSecret } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = readAppSessionCookie(req, "rigby_search_user", getSessionSecret());
  return NextResponse.json(
    { authenticated: Boolean(user), user },
    { headers: { "Cache-Control": "no-store" } }
  );
}
