import { NextResponse } from "next/server";
import { getSearchdUrl } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const res = await fetch(`${getSearchdUrl()}/api/health`, { cache: "no-store" });
    const data = await res.json();
    return NextResponse.json(data, {
      status: res.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "searchd offline" },
      { status: 503 }
    );
  }
}
