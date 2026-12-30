import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const ct = (req.headers.get("content-type") || "").toLowerCase();
  let token = "";
  if (ct.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as { token?: string };
    token = String(body.token || "");
  } else {
    const params = new URLSearchParams(await req.text());
    token = params.get("token") || "";
  }

  if (token) {
    const hash = sha256Hex(token);
    const tokRes = await query<{ family_id: string }>(
      `SELECT family_id FROM oauth_tokens WHERE token_hash = $1`,
      [hash]
    );
    if (tokRes.rows[0]) {
      await query(
        `UPDATE oauth_tokens SET revoked_at = NOW() WHERE family_id = $1 AND revoked_at IS NULL`,
        [tokRes.rows[0].family_id]
      );
    }
  }

  // RFC 7009: always return 200 even if token is unknown
  return NextResponse.json({ ok: true }, { status: 200, headers: { "Cache-Control": "no-store" } });
}
