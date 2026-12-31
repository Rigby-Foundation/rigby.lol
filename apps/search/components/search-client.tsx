"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Cpu,
  Database,
  ExternalLink,
  Globe,
  HardDrive,
  Search,
  Sparkles,
  Star,
  Zap,
} from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Input } from "@rigby/ui/components/input";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";
import { resolveBang } from "@/lib/bangs";
import {
  computeLocalInstantAnswer,
  needsServerInstantAnswer,
  type InstantAnswer,
} from "@/lib/instant";
import { useRigbySearch } from "./search-shell";

interface RichFAQItem {
  q: string;
  a: string;
}

interface RichSnippetMeta {
  schemaType?: string;
  author?: string;
  publishedAt?: string;
  modifiedAt?: string;
  breadcrumbs?: string[];
  ratingValue?: number;
  ratingCount?: number;
  price?: string;
  currency?: string;
  ogImage?: string;
  faq?: RichFAQItem[];
}

interface SearchHit {
  id: number;
  url: string;
  host: string;
  title: string;
  snippet: string;
  siteName?: string;
  favicon?: string;
  lang?: string;
  publishedAt?: string;
  noSnippet?: boolean;
  schemaType?: string;
  rich?: RichSnippetMeta;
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

function ResultFavicon({ src, host }: { src?: string; host: string }) {
  const [failed, setFailed] = React.useState(false);
  if (!src || failed) {
    return (
      <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-white/[0.06] text-zinc-500 shrink-0">
        <Globe className="h-2.5 w-2.5" />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      width={16}
      height={16}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-4 w-4 rounded-sm object-contain shrink-0 bg-white/[0.04]"
      title={host}
    />
  );
}

function formatPublishedDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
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
  const [instant, setInstant] = React.useState<InstantAnswer | null>(null);
  const [copiedInstant, setCopiedInstant] = React.useState(false);

  const activeBang = React.useMemo(() => resolveBang(input), [input]);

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
      setInstant(null);
      setError("");
      return;
    }

    // Handle !bangs directly (including from browser OpenSearch omnibox!)
    const bangMatch = resolveBang(urlQuery);
    if (bangMatch) {
      window.location.replace(bangMatch.targetUrl);
      return;
    }

    // Compute local instant answer immediately (calc, units, color, uuid, password, unix)
    const localAns = computeLocalInstantAnswer(urlQuery);
    setInstant(localAns);
    setCopiedInstant(false);

