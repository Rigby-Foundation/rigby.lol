import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { createSession, writeAuditLog } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";

export const dynamic = "force-dynamic";

const USERNAME_RE = /^[a-zA-Z0-9_-]{3,24}$/;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    username?: string;
    displayName?: string;
    email?: string;
    password?: string;
  };

  const username = String(body.username || "").trim();
  const displayName = String(body.displayName || username).trim().slice(0, 60);
  const emailRaw = String(body.email || "").trim();
  const email = emailRaw ? emailRaw.toLowerCase() : null;
  const password = String(body.password || "");

  if (!USERNAME_RE.test(username)) {
    return NextResponse.json(
      { error: "Username must be 3–24 characters (letters, numbers, _ or -)." },
      { status: 400 }
    );
  }
  if (password.length < 8) {
    return NextResponse.json(
      { error: "Password must be at least 8 characters." },
      { status: 400 }
    );
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return NextResponse.json({ error: "Invalid email address." }, { status: 400 });
  }

  const existing = await query(
    `SELECT id FROM users WHERE username_lower = $1 OR ($2::text IS NOT NULL AND email_lower = $2)`,
    [username.toLowerCase(), email]
  );
  if (existing.rows.length > 0) {
    return NextResponse.json(
      { error: "That username or email is already registered." },
      { status: 409 }
    );
  }

  // First registered RigbyID account receives admin role
  const countRes = await query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM users`);
  const isFirst = Number(countRes.rows[0]?.cnt || 0) === 0;
  const userId = crypto.randomUUID();

  await query(
    `INSERT INTO users (id, username, username_lower, display_name, email, email_lower, password_hash, role)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      userId,
      username,
      username.toLowerCase(),
      displayName || username,
      email,
      email,
      hashPassword(password),
      isFirst ? "admin" : "user",
    ]
  );

  const { cookieHeader } = await createSession(userId, req);
  await writeAuditLog(userId, "auth.register", `Created RigbyID account (${isFirst ? "admin" : "user"})`, req);

  return NextResponse.json(
    { ok: true, user: { id: userId, username, display_name: displayName || username, role: isFirst ? "admin" : "user" } },
    {
      status: 201,
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": cookieHeader,
      },
    }
  );
}
