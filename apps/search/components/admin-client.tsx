"use client";

import * as React from "react";
import { Ban, Pause, Play, RefreshCw, Shield, Trash2 } from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";
import { Textarea } from "@rigby/ui/components/textarea";
import { useRigbySearch } from "./search-shell";

export function AdminClient() {
  const { user } = useRigbySearch();
  const [seedText, setSeedText] = React.useState("");
  const [blockHost, setBlockHost] = React.useState("");
  const [msg, setMsg] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  if (!user || user.role !== "admin") {
    return (
      <Card className="max-w-md mx-auto">
        <CardContent className="p-6 text-center space-y-4">
          <Shield className="h-8 w-8 text-[#FF5A1F] mx-auto" />
          <h1 className="text-lg font-semibold text-white">RigbyID Admin Required</h1>
          <p className="text-xs text-zinc-400">
            Sign in with an admin RigbyID account to control RigbyBot, PageRank rebalancing, and
            domain moderation.
          </p>
          <Button asChild variant="brand" size="sm">
            <a href="/api/auth/rigby/start?next=/admin">Sign in with RigbyID</a>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const runCrawlerAction = async (action: string, urls?: string[]) => {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/admin/crawler", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, urls }),
      });
      const data = await res.json();
      setMsg(res.ok ? `OK: ${JSON.stringify(data)}` : `Error: ${data.error}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDomain = async (blocked: boolean) => {
    if (!blockHost.trim()) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/admin/domain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ host: blockHost.trim(), blocked }),
      });
      const data = await res.json();
      setMsg(res.ok ? `OK: ${blockHost} blocked=${blocked}` : `Error: ${data.error}`);
      if (res.ok) setBlockHost("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">RigbySearch Admin</h1>
        <p className="text-xs text-zinc-400 mt-1">
          Signed in as <span className="font-mono text-white">@{user.username}</span> (admin)
        </p>
      </div>

      {msg && (
        <div className="rounded-lg border border-white/15 bg-[#0c0c0f] px-4 py-3 font-mono text-xs text-zinc-200">
          {msg}
        </div>
      )}

      <Card>
        <CardContent className="p-6 space-y-4">
          <h2 className="text-sm font-semibold text-white">Crawler &amp; 3-Tier Engine Controls</h2>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => runCrawlerAction("pause")}>
              <Pause className="h-3.5 w-3.5" />
              <span>Pause Crawler</span>
            </Button>
            <Button type="button" variant="brand" size="sm" disabled={busy} onClick={() => runCrawlerAction("resume")}>
              <Play className="h-3.5 w-3.5" />
              <span>Resume Crawler</span>
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => runCrawlerAction("rebalance")}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Recompute PageRank &amp; SSD Hot Tier</span>
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => runCrawlerAction("clear-cache")}>
              <Trash2 className="h-3.5 w-3.5" />
              <span>Flush RAM + SSD Cache</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-6 space-y-3">
          <Label htmlFor="bulk-seeds">Bulk Seed URLs (one per line)</Label>
          <Textarea
            id="bulk-seeds"
            rows={4}
            value={seedText}
            onChange={(e) => setSeedText(e.target.value)}
            placeholder={"https://example.org/\nhttps://docs.example.com/"}
            className="font-mono text-xs"
          />
          <Button
            type="button"
            variant="brand"
            size="sm"
            disabled={busy}
            onClick={() => {
              const urls = seedText
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean);
              runCrawlerAction("seed", urls);
              setSeedText("");
            }}
          >
            Enqueue Seeds
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-6 space-y-3">
          <Label htmlFor="block-domain">Moderate Domain (purges from SSD hot index &amp; blocks recrawl)</Label>
          <div className="flex gap-2">
            <Input
              id="block-domain"
              value={blockHost}
              onChange={(e) => setBlockHost(e.target.value)}
              placeholder="spam-domain.example"
              className="font-mono text-xs"
            />
            <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={() => handleDomain(true)}>
              <Ban className="h-3.5 w-3.5" />
              <span>Block</span>
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => handleDomain(false)}>
              Unblock
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
