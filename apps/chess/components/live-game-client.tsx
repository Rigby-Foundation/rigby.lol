"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Chess, type Color, type Square } from "chess.js";
import {
  ArrowLeftRight,
  Check,
  Copy,
  Flag,
  Handshake,
  MessageSquare,
  RotateCcw,
  SearchCheck,
  Send,
  ShieldAlert,
  ShieldCheck,
  Undo2,
  X,
} from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { BOARD_THEMES, nextBoardTheme } from "@/lib/settings";
import { playChessSound } from "@/lib/sounds";
import { ChessBoard, type PremoveSpec } from "./chess-board";
import { useChessPlatform } from "./platform-shell";

interface SeatInfo {
  id: string | null;
  name: string;
  rating: number | null;
  connected: boolean;
}

interface LiveGameState {
  id: string;
  category: string;
  timeControl: string;
  initialMs: number;
  incrementMs: number;
  rated: boolean;
  status: "waiting" | "playing" | "finished" | "aborted";
  result: string;
  termination: string;
  fen: string;
  pgn: string;
  turn: Color;
  moves: { san: string; uci: string; from: Square; to: Square; fen: string; clockMs: number }[];
  white: SeatInfo | null;
  black: SeatInfo | null;
  whiteMs: number;
  blackMs: number;
  whiteRatingDelta: number;
  blackRatingDelta: number;
  drawOfferBy: Color | null;
  takebackOfferBy: Color | null;
  rematchBy: Color | null;
  rematchGameId: string | null;
  spectators: number;
  chat: { id: string; sender: string; text: string; ts: number }[];
  fairplay: {
    white: { score: number; status: string; flags: string[] };
    black: { score: number; status: string; flags: string[] };
  } | null;
}

