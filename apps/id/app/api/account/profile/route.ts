import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession, writeAuditLog } from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/crypto";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    displayName?: string;
    email?: string;
    bio?: string;
    currentPassword?: string;
    newPassword?: string;
  };

  if (body.newPassword !== undefined) {
    const newPassword = String(body.newPassword || "");
    const currentPassword = String(body.currentPassword || "");
    if (newPassword.length < 8) {
      return NextResponse.json({ error: "New password must be at least 8 characters." }, { status: 400 });
    }
    const row = (
      await query<{ password_hash: string | null }>(`SELECT password_hash FROM users WHERE id = $1`, [
        sess.user.id,
      ])
    ).rows[0];
    if (row?.password_hash && !verifyPassword(currentPassword, row.password_hash)) {
      return NextResponse.json({ error: "Current password is incorrect." }, { status: 400 });
    }
    await query(`UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`, [
      hashPassword(newPassword),
      sess.user.id,
    ]);
    await writeAuditLog(sess.user.id, "account.password_changed", "Updated account password", req);
    return NextResponse.json({ ok: true });
  }

  const displayName = String(body.displayName ?? sess.user.display_name).trim().slice(0, 60) || sess.user.username;
  const bio = String(body.bio ?? sess.user.bio).trim().slice(0, 240);
  const emailRaw = body.email !== undefined ? String(body.email).trim() : sess.user.email || "";
  const email = emailRaw ? emailRaw.toLowerCase() : null;

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return NextResponse.json({ error: "Invalid email address." }, { status: 400 });
  }

  if (email && email !== sess.user.email?.toLowerCase()) {
    const clash = await query(`SELECT id FROM users WHERE email_lower = $1 AND id <> $2`, [
      email,
      sess.user.id,
    ]);
    if (clash.rows.length > 0) {
      return NextResponse.json({ error: "Email is already linked to another RigbyID." }, { status: 409 });
    }
  }

  await query(
    `UPDATE users
     SET display_name = $1, email = $2, email_lower = $2, bio = $3, updated_at = NOW()
     WHERE id = $4`,
    [displayName, email, bio, sess.user.id]
  );

  await writeAuditLog(sess.user.id, "account.profile_updated", "Updated profile settings", req);
  return NextResponse.json({ ok: true });
}
