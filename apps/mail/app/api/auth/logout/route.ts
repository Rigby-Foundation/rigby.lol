import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST() {
  return NextResponse.json(
    { ok: true },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": "rigby_mail_sess=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0",
      },
    }
  );
}
