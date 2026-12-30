"use client";

import * as React from "react";
import { Activity, Cpu, Database, HardDrive, RefreshCw, Zap } from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Card, CardContent } from "@rigby/ui/components/card";

interface StatsPayload {
  storage: {
    indexedDocs: number;
    hotSsdDocs: number;
    hotSsdPostings: number;
    hotTerms: number;
    frontierPending: number;
    frontierDone: number;
    frontierErrors: number;
    uniqueDomains: number;
    linkEdges: number;
    ssdDbBytes: number;
    cache: {
      ramEntries: number;
      ramBytes: number;
      ramMaxBytes: number;
      ramHotTerms: number;
      ssdCacheFiles: number;
      ssdCacheBytes: number;
      ssdCacheMaxBytes: number;
      ramHits: number;
      ssdHits: number;
      misses: number;
      spillsToSsd: number;
      promotions: number;
    };
    hdd: {
      docsBytes: number;
      packFiles: number;
      indexBytes: number;
      shardFiles: number;
      docsWrites: number;
      docsReads: number;
      indexWrites: number;
      indexReads: number;
    };
    topQueries?: { query: string; hits: number }[];
    topDomains?: { host: string; docCount: number; blocked: boolean }[];
  };
  crawler: {
    paused: boolean;
    workers: number;
    activeWorkers: number;
    fetched: number;
    indexed: number;
    errors: number;
    uptimeSec: number;
    recent?: { url: string; title: string; host: string; words: number; crawledAt: number }[];
  };
}

function fmtBytes(b: number): string {
  if (!b || b < 1024) return `${b || 0} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = b / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(1)} ${units[i]}`;
}

