import { NextResponse } from "next/server";
import { MAX_UPLOAD_BYTES } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    { ok: true, maxUploadBytes: MAX_UPLOAD_BYTES },
    { headers: { "Cache-Control": "no-store" } }
  );
}
