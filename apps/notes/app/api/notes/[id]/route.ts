import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getDataDir } from "@/lib/config";

export const dynamic = "force-dynamic";

function docFile(id: string): string | null {
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(id)) return null;
  const dir = path.join(getDataDir(), "docs");
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${id}.json`);
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const file = docFile(id);
  if (!file) return NextResponse.json({ error: "Invalid doc id" }, { status: 400 });
  try {
    const raw = fs.readFileSync(file, "utf-8");
    return NextResponse.json(JSON.parse(raw), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ exists: false }, { status: 404 });
  }
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const file = docFile(id);
  if (!file) return NextResponse.json({ error: "Invalid doc id" }, { status: 400 });
  try {
    const body = (await req.json()) as { iv?: string; ct?: string };
    if (
      typeof body.iv !== "string" ||
      typeof body.ct !== "string" ||
      body.iv.length > 64 ||
      body.ct.length > 1024 * 1024
    ) {
      return NextResponse.json({ error: "Invalid encrypted payload" }, { status: 400 });
    }
    const snap = { iv: body.iv, ct: body.ct, updatedAt: Date.now(), version: Date.now() };
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(snap), "utf-8");
    fs.renameSync(tmp, file);
    return NextResponse.json({ ok: true, updatedAt: snap.updatedAt });
  } catch {
    return NextResponse.json({ error: "Save failed" }, { status: 500 });
  }
}