export function StatsClient() {
  const [data, setData] = React.useState<StatsPayload | null>(null);
  const [err, setErr] = React.useState("");

  const load = React.useCallback(async () => {
    try {
      const res = await fetch("/api/stats", { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Failed");
      setData(j);
      setErr("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load stats");
    }
  }, []);

  React.useEffect(() => {
    load();
    const iv = window.setInterval(load, 5000);
    return () => window.clearInterval(iv);
  }, [load]);

  if (err && !data) return <p className="text-sm text-red-400">{err}</p>;
  if (!data) return <div className="py-16 text-center font-mono text-xs text-zinc-500">Loading 3-tier telemetry...</div>;

  const { storage, crawler } = data;
  const totalLookups = storage.cache.ramHits + storage.cache.ssdHits + storage.cache.misses;
  const hitRate =
    totalLookups > 0
      ? (((storage.cache.ramHits + storage.cache.ssdHits) / totalLookups) * 100).toFixed(1)
      : "0.0";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Index &amp; 3-Tier Storage Telemetry
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-zinc-400">
            Live metrics from <code className="text-zinc-200">rigby-searchd</code> (auto-refreshes every 5s).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge
            variant="default"
            className={
              crawler.paused
                ? "border-amber-500/40 text-amber-300"
                : "border-emerald-500/40 text-emerald-300"
            }
          >
            <Activity className="h-3 w-3 mr-1" />
            {crawler.paused
              ? "Crawler paused"
              : `Crawling (${crawler.activeWorkers}/${crawler.workers} workers)`}
          </Badge>
          <button
            type="button"
            onClick={load}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] text-zinc-400 hover:text-white cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 3-Tier Architecture Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
                <Zap className="h-4 w-4" />
                Tier 1 · RAM Cache
              </span>
              <span className="font-mono text-xs text-zinc-400">{hitRate}% hit</span>
            </div>
            <div className="font-mono text-2xl font-semibold text-white">
              {fmtBytes(storage.cache.ramBytes)}{" "}
              <span className="text-xs font-normal text-zinc-500">
                / {fmtBytes(storage.cache.ramMaxBytes)}
              </span>
            </div>
            <div className="space-y-1 font-mono text-xs text-zinc-400">
              <div>Cached queries: {storage.cache.ramEntries}</div>
              <div>Hot postings in RAM: {storage.cache.ramHotTerms} terms</div>
              <div>RAM hits: {storage.cache.ramHits} · Spills to SSD: {storage.cache.spillsToSsd}</div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
                <Cpu className="h-4 w-4" />
                Tier 2 · SSD Hot &amp; Warm
              </span>
              <span className="font-mono text-xs text-zinc-400">ext4 NVMe</span>
            </div>
            <div className="font-mono text-2xl font-semibold text-white">
              {fmtBytes(storage.ssdDbBytes + storage.cache.ssdCacheBytes)}
            </div>
            <div className="space-y-1 font-mono text-xs text-zinc-400">
              <div>Hot docs on SSD: {storage.hotSsdDocs.toLocaleString()}</div>
              <div>Hot postings: {storage.hotSsdPostings.toLocaleString()} ({storage.hotTerms.toLocaleString()} terms)</div>
              <div>Warm cache: {storage.cache.ssdCacheFiles} files ({fmtBytes(storage.cache.ssdCacheBytes)}) · Hits: {storage.cache.ssdHits}</div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-400">
                <HardDrive className="h-4 w-4" />
                Tier 3 · HDD Cold Archive
              </span>
              <span className="font-mono text-xs text-zinc-400">/mnt/d</span>
            </div>
            <div className="font-mono text-2xl font-semibold text-white">
              {fmtBytes(storage.hdd.docsBytes + storage.hdd.indexBytes)}
            </div>
            <div className="space-y-1 font-mono text-xs text-zinc-400">
              <div>Doc packs: {storage.hdd.packFiles} ({fmtBytes(storage.hdd.docsBytes)})</div>
              <div>Cold index shards: {storage.hdd.shardFiles}/256 ({fmtBytes(storage.hdd.indexBytes)})</div>
              <div>Reads: {storage.hdd.docsReads + storage.hdd.indexReads} · Writes: {storage.hdd.docsWrites + storage.hdd.indexWrites}</div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Corpus Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Indexed Pages", val: storage.indexedDocs.toLocaleString() },
          { label: "Unique Domains", val: storage.uniqueDomains.toLocaleString() },
          { label: "Frontier Queue", val: storage.frontierPending.toLocaleString() },
          { label: "Link Graph Edges", val: storage.linkEdges.toLocaleString() },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-white/[0.08] bg-[#0c0c0f] p-4">
            <div className="text-xs text-zinc-500">{item.label}</div>
            <div className="mt-1 font-mono text-xl font-semibold text-white">{item.val}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Live Crawl Feed */}
        <Card>
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Database className="h-4 w-4 text-[#FF5A1F]" />
              <span>Recently Indexed by RigbyBot</span>
            </div>
            <div className="divide-y divide-white/[0.06] max-h-80 overflow-y-auto">
              {(crawler.recent || []).length === 0 ? (
                <div className="py-6 text-xs text-zinc-500">Waiting for first crawled pages...</div>
              ) : (
                (crawler.recent || []).map((r, i) => (
                  <div key={`${r.url}-${i}`} className="py-2.5 text-xs space-y-0.5">
                    <a
                      href={r.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-white hover:text-[#FF5A1F] truncate block"
                    >
                      {r.title}
                    </a>
                    <div className="flex items-center justify-between font-mono text-[11px] text-zinc-500">
                      <span className="truncate">{r.host}</span>
                      <span className="shrink-0">{r.words} words</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {/* Top Domains & Queries */}
        <div className="space-y-4">
          <Card>
            <CardContent className="p-5 space-y-3">
              <div className="text-sm font-semibold text-white">Top Indexed Domains</div>
              <div className="space-y-1.5 font-mono text-xs">
                {(storage.topDomains || []).slice(0, 10).map((d) => (
                  <div key={d.host} className="flex items-center justify-between text-zinc-300">
                    <span className="truncate">{d.host}</span>
                    <span className="text-zinc-500">{d.docCount} pages</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5 space-y-3">
              <div className="text-sm font-semibold text-white">Trending Queries (Hot Topics)</div>
              {(storage.topQueries || []).length === 0 ? (
                <p className="text-xs text-zinc-500">No search queries recorded yet.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {(storage.topQueries || []).map((q) => (
                    <Badge key={q.query} variant="muted" className="font-mono text-xs">
                      {q.query} ({q.hits})
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
