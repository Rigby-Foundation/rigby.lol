import { NextResponse } from "next/server";
import { getAllPublicJwks } from "@/lib/oidc";

export const dynamic = "force-dynamic";

export async function GET() {
  const keys = await getAllPublicJwks();
  return NextResponse.json(
    { keys },
    {
      headers: {
        "Cache-Control": "public, max-age=300",
        "Access-Control-Allow-Origin": "*",
      },
    }
  );
}
