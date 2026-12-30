import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession, writeAuditLog } from "@/lib/auth";
import { hashPassword, randomToken } from "@/lib/crypto";

export const dynamic = "force-dynamic";

function sanitizeRedirectUris(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
    ? raw.split(/\r?\n|,/)
    : [];
  const valid: string[] = [];
  for (const item of list) {
    const s = String(item || "").trim();
    if (!s) continue;
    try {
      const u = new URL(s);
      if (u.protocol === "https:" || u.hostname === "localhost" || u.hostname === "127.0.0.1") {
        if (!valid.includes(u.toString())) valid.push(u.toString());
      }
    } catch {
      // skip invalid url
    }
  }
  return valid;
}

export async function GET(req: Request) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const isAdmin = sess.user.role === "admin";
  const res = isAdmin
    ? await query(
        `SELECT id, client_id, name, description, homepage_url, redirect_uris,
                allowed_scopes, is_public, is_first_party, owner_user_id, created_at
         FROM oauth_clients
         ORDER BY is_first_party DESC, created_at DESC`
      )
    : await query(
        `SELECT id, client_id, name, description, homepage_url, redirect_uris,
                allowed_scopes, is_public, is_first_party, owner_user_id, created_at
         FROM oauth_clients
         WHERE owner_user_id = $1
         ORDER BY created_at DESC`,
        [sess.user.id]
      );

  return NextResponse.json({ apps: res.rows, isAdmin }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const sess = await getSession(req);
  if (!sess) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    description?: string;
    homepageUrl?: string;
    redirectUris?: string[] | string;
    isPublic?: boolean;
    isFirstParty?: boolean;
  };

  const name = String(body.name || "").trim().slice(0, 64);
  const description = String(body.description || "").trim().slice(0, 200);
  const homepageUrl = String(body.homepageUrl || "").trim().slice(0, 200);
  const redirectUris = sanitizeRedirectUris(body.redirectUris);
  const isPublic = Boolean(body.isPublic);
  const isFirstParty = sess.user.role === "admin" ? Boolean(body.isFirstParty) : false;

  if (name.length < 2) {
    return NextResponse.json({ error: "App name must be at least 2 characters." }, { status: 400 });
  }
  if (redirectUris.length === 0) {
    return NextResponse.json(
      { error: "Provide at least one valid HTTPS (or localhost/127.0.0.1) redirect URI." },
      { status: 400 }
    );
  }

  const id = crypto.randomUUID();
  const clientId = `rigby_app_${crypto.randomBytes(8).toString("hex")}`;
  const clientSecret = isPublic ? null : `rgs_${randomToken(32)}`;
  const secretHash = clientSecret ? hashPassword(clientSecret) : null;

  await query(
    `INSERT INTO oauth_clients (
       id, client_id, client_secret_hash, name, description, homepage_url,
       redirect_uris, allowed_scopes, is_public, is_first_party, owner_user_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, ARRAY['openid','profile','email'], $8, $9, $10)`,
    [
      id,
      clientId,
      secretHash,
      name,
      description,
      homepageUrl,
      redirectUris,
      isPublic,
      isFirstParty,
      sess.user.id,
    ]
  );

  await writeAuditLog(sess.user.id, "developer.app_created", `Created OAuth app "${name}" (${clientId})`, req);

  return NextResponse.json(
    {
      ok: true,
      app: {
        id,
        client_id: clientId,
        name,
        description,
        homepage_url: homepageUrl,
        redirect_uris: redirectUris,
        is_public: isPublic,
        is_first_party: isFirstParty,
      },
      clientSecret, // shown once!
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}
