import { NextResponse } from "next/server";
import { readAppSessionCookie } from "@rigby/auth/oidc";
import { getSessionSecret } from "@/lib/config";
import {
  generateDeleteToken,
  generatePasteId,
  getDb,
  hashToken,
  purgeExpired,
} from "@/lib/store";

export const dynamic = "force-dynamic";

const MAX_CIPHERTEXT_BYTES = 1_500_000; // ~1MB plaintext after base64url

const EXPIRY_MS: Record<string, number | null> = {
  "10m": 10 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
  never: null,
};

export async function POST(req: Request) {
  try {
    purgeExpired();
    const body = (await req.json()) as {
      iv?: string;
      ct?: string;
      salt?: string;
      hasPassphrase?: boolean;
      burnAfterRead?: boolean;
      maxViews?: number;
      expiry?: string;
    };

    const iv = typeof body.iv === "string" ? body.iv.trim() : "";
    const ct = typeof body.ct === "string" ? body.ct.trim() : "";
    const salt = typeof body.salt === "string" && body.salt.trim() ? body.salt.trim() : null;

    if (!iv || !ct) {
      return NextResponse.json({ error: "Missing encrypted payload" }, { status: 400 });
    }
    if (ct.length > MAX_CIPHERTEXT_BYTES) {
      return NextResponse.json({ error: "Paste exceeds 1 MB limit" }, { status: 413 });
    }

    const expiryKey = typeof body.expiry === "string" && body.expiry in EXPIRY_MS ? body.expiry : "7d";
    const ttl = EXPIRY_MS[expiryKey];
    const now = Date.now();
    const expiresAt = ttl === null ? null : now + ttl;
    const burnAfterRead = Boolean(body.burnAfterRead);
    const maxViews = burnAfterRead
      ? 1
      : typeof body.maxViews === "number" && body.maxViews > 0
        ? Math.min(Math.floor(body.maxViews), 1000)
        : 0;

    const user = readAppSessionCookie(req, "rigby_paste_user", getSessionSecret());
    const id = generatePasteId();
    const deleteToken = generateDeleteToken();

    const db = getDb();
    db.prepare(
      `INSERT INTO pastes (
        id, iv, ct, salt, has_passphrase, burn_after_read, max_views,
        views, expires_at, owner_sub, delete_token_hash, size_bytes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
    ).run(
      id,
      iv,
      ct,
      salt,
      body.hasPassphrase ? 1 : 0,
      burnAfterRead ? 1 : 0,
      maxViews,
      expiresAt,
      user?.sub ?? null,
      hashToken(deleteToken),
      ct.length,
      now
    );

    return NextResponse.json(
      {
        id,
        deleteToken,
        expiresAt,
        burnAfterRead,
        maxViews,
        createdAt: now,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "Failed to create paste" }, { status: 500 });
  }
}
