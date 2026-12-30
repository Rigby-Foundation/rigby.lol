"use client";

import * as React from "react";
import { Chess, type Square } from "chess.js";
import {
  CheckCircle2,
  Flame,
  Heart,
  Lightbulb,
  Play,
  SkipForward,
  Timer,
  XCircle,
} from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rigby/ui/components/select";
import { BOARD_THEMES, nextBoardTheme } from "@/lib/settings";
import { playChessSound } from "@/lib/sounds";
import { type BoardArrow, ChessBoard } from "./chess-board";
import { useChessPlatform } from "./platform-shell";

interface PuzzleItem {
  id: string;
  fen: string;
  moves: string[];
  rating: number;
  themes: string[];
  title: string;
}

const THEMES = [
  { id: "all", label: "All themes" },
  { id: "mateIn1", label: "Mate in 1" },
  { id: "mateIn2", label: "Mate in 2" },
  { id: "fork", label: "Fork" },
  { id: "pin", label: "Pin" },
  { id: "skewer", label: "Skewer" },
  { id: "backRankMate", label: "Back-Rank Mate" },
  { id: "sacrifice", label: "Sacrifice" },
  { id: "endgame", label: "Endgame" },
];

export function PuzzlesClient() {
  const { user, lang, muted, settings, updateSettings, refreshAuth } = useChessPlatform();
  const [mode, setMode] = React.useState<"rated" | "rush">("rated");
  const [theme, setTheme] = React.useState("all");

  const [puzzle, setPuzzle] = React.useState<PuzzleItem | null>(null);
  const [fen, setFen] = React.useState(new Chess().fen());
  const [stepIdx, setStepIdx] = React.useState(0);
  const [lastMove, setLastMove] = React.useState<{ from: Square; to: Square } | null>(null);
  const [status, setStatus] = React.useState<"solving" | "solved" | "failed">("solving");
  const [ratingDelta, setRatingDelta] = React.useState<number | null>(null);
  const [hintArrow, setHintArrow] = React.useState<BoardArrow | null>(null);
  const [seenIds, setSeenIds] = React.useState<string[]>([]);

  // Puzzle Rush state
  const [rushActive, setRushActive] = React.useState(false);
  const [rushScore, setRushScore] = React.useState(0);
  const [rushStrikes, setRushStrikes] = React.useState(0);
  const [rushSecondsLeft, setRushSecondsLeft] = React.useState(180);
  const [rushDuration, setRushDuration] = React.useState<number>(180); // 180 = 3m, 300 = 5m, 0 = Survival
  const [rushOver, setRushOver] = React.useState(false);

  const startTimeRef = React.useRef<number>(Date.now());
  const chessRef = React.useRef<Chess>(new Chess());

  const loadNextPuzzle = React.useCallback(
    async (opts?: { nextMode?: "rated" | "rush"; rushStep?: number; nextTheme?: string; exclude?: string[] }) => {
      const m = opts?.nextMode ?? mode;
      const th = opts?.nextTheme ?? theme;
      const excl = opts?.exclude ?? seenIds;
      const step = opts?.rushStep ?? rushScore;
      const qs = new URLSearchParams({
        mode: m,
        theme: m === "rush" ? "all" : th,
        step: String(step),
        exclude: excl.slice(-25).join(","),
      });
      const res = await fetch(`/api/puzzles/next?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (!data.puzzle) return;
      const pz = data.puzzle as PuzzleItem;
      chessRef.current = new Chess(pz.fen);
      setPuzzle(pz);
      setFen(pz.fen);
      setStepIdx(0);
      setLastMove(null);
      setStatus("solving");
      setRatingDelta(null);
      setHintArrow(null);
      setSeenIds((prev) => [...prev.slice(-25), pz.id]);
      startTimeRef.current = Date.now();
    },
    [mode, theme, seenIds, rushScore]
  );

  React.useEffect(() => {
    loadNextPuzzle({ nextMode: "rated", nextTheme: "all", exclude: [] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Puzzle Rush countdown timer
  React.useEffect(() => {
    if (!rushActive || rushDuration === 0) return;
    const iv = window.setInterval(() => {
      setRushSecondsLeft((s) => {
        if (s <= 1) {
          setRushActive(false);
          setRushOver(true);
          playChessSound("gameEnd", muted, settings.soundVolume);
          fetch("/api/puzzles/attempt", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rushScore }),
          }).then(() => refreshAuth());
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(iv);
  }, [rushActive, rushDuration, muted, settings.soundVolume, rushScore, refreshAuth]);

  const startRush = (dur: number) => {
    setMode("rush");
    setRushDuration(dur);
    setRushSecondsLeft(dur);
    setRushScore(0);
    setRushStrikes(0);
    setRushOver(false);
    setRushActive(true);
    setSeenIds([]);
    loadNextPuzzle({ nextMode: "rush", rushStep: 0, exclude: [] });
  };

  const finishAttempt = async (solved: boolean) => {
    if (!puzzle) return;
    const timeMs = Date.now() - startTimeRef.current;

    if (mode === "rush" && rushActive) {
      if (solved) {
        const nextScore = rushScore + 1;
        setRushScore(nextScore);
        playChessSound("puzzleOk", muted, settings.soundVolume);
        window.setTimeout(() => loadNextPuzzle({ nextMode: "rush", rushStep: nextScore }), 350);
      } else {
        const nextStrikes = rushStrikes + 1;
        setRushStrikes(nextStrikes);
        playChessSound("puzzleFail", muted, settings.soundVolume);
        if (nextStrikes >= 3) {
          setRushActive(false);
          setRushOver(true);
          await fetch("/api/puzzles/attempt", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rushScore }),
          });
          await refreshAuth();
        } else {
          window.setTimeout(() => loadNextPuzzle({ nextMode: "rush", rushStep: rushScore }), 550);
        }
      }
      return;
    }

    setStatus(solved ? "solved" : "failed");
    playChessSound(solved ? "puzzleOk" : "puzzleFail", muted, settings.soundVolume);
    const res = await fetch("/api/puzzles/attempt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ puzzleId: puzzle.id, solved, timeMs }),
    });
    const data = await res.json();
    if (typeof data.delta === "number") setRatingDelta(data.delta);
    refreshAuth();
  };

  const handleMove = (from: Square, to: Square, promotion?: string) => {
    if (!puzzle || status !== "solving") return;
    const expectedUci = puzzle.moves[stepIdx];
    const playedUci = `${from}${to}${promotion || ""}`;

    // Also accept checkmate in 1 even if alternate mating square
    const probe = new Chess(chessRef.current.fen());
    const moveObj = probe.move({ from, to, promotion });
    if (!moveObj) return;

    const isCorrect = playedUci === expectedUci || (stepIdx === puzzle.moves.length - 1 && probe.isCheckmate());

    if (!isCorrect) {
      finishAttempt(false);
      return;
    }

    chessRef.current = probe;
    setFen(probe.fen());
    setLastMove({ from, to });
    setHintArrow(null);
    playChessSound(moveObj.captured ? "capture" : "move", muted, settings.soundVolume);

    const nextIdx = stepIdx + 1;
    if (nextIdx >= puzzle.moves.length) {
      finishAttempt(true);
      return;
    }

    // Play opponent's reply automatically!
    setStepIdx(nextIdx);
    const replyUci = puzzle.moves[nextIdx];
    window.setTimeout(() => {
      const reply = chessRef.current.move({
        from: replyUci.slice(0, 2) as Square,
        to: replyUci.slice(2, 4) as Square,
        promotion: replyUci[4] || undefined,
      });
      if (reply) {
        setFen(chessRef.current.fen());
        setLastMove({ from: reply.from, to: reply.to });
        playChessSound(reply.captured ? "capture" : "move", muted, settings.soundVolume);
        setStepIdx(nextIdx + 1);
      }
    }, 280);
  };

  const playerSide = puzzle ? (puzzle.fen.split(" ")[1] as "w" | "b") : "w";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,580px)_1fr] gap-6 items-start">
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <span
              className={`h-3 w-3 rounded-sm border border-white/25 ${
                playerSide === "w" ? "bg-white" : "bg-zinc-900"
              }`}
            />
            <span>
              {playerSide === "w"
                ? lang === "ru"
                  ? "Ход белых"
                  : "White to move"
                : lang === "ru"
                ? "Ход чёрных"
                : "Black to move"}
            </span>
          </div>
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
        </div>

        <ChessBoard
          fen={fen}
          flipped={playerSide === "b"}
          lastMove={lastMove}
          arrows={hintArrow ? [hintArrow] : []}
          interactive={status === "solving" && (!rushOver || mode === "rated")}
          playerColor={playerSide}
          muted={muted}
          onMoveAttempt={handleMove}
        />
      </div>

      {/* Right Control Panel */}
      <div className="space-y-4">
        <div className="inline-flex gap-1 rounded-xl border border-white/[0.08] bg-[#0c0c0f] p-1">
          <button
            type="button"
            onClick={() => {
              setMode("rated");
              setRushActive(false);
              setRushOver(false);
              loadNextPuzzle({ nextMode: "rated" });
            }}
            className={`rounded-lg px-3.5 py-2 text-sm font-medium cursor-pointer ${
              mode === "rated" ? "bg-white text-[#09090b]" : "text-zinc-400 hover:text-white"
            }`}
          >
            {lang === "ru" ? "Рейтинговые задачи" : "Rated Puzzles"}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("rush");
              setRushActive(false);
              setRushOver(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium cursor-pointer ${
              mode === "rush"
                ? "bg-[var(--brand,#FF5A1F)] text-[var(--brand-foreground,#ffffff)]"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <Flame className="h-4 w-4" />
            <span>Puzzle Rush</span>
          </button>
        </div>

        <Card>
          <CardContent className="space-y-5">
            {mode === "rush" ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-base font-semibold text-white">Puzzle Rush</div>
                    <div className="text-xs text-zinc-400">
                      Unlimited · Zero paywall · Best: {user?.puzzle_rush_best ?? 0}
                    </div>
                  </div>
                  {rushActive && (
                    <div className="flex items-center gap-2">
                      {rushDuration > 0 && (
                        <Badge variant="default" className="font-mono text-sm">
                          <Timer className="h-3.5 w-3.5 mr-1" />
                          {Math.floor(rushSecondsLeft / 60)}:
                          {String(rushSecondsLeft % 60).padStart(2, "0")}
                        </Badge>
                      )}
                    </div>
                  )}
                </div>

                {rushActive ? (
                  <div className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#09090b] p-4">
                    <div>
                      <div className="text-[11px] uppercase text-zinc-500">Score</div>
                      <div className="font-mono text-3xl font-bold text-white">{rushScore}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {[0, 1, 2].map((i) => (
                        <Heart
                          key={i}
                          className={`h-5 w-5 ${
                            i < 3 - rushStrikes ? "text-red-500 fill-red-500" : "text-zinc-700"
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {rushOver && (
                      <div className="rounded-lg border border-[#FF5A1F]/40 bg-[#FF5A1F]/10 p-4 text-center">
                        <div className="text-xs uppercase text-zinc-400">Final Rush Score</div>
                        <div className="font-mono text-4xl font-bold text-white mt-1">
                          {rushScore}
                        </div>
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-2">
                      <Button variant="brand" onClick={() => startRush(180)}>
                        <Play className="h-3.5 w-3.5" /> 3 min
                      </Button>
                      <Button variant="outline" onClick={() => startRush(300)}>
                        5 min
                      </Button>
                      <Button variant="outline" onClick={() => startRush(0)}>
                        Survival
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-base font-semibold text-white">
                      {puzzle?.title || "Tactical Puzzle"}
                    </div>
                    <div className="font-mono text-xs text-zinc-500 mt-0.5">
                      Puzzle Rating: {puzzle?.rating || "—"}
                      {user ? ` · Your Rating: ${Math.round(user.puzzle_rating)}` : ""}
                    </div>
                  </div>
                </div>

                <Select
                  value={theme}
                  onValueChange={(v) => {
                    setTheme(v);
                    loadNextPuzzle({ nextTheme: v });
                  }}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {THEMES.map((th) => (
                      <SelectItem key={th.id} value={th.id}>
                        {th.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {puzzle && (
                  <div className="flex flex-wrap gap-1.5">
                    {puzzle.themes.map((th) => (
                      <Badge key={th} variant="muted" className="text-[11px]">
                        {th}
                      </Badge>
                    ))}
                  </div>
                )}

                {status === "solved" && (
                  <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="h-4 w-4" />
                      Solved!
                    </span>
                    {ratingDelta !== null && (
                      <span className="font-mono">
                        {ratingDelta >= 0 ? "+" : ""}
                        {ratingDelta}
                      </span>
                    )}
                  </div>
                )}

                {status === "failed" && (
                  <div className="flex items-center justify-between rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <XCircle className="h-4 w-4" />
                      Incorrect — best was {puzzle?.moves[stepIdx]}
                    </span>
                    {ratingDelta !== null && <span className="font-mono">{ratingDelta}</span>}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {status === "solving" && puzzle && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const expected = puzzle.moves[stepIdx];
                        if (expected && expected.length >= 4) {
                          setHintArrow({
                            from: expected.slice(0, 2) as Square,
                            to: expected.slice(2, 4) as Square,
                            color: "#81b64c",
                          });
                        }
                      }}
                    >
                      <Lightbulb className="h-3.5 w-3.5" />
                      <span>Hint</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    onClick={() => loadNextPuzzle()}
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    <span>Next Puzzle</span>
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
