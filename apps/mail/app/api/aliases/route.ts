import { NextResponse } from "next/server";
import {
  ALIAS_DOMAIN,
  MAX_ACTIVE_ALIASES_PER_USER,
  RESERVED_LOCALS,
  generateRandomLocal,
  getDb,
  syncPostfixMap,
  verifySession,
} from "@/lib/mail-store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const email = verifySession(req);
  if (!email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const rows = db
    .prepare(
      "SELECT id, local_part, address, note, enabled, created_at FROM aliases WHERE target_email = ? AND deleted_at IS NULL ORDER BY id DESC"
    )
    .all(email);

  return NextResponse.json(
    { aliases: rows, limit: MAX_ACTIVE_ALIASES_PER_USER },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: Request) {
  const email = verifySession(req);
  if (!email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const countRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM aliases WHERE target_email = ? AND deleted_at IS NULL")
    .get(email) as { cnt: number };

  if (Number(countRow?.cnt || 0) >= MAX_ACTIVE_ALIASES_PER_USER) {
    return NextResponse.json(
      { error: `Limit reached (${MAX_ACTIVE_ALIASES_PER_USER} aliases per inbox).` },
      { status: 400 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    customLocal?: string;
    style?: "words" | "hex";
    note?: string;
  };
  const note = String(body.note || "").trim().slice(0, 120);
  let localPart = String(body.customLocal || "").trim().toLowerCase();

  if (localPart) {
    if (!/^[a-z0-9][a-z0-9._-]{2,30}[a-z0-9]$/.test(localPart) || /\.\./.test(localPart)) {
      return NextResponse.json(
        {
          error:
            "Alias must be 4 to 32 characters using lowercase letters, numbers, dots, dashes, or underscores.",
        },
        { status: 400 }
      );
    }
    if (RESERVED_LOCALS.has(localPart)) {
      return NextResponse.json({ error: "That alias is reserved." }, { status: 400 });
    }
  } else {
    for (let attempt = 0; attempt < 10; attempt++) {
      const cand = generateRandomLocal(body.style === "hex" ? "hex" : "words");
      const exists = db.prepare("SELECT 1 FROM aliases WHERE local_part = ?").get(cand);
      if (!exists && !RESERVED_LOCALS.has(cand)) {
        localPart = cand;
        break;
      }
    }
    if (!localPart) {
      return NextResponse.json({ error: "Could not allocate unique alias." }, { status: 500 });
    }
  }

  const address = `${localPart}@${ALIAS_DOMAIN}`;
  const now = Math.floor(Date.now() / 1000);

  try {
    const res = db
      .prepare(
        "INSERT INTO aliases (local_part, address, target_email, note, enabled, created_at) VALUES (?, ?, ?, ?, 1, ?)"
      )
      .run(localPart, address, email, note, now);
    syncPostfixMap();
    return NextResponse.json(
      {
        alias: {
          id: Number(res.lastInsertRowid),
          local_part: localPart,
          address,
          note,
          enabled: 1,
          created_at: now,
        },
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { error: "That alias is already taken or previously retired." },
      { status: 409 }
    );
  }
}
