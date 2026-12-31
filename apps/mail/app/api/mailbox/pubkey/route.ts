import { NextResponse } from "next/server";
import { readAppSessionCookie } from "@rigby/auth/oidc";
import { getMailboxByAddress, getSessionSecret } from "@/lib/mail-store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = readAppSessionCookie(req, "rigby_mail_user", getSessionSecret());
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const addr = (url.searchParams.get("address") || "").trim().toLowerCase();
  if (!addr) {
    return NextResponse.json({ error: "Missing address" }, { status: 400 });
  }
  const mb = getMailboxByAddress(addr);
  if (!mb) {
    return NextResponse.json({ found: false }, { status: 404 });
  }
  return NextResponse.json({
    found: true,
    address: mb.address,
    displayName: mb.display_name,
    publicKeySpki: mb.public_key_spki,
  });
}
