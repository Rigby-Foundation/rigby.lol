import { NextResponse } from "next/server";
import {
  ALLOWED_TTLS,
  MAX_TOTAL_STORAGE_BYTES,
  MAX_UPLOAD_BYTES,
  checkRateLimit,
  getCurrentStorageBytes,
  getDb,
  randomId,
  sweepExpired,
  writeBlob,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!checkRateLimit(ip)) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Try again in a few minutes." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawMeta = req.headers.get("x-drop-meta");
  if (!rawMeta) {
    return NextResponse.json(
      { error: "Missing drop metadata header" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  let meta: {
    kind?: string;
    header?: Record<string, unknown>;
    ttlSeconds?: number;
    maxViews?: number;
  };
  try {
    meta = JSON.parse(Buffer.from(rawMeta, "base64").toString("utf-8"));
  } catch {
    return NextResponse.json(
      { error: "Invalid drop metadata header" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const kind = meta.kind === "file" ? "file" : "text";
  const ttlSeconds = ALLOWED_TTLS.has(Number(meta.ttlSeconds)) ? Number(meta.ttlSeconds) : 3600;
  const maxViews = Math.min(100, Math.max(0, Math.floor(Number(meta.maxViews ?? 1))));

  if (!meta.header || typeof meta.header !== "object") {
    return NextResponse.json(
      { error: "Missing encryption header" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.byteLength < 16 || buf.byteLength > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      {
        error: `Payload size must be between 16 bytes and ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`,
      },
      { status: 413, headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = getDb();
  sweepExpired();
  if (getCurrentStorageBytes() + buf.byteLength > MAX_TOTAL_STORAGE_BYTES) {
    return NextResponse.json(
      { error: "Temporary storage capacity reached. Use P2P Direct transfer instead." },
      { status: 507, headers: { "Cache-Control": "no-store" } }
    );
  }

  const id = randomId(7);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + ttlSeconds;

  writeBlob(id, buf);
  db.prepare(
    `INSERT INTO drops (id, kind, header_json, size_bytes, max_views, views, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(id, kind, JSON.stringify(meta.header), buf.byteLength, maxViews, now, expiresAt);

  return NextResponse.json(
    {
      id,
      kind,
      sizeBytes: buf.byteLength,
      maxViews,
      expiresAt,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}