function formatClock(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSec = Math.floor(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (clamped < 10_000) {
    const tenths = Math.floor((clamped % 1000) / 100);
    return `0:${String(secs).padStart(2, "0")}.${tenths}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function LiveGameClient({ gameId }: { gameId: string }) {
  const router = useRouter();
  const { lang, muted, settings, updateSettings } = useChessPlatform();

  const [game, setGame] = React.useState<LiveGameState | null>(null);
  const [myColor, setMyColor] = React.useState<Color | null>(null);
  const [notFound, setNotFound] = React.useState(false);
  const [flipped, setFlipped] = React.useState(false);
  const [premove, setPremove] = React.useState<PremoveSpec | null>(null);
  const [viewPly, setViewPly] = React.useState<number | null>(null); // null = live tip
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [chatText, setChatText] = React.useState("");
  const [reportSent, setReportSent] = React.useState(false);
  const [confirmResignPending, setConfirmResignPending] = React.useState(false);

  const mutedRef = React.useRef(muted);
  mutedRef.current = muted;
  const volumeRef = React.useRef(settings.soundVolume);
  volumeRef.current = settings.soundVolume;

  // Smooth local clock ticking
  const [displayClocks, setDisplayClocks] = React.useState({ w: 0, b: 0 });
  const syncedAtRef = React.useRef<number>(Date.now());
  const prevPlyRef = React.useRef<number>(0);
  const prevStatusRef = React.useRef<string>("");
  const lowTimePlayedRef = React.useRef(false);

  // FairPlay focus/blur sensor (per-move counters)
  const blurCountRef = React.useRef(0);
  const blurStartRef = React.useRef<number | null>(null);
  const focusLostMsRef = React.useRef(0);

  const wsRef = React.useRef<WebSocket | null>(null);
  const premoveRef = React.useRef<PremoveSpec | null>(null);
  premoveRef.current = premove;

  // Record tab blur / visibility loss during active rated games
  React.useEffect(() => {
    const onBlur = () => {
      blurCountRef.current += 1;
      blurStartRef.current = Date.now();
    };
    const onFocus = () => {
      if (blurStartRef.current !== null) {
        focusLostMsRef.current += Date.now() - blurStartRef.current;
        blurStartRef.current = null;
      }
    };
    const onVis = () => {
      if (document.hidden) onBlur();
      else onFocus();
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const sendMoveToServer = React.useCallback(
    (from: Square, to: Square, promotion?: string, wasPremove = false) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;

      if (blurStartRef.current !== null) {
        focusLostMsRef.current += Date.now() - blurStartRef.current;
        blurStartRef.current = null;
      }

      ws.send(
        JSON.stringify({
          type: "move",
          gameId,
          from,
          to,
          promotion,
          telemetry: {
            tabBlurs: blurCountRef.current,
            focusLostMs: focusLostMsRef.current,
            wasPremove,
          },
        })
      );
      blurCountRef.current = 0;
      focusLostMsRef.current = 0;
    },
    [gameId]
  );

  // WebSocket lifecycle
  React.useEffect(() => {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/chess`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "join-game", gameId }));
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "game-not-found") {
          setNotFound(true);
        } else if (msg.type === "joined-game") {
          setMyColor(msg.color || null);
          if (msg.color === "b") setFlipped(true);
        } else if (msg.type === "rematch-started" && msg.gameId) {
          router.push(`/play/${msg.gameId}`);
        } else if (msg.type === "game-state" && msg.game) {
          const g = msg.game as LiveGameState;
          syncedAtRef.current = Date.now();
          setDisplayClocks({ w: g.whiteMs, b: g.blackMs });
          setGame(g);

          // Sound effects
          if (prevStatusRef.current === "waiting" && g.status === "playing") {
            playChessSound("gameStart", mutedRef.current, volumeRef.current);
          } else if (
            prevStatusRef.current === "playing" &&
            (g.status === "finished" || g.status === "aborted")
          ) {
            playChessSound("gameEnd", mutedRef.current, volumeRef.current);
          } else if (g.moves.length > prevPlyRef.current) {
            const last = g.moves[g.moves.length - 1];
            if (last.san.includes("+") || last.san.includes("#")) {
              playChessSound("check", mutedRef.current, volumeRef.current);
            } else if (last.san.includes("=")) {
              playChessSound("promote", mutedRef.current, volumeRef.current);
            } else if (last.san.startsWith("O-O")) {
              playChessSound("castle", mutedRef.current, volumeRef.current);
            } else if (last.san.includes("x")) {
              playChessSound("capture", mutedRef.current, volumeRef.current);
            } else {
              playChessSound("move", mutedRef.current, volumeRef.current);
            }
          }
          prevPlyRef.current = g.moves.length;
          prevStatusRef.current = g.status;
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
  }, [gameId, router]);

  // Execute queued premove immediately when it becomes my turn!
  React.useEffect(() => {
    if (!game || game.status !== "playing" || !myColor) return;
    if (game.turn !== myColor) return;
    const pm = premoveRef.current;
    if (!pm) return;

    setPremove(null);
    const c = new Chess(game.fen);
    const legal = c
      .moves({ square: pm.from, verbose: true })
      .find((m) => m.to === pm.to && (!m.promotion || m.promotion === (pm.promotion || "q")));
    if (legal) {
      sendMoveToServer(pm.from, pm.to, legal.promotion ? pm.promotion || "q" : undefined, true);
    }
  }, [game, myColor, sendMoveToServer]);

  // Smooth 100ms local clock interpolation
  React.useEffect(() => {
    if (!game || game.status !== "playing" || game.moves.length < 2) return;
    const iv = window.setInterval(() => {
      const elapsed = Date.now() - syncedAtRef.current;
      const w = game.turn === "w" ? Math.max(0, game.whiteMs - elapsed) : game.whiteMs;
      const b = game.turn === "b" ? Math.max(0, game.blackMs - elapsed) : game.blackMs;
      setDisplayClocks({ w, b });

      const myClock = myColor === "w" ? w : myColor === "b" ? b : 999_999;
      if (myClock < 10_000 && myClock > 0 && !lowTimePlayedRef.current) {
        lowTimePlayedRef.current = true;
        playChessSound("lowTime", mutedRef.current, volumeRef.current);
      }
    }, 100);
    return () => window.clearInterval(iv);
  }, [game, myColor]);

  React.useEffect(() => {
    if (!confirmResignPending) return;
    const t = window.setTimeout(() => setConfirmResignPending(false), 3500);
    return () => window.clearTimeout(t);
  }, [confirmResignPending]);

  const sendAction = (type: string, extra: Record<string, unknown> = {}) => {
    wsRef.current?.send(JSON.stringify({ type, gameId, ...extra }));
  };

  const copyInviteLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1500);
    } catch {
      // ignore
    }
  };

  const handleReportOpponent = async () => {
    if (!game || !myColor) return;
    const opp = myColor === "w" ? game.black : game.white;
    await fetch("/api/fairplay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "report",
        gameId: game.id,
        userId: opp?.id || undefined,
        reportedUsername: opp?.name,
        reason: "Player FairPlay report from live match",
      }),
    });
    setReportSent(true);
  };

  if (notFound) {
    return (
      <Card className="max-w-md mx-auto">
        <CardContent className="space-y-4 text-center py-8">
          <h1 className="text-lg font-semibold text-white">Game room not active</h1>
          <p className="text-xs text-zinc-400">
            This live game may have already ended. Check Game Review if it was saved.
          </p>
          <div className="flex justify-center gap-2">
            <Button asChild variant="brand">
              <Link href={`/review/${gameId}`}>Open in Review</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/">Back to Lobby</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!game) {
    return (
      <div className="py-16 text-center font-mono text-xs text-zinc-500">
        Connecting to game {gameId}...
      </div>
    );
  }

  const displayedFen =
    viewPly !== null && game.moves[viewPly] ? game.moves[viewPly].fen : game.fen;
  const lastMove =
    viewPly !== null
      ? game.moves[viewPly]
        ? { from: game.moves[viewPly].from, to: game.moves[viewPly].to }
        : null
      : game.moves.length > 0
      ? {
          from: game.moves[game.moves.length - 1].from,
          to: game.moves[game.moves.length - 1].to,
        }
      : null;

  const topIsWhite = flipped;
  const topSeat = topIsWhite ? game.white : game.black;
  const bottomSeat = topIsWhite ? game.black : game.white;
  const topClock = topIsWhite ? displayClocks.w : displayClocks.b;
  const bottomClock = topIsWhite ? displayClocks.b : displayClocks.w;
  const topTurn = game.status === "playing" && game.turn === (topIsWhite ? "w" : "b");
  const bottomTurn = game.status === "playing" && game.turn === (topIsWhite ? "b" : "w");

  const movePairs: { num: number; w?: LiveGameState["moves"][0] & { ply: number }; b?: LiveGameState["moves"][0] & { ply: number } }[] = [];
  for (let i = 0; i < game.moves.length; i += 2) {
    movePairs.push({
      num: Math.floor(i / 2) + 1,
      w: { ...game.moves[i], ply: i },
      b: game.moves[i + 1] ? { ...game.moves[i + 1], ply: i + 1 } : undefined,
    });
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,620px)_1fr] gap-6 items-start">
      {/* Left: Board + Clocks */}
      <div className="space-y-2.5">
        {/* Waiting for Friend Banner */}
        {game.status === "waiting" && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FF5A1F]/40 bg-[#FF5A1F]/10 px-4 py-3 text-xs">
            <span className="text-white font-medium">
              {lang === "ru"
                ? "Отправьте эту ссылку другу, чтобы начать партию:"
                : "Share this link with a friend to start the game:"}
            </span>
            <Button type="button" variant="brand" size="sm" onClick={copyInviteLink} className="h-7 text-xs">
              {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedLink ? "Copied!" : "Copy invite link"}</span>
            </Button>
          </div>
        )}

        {/* Top Player + Clock */}
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                topSeat?.connected ? "bg-emerald-400" : "bg-zinc-600"
              }`}
            />
            <span className="text-sm font-semibold text-white truncate">
              {topSeat?.name || "Waiting..."}
            </span>
            {topSeat?.rating && (
              <span className="font-mono text-xs text-zinc-500">{Math.round(topSeat.rating)}</span>
            )}
          </div>
          <div
            className={`font-mono text-lg font-semibold px-3 py-1 rounded-lg border ${
              topTurn
                ? topClock < 10_000
                  ? "border-red-500/60 bg-red-500/20 text-red-300"
                  : "border-white/25 bg-white text-[#09090b]"
                : "border-white/[0.08] bg-[#0c0c0f] text-zinc-400"
            }`}
          >
            {formatClock(topClock)}
          </div>
        </div>

        {/* Interactive Board with Drag & Drop + Premoves */}
        <ChessBoard
          fen={displayedFen}
          flipped={flipped}
          lastMove={lastMove}
          interactive={Boolean(game.status === "playing" && myColor && viewPly === null)}
          playerColor={myColor}
          allowPremoves={true}
          premove={premove}
          muted={muted}
          onPremoveChange={setPremove}
          onMoveAttempt={(from, to, promo) => sendMoveToServer(from, to, promo, false)}
        />

        {/* Bottom Player + Clock */}
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                bottomSeat?.connected ? "bg-emerald-400" : "bg-zinc-600"
              }`}
            />
            <span className="text-sm font-semibold text-white truncate">
              {bottomSeat?.name || "Waiting..."}
            </span>
            {bottomSeat?.rating && (
              <span className="font-mono text-xs text-zinc-500">
                {Math.round(bottomSeat.rating)}
              </span>
            )}
            {premove && (
              <Badge variant="default" className="text-[10px] border-purple-500/40 text-purple-300">
                Premove queued (right-click to cancel)
              </Badge>
            )}
          </div>
          <div
            className={`font-mono text-lg font-semibold px-3 py-1 rounded-lg border ${
              bottomTurn
                ? bottomClock < 10_000
                  ? "border-red-500/60 bg-red-500/20 text-red-300"
                  : "border-white/25 bg-white text-[#09090b]"
                : "border-white/[0.08] bg-[#0c0c0f] text-zinc-400"
            }`}
          >
            {formatClock(bottomClock)}
          </div>
        </div>
      </div>

      {/* Right: Game Controls, Result, Move List & Chat */}
      <div className="space-y-4">
        <Card>
          <CardContent className="p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <Badge variant="default" className="font-mono">
                  {game.timeControl}
                </Badge>
                <span className="text-zinc-400 capitalize">
                  {game.rated ? "Rated" : "Casual"} {game.category}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => updateSettings({ boardTheme: nextBoardTheme(settings.boardTheme) })}
                  className="h-7 text-xs"
                  title="Cycle board theme"
                >
                  {lang === "ru"
                    ? BOARD_THEMES[settings.boardTheme].nameRu
                    : BOARD_THEMES[settings.boardTheme].nameEn}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setFlipped((f) => !f)}
                  className="h-7 w-7"
                  title="Flip board"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            {/* Incoming Draw / Takeback Offer */}
            {myColor && game.drawOfferBy && game.drawOfferBy !== myColor && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
                <span className="text-amber-200">Opponent offered a draw</span>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="default" onClick={() => sendAction("accept-draw")} className="h-7 text-xs">
                    Accept
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => sendAction("decline-draw")} className="h-7 text-xs">
                    Decline
                  </Button>
                </div>
              </div>
            )}

            {myColor && game.takebackOfferBy && game.takebackOfferBy !== myColor && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-white/15 bg-white/[0.05] px-3 py-2 text-xs">
                <span>Opponent asked for a takeback</span>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="default" onClick={() => sendAction("accept-takeback")} className="h-7 text-xs">
                    Allow
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => sendAction("decline-takeback")} className="h-7 text-xs">
                    No
                  </Button>
                </div>
              </div>
            )}

            {/* Game Finished Result Card */}
            {(game.status === "finished" || game.status === "aborted") && (
              <div className="rounded-xl border border-white/15 bg-[#09090b] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-base font-semibold text-white">
                      {game.result === "1-0"
                        ? "White wins"
                        : game.result === "0-1"
                        ? "Black wins"
                        : game.status === "aborted"
                        ? "Game aborted"
                        : "Draw"}
                    </div>
                    <div className="text-xs text-zinc-400 capitalize">{game.termination}</div>
                  </div>
                  <span className="font-mono text-lg font-bold text-white">{game.result}</span>
                </div>

                {game.rated && (game.whiteRatingDelta !== 0 || game.blackRatingDelta !== 0) && (
                  <div className="flex items-center gap-3 font-mono text-xs text-zinc-400">
                    <span>
                      W: {game.whiteRatingDelta >= 0 ? "+" : ""}
                      {game.whiteRatingDelta}
                    </span>
                    <span>
                      B: {game.blackRatingDelta >= 0 ? "+" : ""}
                      {game.blackRatingDelta}
                    </span>
                  </div>
                )}

                {game.fairplay && (
                  <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    <span>
                      FairPlay telemetry recorded (W: {game.fairplay.white.score}/100 · B:{" "}
                      {game.fairplay.black.score}/100)
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {game.moves.length >= 2 && (
                    <Button asChild variant="brand" size="sm" className="h-8 text-xs">
                      <Link href={`/review/${game.id}`}>
                        <SearchCheck className="h-3.5 w-3.5" />
                        <span>Game Review</span>
                      </Link>
                    </Button>
                  )}
                  {myColor && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => sendAction("rematch")}
                      className="h-8 text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>
                        {game.rematchBy && game.rematchBy !== myColor
                          ? "Accept Rematch"
                          : game.rematchBy === myColor
                          ? "Rematch requested..."
                          : "Rematch"}
                      </span>
                    </Button>
                  )}
                  {myColor && !reportSent && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleReportOpponent}
                      className="h-8 text-xs text-zinc-400 hover:text-amber-300"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      <span>Report FairPlay</span>
                    </Button>
                  )}
                  {reportSent && (
                    <span className="text-xs text-amber-400 self-center">Reported to FairPlay</span>
                  )}
                </div>
              </div>
            )}

            {/* Live Action Buttons */}
            {myColor && game.status === "playing" && (
              <div className="flex flex-wrap gap-2">
                {game.moves.length < 2 ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => sendAction("abort")} className="h-8 text-xs">
                    <X className="h-3.5 w-3.5" />
                    <span>Abort</span>
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => sendAction("offer-takeback")}
                      className="h-8 text-xs"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      <span>Takeback</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => sendAction("offer-draw")}
                      className="h-8 text-xs"
                    >
                      <Handshake className="h-3.5 w-3.5" />
                      <span>Draw</span>
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        if (settings.confirmResign && !confirmResignPending) {
                          setConfirmResignPending(true);
                          return;
                        }
                        setConfirmResignPending(false);
                        sendAction("resign");
                      }}
                      className="h-8 text-xs"
                    >
                      <Flag className="h-3.5 w-3.5" />
                      <span>
                        {confirmResignPending
                          ? lang === "ru"
                            ? "Подтвердить сдачу?"
                            : "Confirm resign?"
                          : lang === "ru"
                          ? "Сдаться"
                          : "Resign"}
                      </span>
                    </Button>
                  </>
                )}
              </div>
            )}

            {/* Move List */}
            <div className="rounded-lg border border-white/[0.08] bg-[#09090b] max-h-56 overflow-y-auto p-2">
              {movePairs.length === 0 ? (
                <div className="py-6 text-center text-xs text-zinc-500">
                  Moves will appear here once play begins.
                </div>
              ) : (
                <div className="space-y-0.5 font-mono text-xs">
                  {movePairs.map((p) => (
                    <div key={p.num} className="grid grid-cols-[32px_1fr_1fr] items-center">
                      <span className="text-zinc-600 pl-1">{p.num}.</span>
                      {[p.w, p.b].map((m, idx) =>
                        m ? (
                          <button
                            key={m.ply}
                            type="button"
                            onClick={() =>
                              setViewPly(m.ply === game.moves.length - 1 ? null : m.ply)
                            }
                            className={`rounded px-2 py-1 text-left cursor-pointer ${
                              (viewPly === null && m.ply === game.moves.length - 1) ||
                              viewPly === m.ply
                                ? "bg-white/[0.12] text-white"
                                : "text-zinc-300 hover:bg-white/[0.05]"
                            }`}
                          >
                            {m.san}
                          </button>
                        ) : (
                          <div key={idx} />
                        )
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {viewPly !== null && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setViewPly(null)}
                className="w-full h-7 text-xs"
              >
                Jump back to live position
              </Button>
            )}
          </CardContent>
        </Card>

        {/* Live Match Chat */}
        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <MessageSquare className="h-3.5 w-3.5" />
                Chat
              </span>
              <span className="font-mono text-[11px]">{game.spectators} watching</span>
            </div>
            <div className="max-h-36 overflow-y-auto space-y-1.5 text-xs">
              {game.chat.map((c) => (
                <div key={c.id} className="break-words">
                  <span className="font-semibold text-zinc-200">{c.sender}: </span>
                  <span className="text-zinc-400">{c.text}</span>
                </div>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatText.trim()) return;
                sendAction("chat", { text: chatText });
                setChatText("");
              }}
              className="flex gap-1.5"
            >
              <Input
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Say gg..."
                className="h-8 text-xs"
              />
              <Button type="submit" variant="outline" size="icon" className="h-8 w-8 shrink-0">
                <Send className="h-3.5 w-3.5" />
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
