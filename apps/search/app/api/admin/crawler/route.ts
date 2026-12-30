import { NextResponse } from "next/server";
import { readAppSessionCookie } from "@rigby/auth/oidc";
import { getAdminSecret, getSearchdUrl, getSessionSecret } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = readAppSessionCookie(req, "rigby_search_user", getSessionSecret());
  if (!user || user.role !== "admin") {
    return NextResponse.json({ error: "Admin RigbyID required." }, { status: 403 });
  }

  const body = await req.text();
  const res = await fetch(`${getSearchdUrl()}/api/admin/crawler`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Admin-Secret": getAdminSecret(),
    },
    body,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
