import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { buildSessionCookieHeader, hashPassword, isRequestSecure } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    username?: string;
    email?: string;
    password?: string;
  };
  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  const email = body.email ? String(body.email).trim().toLowerCase() : null;

  if (!/^[A-Za-z0-9_-]{3,24}$/.test(username)) {
    return NextResponse.json(
      { error: "Username must be 3 to 24 characters (letters, numbers, _ or -)." },
      { status: 400 }
    );
  }
  if (password.length < 6) {
    return NextResponse.json({ error: "Password must be at least 6 characters." }, { status: 400 });
  }

  const lower = username.toLowerCase();
  const existing = await query("SELECT 1 FROM users WHERE username_lower = $1", [lower]);
  if (existing.rows.length > 0) {
    return NextResponse.json({ error: "Username is already taken." }, { status: 409 });
  }

  // First registered user becomes admin for FairPlay moderation
  const countRes = await query<{ cnt: string }>("SELECT COUNT(*) AS cnt FROM users");
  const role = Number(countRes.rows[0]?.cnt || 0) === 0 ? "admin" : "user";

  const id = `u_${crypto.randomBytes(8).toString("base64url")}`;
  const passwordHash = hashPassword(password);

  await query(
    `INSERT INTO users (id, username, username_lower, email, password_hash, role)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, username, lower, email, passwordHash, role]
  );

  return NextResponse.json(
    { ok: true, user: { id, username, role } },
    {
      status: 201,
      headers: {
        "Set-Cookie": buildSessionCookieHeader(id, isRequestSecure(req)),
        "Cache-Control": "no-store",
      },
    }
  );
}
