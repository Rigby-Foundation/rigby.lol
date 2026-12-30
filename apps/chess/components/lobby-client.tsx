"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bot,
  Clock,
  Eye,
  Link2,
  Loader2,
  Puzzle,
  SearchCheck,
  ShieldCheck,
  Swords,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { useChessPlatform } from "./platform-shell";

interface TimePreset {
  tc: string;
  initialMs: number;
  incrementMs: number;
  cat: string;
}

const TIME_PRESETS: TimePreset[] = [
  { tc: "1+0", initialMs: 60_000, incrementMs: 0, cat: "Bullet" },
  { tc: "2+1", initialMs: 120_000, incrementMs: 1000, cat: "Bullet" },
  { tc: "3+0", initialMs: 180_000, incrementMs: 0, cat: "Blitz" },
  { tc: "3+2", initialMs: 180_000, incrementMs: 2000, cat: "Blitz" },
  { tc: "5+0", initialMs: 300_000, incrementMs: 0, cat: "Blitz" },
  { tc: "10+0", initialMs: 600_000, incrementMs: 0, cat: "Rapid" },
  { tc: "15+10", initialMs: 900_000, incrementMs: 10_000, cat: "Rapid" },
  { tc: "30+0", initialMs: 1800_000, incrementMs: 0, cat: "Classical" },
];

interface LiveGameRow {
  id: string;
  status: string;
  category: string;
  timeControl: string;
  rated: boolean;
  whiteName: string;
  blackName: string;
  whiteRating: number | null;
  blackRating: number | null;
  plies: number;
  spectators: number;
}

interface RecentGameRow {
  id: string;
  mode: string;
  category: string;
  time_control: string;
  result: string;
  termination: string;
  white_name: string;
  black_name: string;
  white_accuracy: number | null;
  black_accuracy: number | null;
  created_at: string;
}

