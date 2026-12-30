import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import type { IdUser } from "@/lib/auth";
import { sha256Hex } from "@/lib/crypto";
import { buildUserClaims } from "@/lib/oidc";

export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

async function handleUserInfo(req: Request) {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) {
    return NextResponse.json(
      { error: "invalid_token", error_description: "Missing Bearer token" },
      { status: 401, headers: CORS_HEADERS }
    );
  }
  const token = auth.slice(7).trim();
  const res = await query<IdUser & { scope: string }>(
    `SELECT t.scope, u.id, u.username, u.display_name, u.email,
            u.email_verified, u.role, u.bio, u.totp_enabled, u.created_at
     FROM oauth_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1
       AND t.kind = 'access'
       AND t.revoked_at IS NULL
       AND t.expires_at > NOW()`,
    [sha256Hex(token)]
  );
  const row = res.rows[0];
  if (!row) {
    return NextResponse.json(
      { error: "invalid_token", error_description: "Access token invalid or expired" },
      { status: 401, headers: CORS_HEADERS }
    );
  }

  const scopes = row.scope.split(/\s+/).filter(Boolean);
  return NextResponse.json(buildUserClaims(row, scopes), {
    status: 200,
    headers: CORS_HEADERS,
  });
}

export async function GET(req: Request) {
  return handleUserInfo(req);
}

export async function POST(req: Request) {
  return handleUserInfo(req);
}
