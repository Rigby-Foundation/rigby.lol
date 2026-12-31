import dns from "node:dns/promises";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();

  if (q === "my ip" || q === "what is my ip" || q === "ip" || q === "мой ip" || q === "мій ip") {
    const xff = req.headers.get("x-forwarded-for") || "";
    const ip =
      req.headers.get("cf-connecting-ip") ||
      req.headers.get("x-real-ip") ||
      xff.split(",")[0]?.trim() ||
      "Unknown";
    return NextResponse.json({
      kind: "ip",
      label: "Your Public IP",
      primary: ip,
      secondary: req.headers.get("user-agent")?.slice(0, 96) || undefined,
    });
  }

  const dnsMatch = q.match(/^dns\s+([a-z0-9.-]+\.[a-z]{2,})$/);
  if (dnsMatch) {
    const domain = dnsMatch[1];
    try {
      const [a, aaaa, mx, ns, txt] = await Promise.allSettled([
        dns.resolve4(domain),
        dns.resolve6(domain),
        dns.resolveMx(domain),
        dns.resolveNs(domain),
        dns.resolveTxt(domain),
      ]);
      const details: { k: string; v: string }[] = [];
      if (a.status === "fulfilled" && a.value.length)
        details.push({ k: "A", v: a.value.slice(0, 4).join(", ") });
      if (aaaa.status === "fulfilled" && aaaa.value.length)
        details.push({ k: "AAAA", v: aaaa.value.slice(0, 2).join(", ") });
      if (mx.status === "fulfilled" && mx.value.length)
        details.push({
          k: "MX",
          v: mx.value
            .sort((x, y) => x.priority - y.priority)
            .slice(0, 3)
            .map((m) => `${m.priority} ${m.exchange}`)
            .join(", "),
        });
      if (ns.status === "fulfilled" && ns.value.length)
        details.push({ k: "NS", v: ns.value.slice(0, 3).join(", ") });
      if (txt.status === "fulfilled" && txt.value.length)
        details.push({ k: "TXT", v: txt.value.slice(0, 2).map((t) => t.join("")).join(" | ").slice(0, 140) });

      if (details.length === 0) {
        return NextResponse.json({ answer: null });
      }
      return NextResponse.json({
        kind: "dns",
        label: `DNS Records — ${domain}`,
        primary: details[0].v,
        details,
      });
    } catch {
      return NextResponse.json({ answer: null });
    }
  }

  return NextResponse.json({ answer: null });
}
