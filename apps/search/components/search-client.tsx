"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  ExternalLink,
  HardDrive,
  Search,
  Zap,
} from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Button } from "@rigby/ui/components/button";
import { Input } from "@rigby/ui/components/input";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";
import { useRigbySearch } from "./search-shell";

interface SearchHit {
  id: number;
  url: string;
  host: string;
  title: string;
  snippet: string;
  score: number;
  pagerank: number;
  wordCount: number;
  crawledAt: number;
  storageTier: string;
}

interface SearchResponse {
  query: string;
  normalized: string;
  page: number;
  perPage: number;
  totalHits: number;
  elapsedMs: number;
  cacheTier: string;
  results: SearchHit[];
  highlight: string[];
}

interface QuickStats {
  indexedDocs: number;
  hotSsdDocs: number;
  uniqueDomains: number;
  frontierPending: number;
  topQueries?: { query: string; hits: number }[];
}

const EXAMPLE_QUERIES = [
  "linux kernel",
  "rust programming",
  "site:rigby.lol",
  "chess stockfish",
  "cryptography",
  "postgresql",
];

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightedText({ text, terms }: { text: string; terms: string[] }) {
  const clean = terms.filter((t) => t.length >= 2).slice(0, 8);
  if (!clean.length) return <>{text}</>;
  const regex = new RegExp(`(${clean.map(escapeRegExp).join("|")})`, "gi");
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark key={idx} className="bg-[#FF5A1F]/20 text-white rounded px-0.5 font-medium">
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

function tierBadgeStyle(tier: string): string {
  if (tier.startsWith("L1-RAM")) return "border-emerald-500/40 text-emerald-300";
  if (tier.startsWith("L2-SSD")) return "border-sky-500/40 text-sky-300";
  return "border-amber-500/40 text-amber-300";
}

export function SearchClient() {
  const router = useRouter();
  const sp = useSearchParams();
  const { lang } = useRigbySearch();

  const urlQuery = sp.get("q") || "";
  const urlPage = Math.max(1, Number(sp.get("page") || "1") || 1);

  const [input, setInput] = React.useState(urlQuery);
  const [loading, setLoading] = React.useState(false);
  const [data, setData] = React.useState<SearchResponse | null>(null);
  const [error, setError] = React.useState("");
  const [quickStats, setQuickStats] = React.useState<QuickStats | null>(null);

  React.useEffect(() => {
    setInput(urlQuery);
  }, [urlQuery]);

  React.useEffect(() => {
    fetch("/api/stats", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.storage) setQuickStats(d.storage);
      })
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    if (!urlQuery.trim()) {
      setData(null);
      setError("");
      return;
    }
    let active = true;
    setLoading(true);
    setError("");
    fetch(
      `/api/search?q=${encodeURIComponent(urlQuery)}&page=${urlPage}&perPage=15`,
      { cache: "no-store" }
    )
      .then(async (r) => {
        const j = await r.json();
        if (!active) return;
        if (!r.ok || j.error) setError(j.error || "Search failed");
        else setData(j);
      })
      .catch(() => {
        if (active) setError("Could not reach RigbySearch engine.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [urlQuery, urlPage]);

  const submitQuery = (q: string, page = 1) => {
    const trimmed = q.trim();
    if (!trimmed) {
      router.push("/");
      return;
    }
    const params = new URLSearchParams({ q: trimmed });
    if (page > 1) params.set("page", String(page));
    router.push(`/?${params.toString()}`);
  };

  // HOME VIEW (no query yet)
  if (!urlQuery.trim()) {
    const suggestions =
      quickStats?.topQueries && quickStats.topQueries.length > 0
        ? quickStats.topQueries.slice(0, 6).map((t) => t.query)
        : EXAMPLE_QUERIES;

    return (
      <div className="min-h-[68vh] flex flex-col items-center justify-center py-10">
        <div className="w-full max-w-2xl space-y-7 text-center">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-3">
              <RigbyLogo className="h-9 sm:h-11 w-auto" />
              <span className="text-2xl sm:text-3xl font-light text-zinc-600">/</span>
              <span className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                Search
              </span>
            </div>
            <p className="text-xs sm:text-sm text-zinc-400">
              {lang === "ru"
                ? "Независимый веб-поиск с нуля: собственный краулер, индекс BM25F + PageRank и 3-уровневое хранилище RAM → SSD → HDD."
                : "Independent from-scratch web search: own crawler, BM25F + PageRank index, and 3-tier RAM → SSD → HDD storage."}
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitQuery(input, 1);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  lang === "ru"
                    ? 'Поиск по вебу... (site:rigby.lol, "фраза", -минус)'
                    : 'Search the independent index... (site:rigby.lol, "phrase", -exclude)'
                }
                autoFocus
                className="h-12 pl-10 pr-4 text-sm sm:text-base bg-[#0c0c0f] border-white/15 focus-visible:border-white/35"
              />
            </div>
            <Button type="submit" variant="brand" size="lg" className="h-12 px-6">
              {lang === "ru" ? "Найти" : "Search"}
            </Button>
          </form>

          {/* Quick suggestions */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {suggestions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => submitQuery(q, 1)}
                className="rounded-lg border border-white/[0.08] bg-[#0c0c0f] hover:border-white/25 hover:text-white px-3 py-1.5 text-xs font-mono text-zinc-400 transition-colors cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Live 3-tier strip */}
          {quickStats && (
            <div className="pt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-mono text-zinc-500">
              <span className="inline-flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5 text-zinc-400" />
                <strong className="text-zinc-200">{quickStats.indexedDocs.toLocaleString()}</strong> pages indexed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5 text-sky-400" />
                <strong className="text-zinc-200">{quickStats.hotSsdDocs.toLocaleString()}</strong> hot on SSD
              </span>
              <span className="inline-flex items-center gap-1.5">
                <HardDrive className="h-3.5 w-3.5 text-amber-400" />
                <strong className="text-zinc-200">{quickStats.uniqueDomains.toLocaleString()}</strong> domains
              </span>
              <Link href="/stats" className="text-zinc-300 underline underline-offset-4 hover:text-white">
                3-tier telemetry →
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }

  // RESULTS VIEW
  const totalPages = data ? Math.max(1, Math.ceil(data.totalHits / data.perPage)) : 1;

  return (
    <div className="space-y-6">
      {/* Compact Search Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuery(input, 1);
        }}
        className="flex gap-2 max-w-3xl"
      >
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Search..."
            className="h-10 pl-10 bg-[#0c0c0f] border-white/15"
          />
        </div>
        <Button type="submit" variant="brand" className="h-10 px-5">
          {lang === "ru" ? "Найти" : "Search"}
        </Button>
      </form>

      {/* Meta & Cache Tier Indicator */}
      {data && !loading && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3 text-xs text-zinc-400">
          <div className="flex flex-wrap items-center gap-2.5 font-mono">
            <span>
              <strong className="text-white">{data.totalHits.toLocaleString()}</strong>{" "}
              {lang === "ru" ? "результатов" : "results"} ({data.elapsedMs} ms)
            </span>
            <Badge variant="default" className={`text-[10px] font-mono ${tierBadgeStyle(data.cacheTier)}`}>
              <Zap className="h-2.5 w-2.5 mr-1" />
              {data.cacheTier}
            </Badge>
          </div>
          <Link href="/submit" className="text-xs text-zinc-500 hover:text-white transition-colors">
            {lang === "ru" ? "Нет нужного сайта? Добавить URL →" : "Missing a site? Submit URL →"}
          </Link>
        </div>
      )}

      {loading && (
        <div className="py-12 font-mono text-xs text-zinc-500">
          {lang === "ru" ? "Поиск по индексу RigbySearch..." : "Searching RigbySearch index..."}
        </div>
      )}

      {error && <p className="text-sm text-red-400">{error}</p>}

      {data && !loading && data.results.length === 0 && (
        <div className="max-w-2xl rounded-xl border border-white/[0.08] bg-[#0c0c0f] p-6 space-y-3">
          <h2 className="text-base font-semibold text-white">
            {lang === "ru" ? "Ничего не найдено" : "No indexed results yet"}
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            {lang === "ru"
              ? "RigbyBot постоянно индексирует новые сайты. Вы можете попробовать более короткий запрос или добавить нужный сайт вручную."
              : "RigbyBot is actively crawling and growing the independent index. Try fewer keywords, or submit the site you're looking for directly."}
          </p>
          <Button asChild variant="outline" size="sm">
            <Link href="/submit">Submit a URL to RigbyBot</Link>
          </Button>
        </div>
      )}

      {data && !loading && data.results.length > 0 && (
        <div className="max-w-3xl space-y-5">
          {data.results.map((hit) => (
            <article key={hit.id} className="group space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                <button
                  type="button"
                  onClick={() => submitQuery(`site:${hit.host} ${urlQuery.replace(/\bsite:\S+/gi, "").trim()}`, 1)}
                  className="font-mono text-zinc-400 hover:text-white cursor-pointer"
                  title={`Filter results to ${hit.host}`}
                >
                  {hit.host}
                </button>
                <span>·</span>
                <span className="truncate max-w-md font-mono text-[11px] text-zinc-600">
                  {hit.url.replace(/^https?:\/\//, "")}
                </span>
                <span
                  className={`font-mono text-[10px] px-1.5 py-0.5 rounded border ${
                    hit.storageTier === "SSD-HOT"
                      ? "border-sky-500/30 text-sky-400"
                      : "border-white/[0.08] text-zinc-500"
                  }`}
                >
                  {hit.storageTier}
                </span>
              </div>

              <h2 className="text-base sm:text-lg font-medium leading-snug">
                <a
                  href={hit.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-white hover:text-[#FF5A1F] transition-colors inline-flex items-center gap-1.5"
                >
                  <span>{hit.title}</span>
                  <ExternalLink className="h-3.5 w-3.5 opacity-0 group-hover:opacity-60 shrink-0 transition-opacity" />
                </a>
              </h2>

              <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                <HighlightedText text={hit.snippet} terms={data.highlight || []} />
              </p>

              <div className="flex items-center gap-3 pt-0.5 font-mono text-[11px] text-zinc-600">
                <span>score {hit.score.toFixed(2)}</span>
                <span>PR {hit.pagerank.toFixed(2)}</span>
                <span>{hit.wordCount} words</span>
              </div>
            </article>
          ))}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-4 border-t border-white/[0.08]">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={urlPage <= 1}
                onClick={() => submitQuery(urlQuery, urlPage - 1)}
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Previous</span>
              </Button>
              <span className="font-mono text-xs text-zinc-500">
                Page {urlPage} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={urlPage >= totalPages}
                onClick={() => submitQuery(urlQuery, urlPage + 1)}
              >
                <span>Next</span>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