export function LobbyClient() {
  const router = useRouter();
  const { user, lang, openAuthModal } = useChessPlatform();

  const [rated, setRated] = React.useState(true);
  const [searchingTc, setSearchingTc] = React.useState<string | null>(null);
  const [challengeTc, setChallengeTc] = React.useState<TimePreset>(TIME_PRESETS[2]);
  const [colorPref, setColorPref] = React.useState<"random" | "w" | "b">("random");
  const [onlineCount, setOnlineCount] = React.useState(1);
  const [queueCount, setQueueCount] = React.useState(0);
  const [liveGames, setLiveGames] = React.useState<LiveGameRow[]>([]);
  const [recentGames, setRecentGames] = React.useState<RecentGameRow[]>([]);
  const wsRef = React.useRef<WebSocket | null>(null);

  React.useEffect(() => {
    fetch("/api/games?limit=10")
      .then((r) => r.json())
      .then((d) => setRecentGames(d.games || []))
      .catch(() => {});

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/chess`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "join-lobby" }));
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "lobby-state") {
          setOnlineCount(msg.onlineCount || 1);
          setQueueCount(msg.queueCount || 0);
          setLiveGames(msg.liveGames || []);
        } else if (msg.type === "match-found" && msg.gameId) {
          setSearchingTc(null);
          router.push(`/play/${msg.gameId}`);
        } else if (msg.type === "challenge-created" && msg.gameId) {
          router.push(`/play/${msg.gameId}`);
        }
      } catch {
        // ignore
      }
    };

    return () => {
      try {
        ws.close();
      } catch {
        // ignore
      }
    };
  }, [router]);

  const startQueue = (preset: TimePreset) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (searchingTc === preset.tc) {
      ws.send(JSON.stringify({ type: "leave-queue" }));
      setSearchingTc(null);
      return;
    }
    const isRated = Boolean(rated && user);
    setSearchingTc(preset.tc);
    ws.send(
      JSON.stringify({
        type: "join-queue",
        timeControl: preset.tc,
        initialMs: preset.initialMs,
        incrementMs: preset.incrementMs,
        rated: isRated,
      })
    );
  };

  const createFriendChallenge = () => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        type: "create-challenge",
        timeControl: challengeTc.tc,
        initialMs: challengeTc.initialMs,
        incrementMs: challengeTc.incrementMs,
        rated: Boolean(rated && user),
        colorPref,
      })
    );
  };

  return (
    <div className="space-y-8">
      {/* Top Hero Strip */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-white">
            {lang === "ru"
              ? "Шахматы без пейволлов и с честным античитом."
              : "Free chess. Real analysis. Serious FairPlay."}
          </h1>
          <p className="mt-2 max-w-2xl text-sm sm:text-base text-zinc-400">
            {lang === "ru"
              ? "Живой мультиплеер с премувами, калиброванные боты Stockfish 19, безлимитные задачи и разбор партий с тренером."
              : "Live multiplayer with premoves, calibrated Stockfish 19 bots, unlimited puzzles & Puzzle Rush, and local Game Review."}
          </p>
        </div>

        <div className="flex items-center gap-2 font-mono text-xs text-zinc-400">
          <Badge variant="success" className="font-mono">
            <Users className="h-3 w-3 mr-1" />
            {onlineCount} online
          </Badge>
          {queueCount > 0 && (
            <Badge variant="default" className="font-mono">
              {queueCount} in queue
            </Badge>
          )}
        </div>
      </div>

      {/* Main Play Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
        {/* Left: Quick Pairing + Live Games */}
        <div className="space-y-6">
          <Card>
            <CardContent className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Swords className="h-4 w-4 text-[#FF5A1F]" />
                  <h2 className="text-base font-semibold text-white">
                    {lang === "ru" ? "Быстрый поиск игры" : "Quick Pairing"}
                  </h2>
                </div>

                <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#09090b] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setRated(true)}
                    className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                      rated ? "bg-white text-[#09090b]" : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    {lang === "ru" ? "Рейтинг" : "Rated"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRated(false)}
                    className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                      !rated ? "bg-white text-[#09090b]" : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    {lang === "ru" ? "Товарищеская" : "Casual"}
                  </button>
                </div>
              </div>

              {rated && !user && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#09090b] px-3.5 py-2.5 text-xs text-zinc-400">
                  <span>
                    {lang === "ru"
                      ? "Гостевые партии играются без рейтинга. Войдите (есть Passkey), чтобы получать Glicko-2 рейтинг."
                      : "Guest matches play as Casual. Sign in (Passkeys supported) for Glicko-2 ratings."}
                  </span>
                  <Button type="button" variant="outline" size="sm" onClick={openAuthModal} className="h-7 text-xs">
                    {lang === "ru" ? "Войти" : "Sign in"}
                  </Button>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {TIME_PRESETS.map((p) => {
                  const active = searchingTc === p.tc;
                  return (
                    <button
                      key={p.tc}
                      type="button"
                      onClick={() => startQueue(p)}
                      className={`group rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                        active
                          ? "border-[#FF5A1F] bg-[#FF5A1F]/15"
                          : "border-white/[0.08] bg-[#09090b] hover:border-white/25 hover:bg-[#111115]"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xl font-semibold text-white">{p.tc}</span>
                        {active && <Loader2 className="h-4 w-4 animate-spin text-[#FF5A1F]" />}
                      </div>
                      <div className="mt-1 text-xs text-zinc-500 group-hover:text-zinc-300">
                        {p.cat}
                      </div>
                    </button>
                  );
                })}
              </div>

              {searchingTc && (
                <div className="flex items-center justify-between rounded-lg border border-[#FF5A1F]/35 bg-[#FF5A1F]/10 px-4 py-2.5 text-xs">
                  <span className="inline-flex items-center gap-2 text-white">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FF5A1F]" />
                    {lang === "ru"
                      ? `Ищем соперника (${searchingTc})...`
                      : `Searching for an opponent (${searchingTc})...`}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      wsRef.current?.send(JSON.stringify({ type: "leave-queue" }));
                      setSearchingTc(null);
                    }}
                    className="h-7 text-xs"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Cancel</span>
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Feature Quick Navigation */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-white/[0.08] border border-white/[0.08] rounded-xl overflow-hidden">
            <Link href="/bots" className="group bg-[#0c0c0f] hover:bg-[#111115] p-5 transition-colors">
              <Bot className="h-5 w-5 text-zinc-400 group-hover:text-white mb-3" />
              <div className="text-sm font-semibold text-white">
                {lang === "ru" ? "Боты Stockfish 19" : "Stockfish 19 Bots"}
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                {lang === "ru"
                  ? "Уровни 400–2500 Elo, локально в браузере, с премувами и подсказками."
                  : "Calibrated 400 to 2500 Elo bots running locally in your browser."}
              </p>
            </Link>

            <Link href="/puzzles" className="group bg-[#0c0c0f] hover:bg-[#111115] p-5 transition-colors">
              <Puzzle className="h-5 w-5 text-zinc-400 group-hover:text-white mb-3" />
              <div className="text-sm font-semibold text-white">
                {lang === "ru" ? "Задачи и Puzzle Rush" : "Puzzles & Puzzle Rush"}
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                {lang === "ru"
                  ? "Безлимитная тактика с рейтингом и режим на скорость (3 мин / Выживание)."
                  : "Unlimited rated tactics, theme filters, and timed Puzzle Rush."}
              </p>
            </Link>

            <Link href="/review" className="group bg-[#0c0c0f] hover:bg-[#111115] p-5 transition-colors">
              <SearchCheck className="h-5 w-5 text-zinc-400 group-hover:text-white mb-3" />
              <div className="text-sm font-semibold text-white">
                {lang === "ru" ? "Разбор партий + Тренер" : "Game Review + Coach"}
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                {lang === "ru"
                  ? "Иконки ходов, точность, объяснение ошибок и лучший ход от Stockfish."
                  : "Move icons, accuracy %, tactical explanations, and retry mistakes."}
              </p>
            </Link>
          </div>

          {/* Live / Open Games */}
          {liveGames.length > 0 && (
            <Card>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white">
                    {lang === "ru" ? "Игры в эфире и открытые вызовы" : "Live Games & Open Challenges"}
                  </h2>
                  <span className="font-mono text-xs text-zinc-500">{liveGames.length} active</span>
                </div>
                <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#09090b]">
                  {liveGames.map((g) => (
                    <Link
                      key={g.id}
                      href={`/play/${g.id}`}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-white/[0.04] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-medium text-white truncate">
                          {g.whiteName} vs {g.blackName}
                        </div>
                        <div className="font-mono text-[11px] text-zinc-500">
                          {g.timeControl} · {g.category} · {g.status === "waiting" ? "Waiting for opponent" : `${Math.ceil(g.plies / 2)} moves`}
                        </div>
                      </div>
                      <Badge variant={g.status === "waiting" ? "success" : "default"} className="shrink-0">
                        {g.status === "waiting" ? "Join" : (
                          <span className="inline-flex items-center gap-1">
                            <Eye className="h-3 w-3" /> Watch
                          </span>
                        )}
                      </Badge>
                    </Link>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right: Play a Friend + Recent Archive */}
        <div className="space-y-6">
          <Card>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-2">
                <Link2 className="h-4 w-4 text-zinc-400" />
                <h2 className="text-sm font-semibold text-white">
                  {lang === "ru" ? "Сыграть с другом" : "Play a Friend"}
                </h2>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {TIME_PRESETS.slice(0, 6).map((p) => (
                  <button
                    key={p.tc}
                    type="button"
                    onClick={() => setChallengeTc(p)}
                    className={`rounded-md border px-2.5 py-1 font-mono text-xs cursor-pointer transition-colors ${
                      challengeTc.tc === p.tc
                        ? "border-white bg-white text-[#09090b] font-semibold"
                        : "border-white/[0.1] bg-[#09090b] text-zinc-400 hover:text-white"
                    }`}
                  >
                    {p.tc}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-1.5 text-xs">
                {(
                  [
                    { id: "w", label: lang === "ru" ? "Белые" : "White" },
                    { id: "random", label: lang === "ru" ? "Случайно" : "Random" },
                    { id: "b", label: lang === "ru" ? "Чёрные" : "Black" },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setColorPref(c.id)}
                    className={`rounded-lg border py-1.5 font-medium cursor-pointer transition-colors ${
                      colorPref === c.id
                        ? "border-white/40 bg-white/[0.1] text-white"
                        : "border-white/[0.08] bg-[#09090b] text-zinc-400 hover:text-white"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <Button type="button" variant="brand" onClick={createFriendChallenge} className="w-full">
                <Clock className="h-4 w-4" />
                <span>{lang === "ru" ? "Создать ссылку-вызов" : "Create Challenge Link"}</span>
              </Button>
            </CardContent>
          </Card>

          {/* FairPlay Callout */}
          <Link
            href="/fairplay"
            className="block rounded-xl border border-white/[0.08] bg-[#0c0c0f] hover:bg-[#111115] transition-colors p-5 space-y-2"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span>Rigby FairPlay</span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {lang === "ru"
                ? "Мониторинг темпа ходов, переключений вкладок и корреляции с движком с автоматическим возвратом рейтинга."
                : "Move-timing cadence profiling, focus-loss correlation, engine accuracy checks, and automatic Elo refunds."}
            </p>
          </Link>

          {/* Recent Games Archive */}
          {recentGames.length > 0 && (
            <Card>
              <CardContent className="space-y-3">
                <h2 className="text-sm font-semibold text-white">
                  {lang === "ru" ? "Последние партии" : "Recent Games"}
                </h2>
                <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#09090b]">
                  {recentGames.map((g) => (
                    <Link
                      key={g.id}
                      href={`/review/${g.id}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-white/[0.04] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-white truncate">
                          {g.white_name} vs {g.black_name}
                        </div>
                        <div className="font-mono text-[10px] text-zinc-500">
                          {g.time_control} · {g.termination}
                        </div>
                      </div>
                      <span className="font-mono text-xs text-zinc-300 shrink-0">{g.result}</span>
                    </Link>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
