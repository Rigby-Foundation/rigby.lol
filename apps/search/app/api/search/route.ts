import { NextResponse } from "next/server";
import { getSearchdUrl } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = url.searchParams.get("q") || "";
  const page = url.searchParams.get("page") || "1";
  const perPage = url.searchParams.get("perPage") || "15";

  try {
    const res = await fetch(
      `${getSearchdUrl()}/api/search?q=${encodeURIComponent(q)}&page=${encodeURIComponent(page)}&perPage=${encodeURIComponent(perPage)}`,
      { cache: "no-store" }
    );
    const data = await res.json();
    return NextResponse.json(data, {
      status: res.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Search engine unavailable" },
      { status: 503 }
    );
  }
}
