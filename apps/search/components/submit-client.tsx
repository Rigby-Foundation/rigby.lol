"use client";

import * as React from "react";
import { CheckCircle2, PlusCircle } from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";

export function SubmitClient() {
  const [url, setUrl] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState("");
  const [err, setErr] = React.useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    setErr("");
    setBusy(true);
    try {
      const res = await fetch("/api/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to enqueue URL");
      setMsg(`Queued ${data.url} with high priority! RigbyBot will fetch and index it shortly.`);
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
          Submit a URL to RigbySearch
        </h1>
        <p className="mt-1.5 text-sm text-zinc-400">
          Help grow the independent web index. Submitted pages jump straight to the front of the{" "}
          <code className="text-zinc-200">RigbyBot/1.0</code> crawl frontier.
        </p>
      </div>

      <Card>
        <CardContent className="p-6 space-y-4">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="submit-url">Public Website URL</Label>
              <Input
                id="submit-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.org"
                required
              />
            </div>

            {err && <p className="text-xs text-red-400">{err}</p>}
            {msg && (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{msg}</span>
              </div>
            )}

            <Button type="submit" variant="brand" disabled={busy}>
              <PlusCircle className="h-4 w-4" />
              <span>{busy ? "Submitting..." : "Enqueue for Crawl"}</span>
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