    let active = true;
    if (!localAns && needsServerInstantAnswer(urlQuery)) {
      fetch(`/api/instant?q=${encodeURIComponent(urlQuery)}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => {
          if (active && d && d.primary) setInstant(d);
        })
        .catch(() => {});
    }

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
    const bangMatch = resolveBang(trimmed);
    if (bangMatch) {
      window.location.href = bangMatch.targetUrl;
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
                    ? 'Поиск... (!gh, !w, !yt, 2^16, 100 km to mi, dns rigby.lol)'
                    : 'Search... (!gh, !w, !arch, 2^16, 100 km to mi, dns rigby.lol)'
                }
                autoFocus
                className="h-12 pl-10 pr-28 text-sm sm:text-base bg-[#0c0c0f] border-white/15 focus-visible:border-white/35"
              />
              {activeBang && (
                <span className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-md border border-[#FF5A1F]/40 bg-[#FF5A1F]/15 px-2 py-0.5 font-mono text-[11px] text-[#FF5A1F]">
                  <Zap className="h-3 w-3" />
                  {activeBang.bang.name}
                </span>
              )}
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

  // Pick a clean Knowledge Panel entity when top results include Wikipedia or a rich canonical root hit
  const knowledgeHit = React.useMemo(() => {
    if (!data?.results?.length || urlPage !== 1) return null;
    const top = data.results.slice(0, 4);
    const wiki = top.find((r) => r.host.endsWith("wikipedia.org") && r.snippet && r.snippet.length >= 60);
    const richRoot = top[0] && (top[0].rich?.ogImage || top[0].schemaType || top[0].siteName) && top[0].snippet.length >= 40
      ? top[0]
      : null;
    if (richRoot && richRoot.score >= 120) return richRoot;
    return wiki || richRoot || null;
  }, [data, urlPage]);

  const copyInstantValue = () => {
    if (!instant) return;
    navigator.clipboard?.writeText(instant.primary).then(() => {
      setCopiedInstant(true);
      setTimeout(() => setCopiedInstant(false), 1500);
    }).catch(() => {});
  };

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
            placeholder="Search... (!gh, !w, !yt, 2^16, dns rigby.lol)"
            className="h-10 pl-10 pr-28 bg-[#0c0c0f] border-white/15"
          />
          {activeBang && (
            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded border border-[#FF5A1F]/40 bg-[#FF5A1F]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#FF5A1F]">
              <Zap className="h-2.5 w-2.5" />
              {activeBang.bang.name}
            </span>
          )}
        </div>
        <Button type="submit" variant="brand" className="h-10 px-5">
          {lang === "ru" ? "Найти" : "Search"}
        </Button>
      </form>

      {/* Instant Answer Card (Calculator / Units / Color / DNS / IP / UUID / Timestamp) */}
      {instant && (
        <div className="max-w-3xl rounded-xl border border-[#FF5A1F]/25 bg-[#0c0c0f] p-4 sm:p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-[#FF5A1F]">
              <Sparkles className="h-3.5 w-3.5" />
              {instant.label}
            </span>
            <button
              type="button"
              onClick={copyInstantValue}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 font-mono text-[11px] text-zinc-400 hover:text-white hover:border-white/25 transition-colors cursor-pointer"
            >
              {copiedInstant ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              <span>{copiedInstant ? "Copied" : "Copy"}</span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            {instant.swatch && (
              <span
                className="h-10 w-10 rounded-lg border border-white/20 shrink-0"
                style={{ backgroundColor: instant.swatch }}
              />
            )}
            <div className="min-w-0">
              <div className="font-mono text-xl sm:text-2xl font-semibold text-white break-all">
                {instant.primary}
              </div>
              {instant.secondary && (
                <div className="font-mono text-xs text-zinc-400 mt-0.5 truncate">
                  {instant.secondary}
                </div>
              )}
            </div>
          </div>

          {instant.details && instant.details.length > 0 && (
            <div className="grid sm:grid-cols-2 gap-2 pt-2 border-t border-white/[0.06]">
              {instant.details.map((row) => (
                <div key={row.k} className="flex items-baseline gap-2 font-mono text-xs">
                  <span className="text-zinc-500 shrink-0 w-12">{row.k}</span>
                  <span className="text-zinc-200 break-all">{row.v}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Result Count */}
      {data && !loading && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3 text-xs text-zinc-400">
          <div className="font-mono">
            <strong className="text-white">{data.totalHits.toLocaleString()}</strong>{" "}
            {lang === "ru" ? "результатов" : "results"} ({data.elapsedMs} ms)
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
        <div className="grid lg:grid-cols-[minmax(0,48rem)_20rem] gap-8 items-start">
        <div className="space-y-5 min-w-0">
          {data.results.map((hit) => {
            const rich = hit.rich;
            const dateLabel = formatPublishedDate(hit.publishedAt || rich?.publishedAt);
            const hasBreadcrumbs = Boolean(rich?.breadcrumbs && rich.breadcrumbs.length > 0);
            const hasRating = Boolean(rich?.ratingValue && rich.ratingValue > 0);
            const priceLabel = rich?.price
              ? rich.price === "Free"
                ? "Free"
                : rich.currency
                  ? `${rich.price} ${rich.currency}`
                  : rich.price
              : "";

            return (
              <article key={hit.id} className="group space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                  <ResultFavicon src={hit.favicon} host={hit.host} />
                  <button
                    type="button"
                    onClick={() => submitQuery(`site:${hit.host} ${urlQuery.replace(/\bsite:\S+/gi, "").trim()}`, 1)}
                    className="font-medium text-zinc-300 hover:text-white cursor-pointer"
                    title={`Filter results to ${hit.host}`}
                  >
                    {hit.siteName || hit.host}
                  </button>
                  <span className="text-zinc-700">·</span>
                  <span className="truncate max-w-md font-mono text-[11px] text-zinc-500">
                    {hasBreadcrumbs
                      ? `${hit.host} › ${rich!.breadcrumbs!.join(" › ")}`
                      : hit.url.replace(/^https?:\/\//, "")}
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

                {!hit.noSnippet && hit.snippet && (
                  <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                    {dateLabel && (
                      <span className="text-zinc-500 mr-1.5">{dateLabel} —</span>
                    )}
                    <HighlightedText text={hit.snippet} terms={data.highlight || []} />
                  </p>
                )}

                {/* Rich Schema.org metadata strip (author, rating, price, FAQ) */}
                {(rich?.author || hasRating || priceLabel) && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400 pt-0.5">
                    {hasRating && (
                      <span className="inline-flex items-center gap-1 text-amber-400">
                        <Star className="h-3 w-3 fill-amber-400" />
                        <span className="font-mono">{rich!.ratingValue!.toFixed(1)}</span>
                        {rich!.ratingCount ? (
                          <span className="text-zinc-500">
                            ({rich!.ratingCount.toLocaleString()})
                          </span>
                        ) : null}
                      </span>
                    )}
                    {priceLabel && (
                      <span className="font-mono text-emerald-400/90">{priceLabel}</span>
                    )}
                    {rich?.author && (
                      <span className="text-zinc-500">by {rich.author}</span>
                    )}
                  </div>
                )}

                {rich?.faq && rich.faq.length > 0 && (
                  <div className="pt-1 space-y-1 max-w-2xl">
                    {rich.faq.slice(0, 2).map((item, idx) => (
                      <details
                        key={idx}
                        className="rounded-lg border border-white/[0.07] bg-[#0c0c0f] px-3 py-1.5 text-xs"
                      >
                        <summary className="cursor-pointer text-zinc-300 hover:text-white font-medium">
                          {item.q}
                        </summary>
                        <p className="mt-1 text-zinc-400 leading-relaxed">{item.a}</p>
                      </details>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-3 pt-0.5 font-mono text-[11px] text-zinc-600">
                  <span>score {hit.score.toFixed(2)}</span>
                  <span>PR {hit.pagerank.toFixed(2)}</span>
                  <span>{hit.wordCount} words</span>
                  {hit.lang && <span className="uppercase">{hit.lang}</span>}
                </div>
              </article>
            );
          })}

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

        {/* Knowledge Panel (Schema.org / OpenGraph / Wikipedia entity card) */}
        {knowledgeHit && (
          <aside className="rounded-xl border border-white/[0.08] bg-[#0c0c0f] overflow-hidden">
            {knowledgeHit.rich?.ogImage && (
              <div className="aspect-[16/9] w-full bg-[#111115] border-b border-white/[0.06] overflow-hidden">
                <img
                  src={knowledgeHit.rich.ogImage}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.currentTarget.parentElement as HTMLElement).style.display = "none";
                  }}
                  className="h-full w-full object-cover"
                />
              </div>
            )}
            <div className="p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <ResultFavicon src={knowledgeHit.favicon} host={knowledgeHit.host} />
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-white leading-snug">
                    {knowledgeHit.siteName || knowledgeHit.title}
                  </h3>
                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span className="font-mono text-[11px] text-zinc-500 truncate">
                      {knowledgeHit.host}
                    </span>
                    {knowledgeHit.schemaType && (
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                        {knowledgeHit.schemaType}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {!knowledgeHit.noSnippet && knowledgeHit.snippet && (
                <p className="text-xs text-zinc-400 leading-relaxed">
                  {knowledgeHit.snippet}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
                <a
                  href={knowledgeHit.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/[0.04] hover:border-white/30 px-2.5 py-1 text-xs text-white transition-colors"
                >
                  <span>Official page</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={() => submitQuery(`site:${knowledgeHit.host}`, 1)}
                  className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] hover:border-white/25 px-2.5 py-1 font-mono text-[11px] text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  site:{knowledgeHit.host}
                </button>
              </div>
            </div>
          </aside>
        )}
        </div>
      )}
    </div>
  );
}
