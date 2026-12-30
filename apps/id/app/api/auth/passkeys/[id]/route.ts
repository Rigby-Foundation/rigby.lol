import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession, writeAuditLog } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;
  await query(`DELETE FROM passkeys WHERE id = $1 AND user_id = $2`, [id, sess.user.id]);
  await writeAuditLog(sess.user.id, "passkey.removed", `Removed passkey ${id}`, req);
  return NextResponse.json({ ok: true });
}
