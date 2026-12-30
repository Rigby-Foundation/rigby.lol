import { NextResponse } from "next/server";
import { buildSessionCookieHeader, isRequestSecure, verifyPassword } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    username?: string;
    password?: string;
  };
  const identifier = String(body.username || "").trim().toLowerCase();
  const password = String(body.password || "");

  if (!identifier || !password) {
    return NextResponse.json({ error: "Enter username and password." }, { status: 400 });
  }

  const res = await query<{ id: string; username: string; password_hash: string | null }>(
    `SELECT id, username, password_hash FROM users
     WHERE username_lower = $1 OR LOWER(email) = $1 LIMIT 1`,
    [identifier]
  );
  const user = res.rows[0];
  if (!user || !user.password_hash || !verifyPassword(password, user.password_hash)) {
    return NextResponse.json({ error: "Invalid username or password." }, { status: 401 });
  }

  return NextResponse.json(
    { ok: true, user: { id: user.id, username: user.username } },
    {
      status: 200,
      headers: {
        "Set-Cookie": buildSessionCookieHeader(user.id, isRequestSecure(req)),
        "Cache-Control": "no-store",
      },
    }
  );
}
