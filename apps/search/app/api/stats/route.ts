import { NextResponse } from "next/server";
import { getSearchdUrl } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const res = await fetch(`${getSearchdUrl()}/api/stats`, { cache: "no-store" });
    const data = await res.json();
    return NextResponse.json(data, {
      status: res.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Stats unavailable" },
      { status: 503 }
    );
  }
}
