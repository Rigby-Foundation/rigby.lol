import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const ALLOWED_STYLES: Record<string, "png" | "jpg"> = {
  "streets-v2-dark": "png",
  "dataviz-dark": "png",
  hybrid: "jpg",
  "topo-v2": "png",
  "streets-v2": "png",
};

export async function GET(
  _req: Request,
  context: { params: Promise<{ style: string; z: string; x: string; y: string }> }
) {
  const { style, z, x, y } = await context.params;
  const ext = ALLOWED_STYLES[style];
  if (!ext) {
    return NextResponse.json({ error: "Unknown map style" }, { status: 400 });
  }

  if (!/^\d{1,2}$/.test(z) || !/^\d{1,7}$/.test(x) || !/^\d{1,7}$/.test(y)) {
    return NextResponse.json({ error: "Invalid tile coordinates" }, { status: 400 });
  }

  const key = process.env.MAPTILER_KEY?.trim();
  if (!key) {
    return NextResponse.json({ error: "MapTiler key not configured" }, { status: 503 });
  }

  const upstreamUrl = `https://api.maptiler.com/maps/${style}/256/${z}/${x}/${y}@2x.${ext}?key=${encodeURIComponent(key)}`;
  const res = await fetch(upstreamUrl, {
    headers: {
      Referer: process.env.MAPTILER_REFERER || "https://maps.rigby.lol/",
    },
  });

  if (!res.ok) {
    return new NextResponse(null, { status: res.status });
  }

  const buf = await res.arrayBuffer();
  return new NextResponse(buf, {
    status: 200,
    headers: {
      "Content-Type": res.headers.get("content-type") || (ext === "jpg" ? "image/jpeg" : "image/png"),
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
    },
  });
}
