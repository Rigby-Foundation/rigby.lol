"use client";

import * as React from "react";
import { CheckCircle2, FileCode2, Globe, PlusCircle } from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";

export function SubmitClient() {
  const [mode, setMode] = React.useState<"url" | "sitemap">("url");
  const [url, setUrl] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState("");
  const [samples, setSamples] = React.useState<string[]>([]);
  const [err, setErr] = React.useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    setSamples([]);
    setErr("");
    setBusy(true);
    try {
      const res = await fetch("/api/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, type: mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to enqueue URL");
      if (data.kind === "sitemap") {
        const childPart =
          data.childSitemaps > 0 ? ` across ${data.childSitemaps} child sitemap(s)` : "";
        setMsg(
          `Parsed ${data.url}: discovered ${data.discovered} URLs${childPart} and queued ${data.queued} new pages for RigbyBot.`
        );
        if (Array.isArray(data.sampleUrls)) setSamples(data.sampleUrls);
      } else {
        setMsg(
          `Queued ${data.url} with high priority! RigbyBot will fetch and index it shortly.`
        );
      }
      setUrl("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to submit URL");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
          Submit a URL or XML Sitemap
        </h1>
        <p className="mt-1.5 text-sm text-zinc-400">
          Help grow the independent web index. Submit an individual page or a{" "}
          <code className="text-zinc-200">sitemap.xml</code> /{" "}
          <code className="text-zinc-200">.xml.gz</code> index directly to{" "}
          <code className="text-zinc-200">RigbyBot/1.0</code>.
        </p>
      </div>

      <Card>
        <CardContent className="p-6 space-y-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setMode("url");
                setErr("");
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                mode === "url"
                  ? "border-[#FF5A1F]/60 bg-[#FF5A1F]/15 text-white"
                  : "border-white/10 bg-[#09090b] text-zinc-400 hover:text-white"
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Page URL</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("sitemap");
                setErr("");
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                mode === "sitemap"
                  ? "border-[#FF5A1F]/60 bg-[#FF5A1F]/15 text-white"
                  : "border-white/10 bg-[#09090b] text-zinc-400 hover:text-white"
              }`}
            >
              <FileCode2 className="h-3.5 w-3.5" />
              <span>XML Sitemap</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="submit-url">
                {mode === "sitemap" ? "Public Sitemap URL (.xml or .xml.gz)" : "Public Website URL"}
              </Label>
              <Input
                id="submit-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={
                  mode === "sitemap"
                    ? "https://example.org/sitemap.xml"
                    : "https://example.org"
                }
                required
              />
            </div>

            {err && <p className="text-xs text-red-400">{err}</p>}
            {msg && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-300 space-y-2">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{msg}</span>
                </div>
                {samples.length > 0 && (
                  <ul className="pl-6 list-disc space-y-0.5 font-mono text-[11px] text-emerald-200/80">
                    {samples.map((s) => (
                      <li key={s} className="truncate">
                        {s}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <Button type="submit" variant="brand" disabled={busy}>
              <PlusCircle className="h-4 w-4" />
              <span>
                {busy
                  ? mode === "sitemap"
                    ? "Parsing sitemap..."
                    : "Submitting..."
                  : mode === "sitemap"
                    ? "Ingest Sitemap"
                    : "Enqueue for Crawl"}
              </span>
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
