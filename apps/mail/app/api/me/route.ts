import { NextResponse } from "next/server";
import { ALIAS_DOMAIN, verifySession } from "@/lib/mail-store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const email = verifySession(req);
  return NextResponse.json(
    { authenticated: Boolean(email), email, domain: ALIAS_DOMAIN },
    { headers: { "Cache-Control": "no-store" } }
  );
}
