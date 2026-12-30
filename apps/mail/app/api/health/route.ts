import { NextResponse } from "next/server";
import { ALIAS_DOMAIN } from "@/lib/mail-store";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    { ok: true, domain: ALIAS_DOMAIN },
    { headers: { "Cache-Control": "no-store" } }
  );
}
