import dns from "node:dns/promises";
import net from "node:net";
import { NextResponse } from "next/server";
import type { LlmProviderId } from "@/lib/llm-chess";

export const dynamic = "force-dynamic";

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT / Tailscale
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === "::1" || norm === "::") return true;
    if (norm.startsWith("fc") || norm.startsWith("fd")) return true; // ULA
    if (norm.startsWith("fe80")) return true; // link-local
    if (norm.startsWith("::ffff:")) {
      const mapped = norm.slice(7);
      if (net.isIPv4(mapped)) return isPrivateOrBlockedIp(mapped);
    }
    return false;
  }
  return true;
}

async function assertPublicHttpsUrl(rawUrl: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new Error("Invalid API URL");
  }
  if (u.protocol !== "https:") {
    throw new Error("Server proxy only allows public HTTPS URLs (use localhost for direct browser Ollama)");
  }
  const host = u.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    !host.includes(".")
  ) {
    throw new Error("Internal or non-public hostnames are not allowed");
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error("Private or loopback IP addresses are blocked");
    }
    return u;
  }

  const addrs = await dns.lookup(host, { all: true });
  if (!addrs || addrs.length === 0) {
    throw new Error("Could not resolve API hostname");
  }
  for (const a of addrs) {
    if (isPrivateOrBlockedIp(a.address)) {
      throw new Error("Target resolves to a private or internal IP address");
    }
  }
  return u;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      provider?: LlmProviderId;
      baseUrl?: string;
      apiKey?: string;
      model?: string;
      systemPrompt?: string;
      userPrompt?: string;
      temperature?: number;
    };

    const provider = body.provider || "openai";
    const apiKey = (body.apiKey || "").trim();
    const model = (body.model || "").trim();
    const systemPrompt = (body.systemPrompt || "").slice(0, 4000);
    const userPrompt = (body.userPrompt || "").slice(0, 6000);
    const temperature =
      typeof body.temperature === "number"
        ? Math.max(0, Math.min(1.5, body.temperature))
        : 0.3;

    if (!model || !userPrompt) {
      return NextResponse.json({ error: "Missing model or prompt" }, { status: 400 });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45_000);

    try {
      if (provider === "gemini") {
        if (!apiKey) {
          return NextResponse.json({ error: "Gemini API key is required" }, { status: 400 });
        }
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(endpoint, {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: "user", parts: [{ text: userPrompt }] }],
            generationConfig: {
              temperature,
              responseMimeType: "application/json",
            },
          }),
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => res.statusText);
          return NextResponse.json(
            { error: `Gemini error (${res.status}): ${errText.slice(0, 220)}` },
            { status: 502 }
          );
        }
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
        return NextResponse.json({ text }, { headers: { "Cache-Control": "no-store" } });
      }

      if (provider === "anthropic") {
        if (!apiKey) {
          return NextResponse.json({ error: "Anthropic API key is required" }, { status: 400 });
        }
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model,
            max_tokens: 350,
            temperature,
            system: systemPrompt,
            messages: [{ role: "user", content: userPrompt }],
          }),
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => res.statusText);
          return NextResponse.json(
            { error: `Anthropic error (${res.status}): ${errText.slice(0, 220)}` },
            { status: 502 }
          );
        }
        const data = (await res.json()) as {
          content?: Array<{ type?: string; text?: string }>;
        };
        const text = data.content?.find((c) => c.type === "text")?.text || "";
        return NextResponse.json({ text }, { headers: { "Cache-Control": "no-store" } });
      }

      // OpenAI, OpenRouter, or custom OpenAI-compatible public HTTPS endpoint
      const rawBase =
        provider === "openai"
          ? "https://api.openai.com/v1"
          : provider === "openrouter"
            ? "https://openrouter.ai/api/v1"
            : (body.baseUrl || "").trim();

      const parsedUrl = await assertPublicHttpsUrl(rawBase);
      const endpoint = parsedUrl.toString().replace(/\/+$/, "") + "/chat/completions";

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
      if (provider === "openrouter") {
        headers["HTTP-Referer"] = "https://chess.rigby.lol";
        headers["X-Title"] = "Rigby Chess";
      }

      const res = await fetch(endpoint, {
        method: "POST",
        signal: controller.signal,
        headers,
        body: JSON.stringify({
          model,
          temperature,
          max_tokens: 350,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => res.statusText);
        return NextResponse.json(
          { error: `LLM API error (${res.status}): ${errText.slice(0, 220)}` },
          { status: 502 }
        );
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string; reasoning?: string } }>;
      };
      const msg = data.choices?.[0]?.message;
      const text = msg?.content?.trim() || msg?.reasoning?.trim() || "";
      return NextResponse.json({ text }, { headers: { "Cache-Control": "no-store" } });
    } finally {
      clearTimeout(timeout);
    }
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === "AbortError"
          ? "LLM API request timed out (45s)"
          : err.message
        : "LLM request failed";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
