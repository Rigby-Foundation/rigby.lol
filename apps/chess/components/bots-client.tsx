"use client";

import * as React from "react";
import Link from "next/link";
import { Chess, type Color, type Square } from "chess.js";
import {
  Bot,
  Flag,
  Lightbulb,
  RotateCcw,
  SearchCheck,
  Undo2,
} from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { BOARD_THEMES, nextBoardTheme } from "@/lib/settings";
import { playChessSound } from "@/lib/sounds";
import { type BoardArrow, ChessBoard, type PremoveSpec } from "./chess-board";
import { useChessPlatform } from "./platform-shell";

interface BotProfile {
  id: string;
  name: string;
  elo: number;
  skillLevel: number;
  depth: number;
  descEn: string;
  descRu: string;
}

const BOTS: BotProfile[] = [
  { id: "sprout", name: "Sprout", elo: 450, skillLevel: 0, depth: 2, descEn: "Beginner friendly, occasional blunders", descRu: "Для новичков, иногда зевает фигуры" },
  { id: "club", name: "Club", elo: 900, skillLevel: 3, depth: 4, descEn: "Casual club player, basic tactics", descRu: "Любительский уровень, базовая тактика" },
  { id: "tactician", name: "Tactician", elo: 1350, skillLevel: 7, depth: 7, descEn: "Spots forks and pins reliably", descRu: "Уверенно видит вилки и связки" },
  { id: "candidate", name: "Candidate", elo: 1750, skillLevel: 12, depth: 10, descEn: "Solid positional & tactical club master", descRu: "Сильная позиционная и тактическая игра" },
  { id: "master", name: "Master", elo: 2150, skillLevel: 16, depth: 13, descEn: "Sharp calculation and endgame technique", descRu: "Точный расчёт и сильный эндшпиль" },
  { id: "rigby", name: "Rigby 19", elo: 2600, skillLevel: 20, depth: 15, descEn: "Full-strength Stockfish 19 WASM", descRu: "Полная мощь Stockfish 19 WASM" },
];

export function BotsClient() {
  const { lang, muted, settings, updateSettings } = useChessPlatform();
  const [selectedBot, setSelectedBot] = React.useState<BotProfile>(BOTS[2]);
  const [playerColor, setPlayerColor] = React.useState<Color>("w");
  const [confirmResignPending, setConfirmResignPending] = React.useState(false);

  const chessRef = React.useRef<Chess>(new Chess());
  const [fen, setFen] = React.useState(chessRef.current.fen());
  const [moves, setMoves] = React.useState<{ san: string; from: Square; to: Square }[]>([]);
  const [started, setStarted] = React.useState(false);
  const [thinking, setThinking] = React.useState(false);
  const [status, setStatus] = React.useState<{ result: string; text: string } | null>(null);
  const [savedGameId, setSavedGameId] = React.useState<string | null>(null);
  const [premove, setPremove] = React.useState<PremoveSpec | null>(null);
  const [hintArrow, setHintArrow] = React.useState<BoardArrow | null>(null);

  const workerRef = React.useRef<Worker | null>(null);
  const premoveRef = React.useRef<PremoveSpec | null>(null);
  premoveRef.current = premove;

  const ensureWorker = React.useCallback((): Promise<Worker> => {
    return new Promise((resolve) => {
      if (workerRef.current) return resolve(workerRef.current);
      const w = new Worker("/stockfish/stockfish-19-lite-single.js");
      w.onmessage = (ev) => {
        const line = String(ev.data || "");
        if (line.includes("uciok")) w.postMessage("isready");
        else if (line.includes("readyok")) {
          workerRef.current = w;
          resolve(w);
        }
      };
      w.postMessage("uci");
    });
  }, []);

  React.useEffect(() => {
    return () => {
      try {
        workerRef.current?.terminate();
      } catch {
        // ignore
      }
    };
  }, []);

  React.useEffect(() => {
    if (!confirmResignPending) return;
    const t = window.setTimeout(() => setConfirmResignPending(false), 3500);
    return () => window.clearTimeout(t);
  }, [confirmResignPending]);

  const saveCompletedBotGame = React.useCallback(
    async (result: string, termination: string) => {
      const c = chessRef.current;
      if (c.history().length < 2) return;
      c.setHeader("White", playerColor === "w" ? "Player" : `${selectedBot.name} (${selectedBot.elo})`);
      c.setHeader("Black", playerColor === "b" ? "Player" : `${selectedBot.name} (${selectedBot.elo})`);
      c.setHeader("Result", result);
      try {
        const res = await fetch("/api/games/bot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pgn: c.pgn(),
            finalFen: c.fen(),
            result,
            termination,
            playerColor,
            botName: `${selectedBot.name} (${selectedBot.elo})`,
            botElo: selectedBot.elo,
          }),
        });
        const data = await res.json();
        if (data.id) setSavedGameId(data.id);
      } catch {
        // ignore
      }
    },
    [playerColor, selectedBot]
  );

  const checkGameEnd = React.useCallback((): boolean => {
    const c = chessRef.current;
    if (c.isCheckmate()) {
      const winner = c.turn() === "w" ? "0-1" : "1-0";
      setStatus({ result: winner, text: "Checkmate" });
      playChessSound("gameEnd", muted, settings.soundVolume);
      saveCompletedBotGame(winner, "checkmate");
      return true;
    }
    if (c.isDraw()) {
      setStatus({ result: "1/2-1/2", text: c.isStalemate() ? "Stalemate" : "Draw" });
      playChessSound("gameEnd", muted, settings.soundVolume);
      saveCompletedBotGame("1/2-1/2", "draw");
      return true;
    }
    return false;
  }, [muted, settings.soundVolume, saveCompletedBotGame]);

  const askBotMove = React.useCallback(async () => {
    const c = chessRef.current;
    if (c.isGameOver()) return;
    setThinking(true);
    setHintArrow(null);

    const w = await ensureWorker();
    const bot = selectedBot;

    const bestUci = await new Promise<string | null>((resolve) => {
      const onMsg = (ev: MessageEvent) => {
        const line = String(ev.data || "");
        if (line.startsWith("bestmove ")) {
          w.removeEventListener("message", onMsg);
          const uci = line.split(/\s+/)[1];
          resolve(uci && uci !== "(none)" ? uci : null);
        }
      };
      w.addEventListener("message", onMsg);
      w.postMessage(`setoption name Skill Level value ${bot.skillLevel}`);
      w.postMessage(`setoption name MultiPV value 1`);
      w.postMessage(`position fen ${c.fen()}`);
      w.postMessage(`go depth ${bot.depth}`);
    });

    // Brief natural pause so moves feel responsive, not jarring
    await new Promise((r) => window.setTimeout(r, 220));
    setThinking(false);

    if (!bestUci || chessRef.current.isGameOver()) return;
    const m = chessRef.current.move({
      from: bestUci.slice(0, 2) as Square,
      to: bestUci.slice(2, 4) as Square,
      promotion: bestUci[4] || undefined,
    });
    if (!m) return;

    playChessSound(
      m.san.includes("+") || m.san.includes("#")
        ? "check"
        : m.captured
        ? "capture"
        : m.san.startsWith("O-O")
        ? "castle"
        : "move",
      muted,
      settings.soundVolume
    );
    setFen(chessRef.current.fen());
    setMoves((prev) => [...prev, { san: m.san, from: m.from, to: m.to }]);

    if (checkGameEnd()) return;

    // Execute queued premove if valid!
    const pm = premoveRef.current;
    if (pm) {
      setPremove(null);
      try {
        const pmMove = chessRef.current.move({
          from: pm.from,
          to: pm.to,
          promotion: pm.promotion || "q",
        });
        if (pmMove) {
          playChessSound(pmMove.captured ? "capture" : "move", muted, settings.soundVolume);
          setFen(chessRef.current.fen());
          setMoves((prev) => [...prev, { san: pmMove.san, from: pmMove.from, to: pmMove.to }]);
          if (!checkGameEnd()) {
            askBotMove();
          }
        }
      } catch {
        // illegal premove ignored cleanly
      }
    }
  }, [ensureWorker, selectedBot, muted, settings.soundVolume, checkGameEnd]);

  const startNewGame = (bot = selectedBot, color = playerColor) => {
    chessRef.current = new Chess();
    setFen(chessRef.current.fen());
    setMoves([]);
    setStatus(null);
    setSavedGameId(null);
    setPremove(null);
    setHintArrow(null);
    setConfirmResignPending(false);
    setSelectedBot(bot);
    setPlayerColor(color);
    setStarted(true);
    playChessSound("gameStart", muted, settings.soundVolume);
    if (color === "b") {
      window.setTimeout(() => askBotMove(), 250);
    }
  };

  const handlePlayerMove = (from: Square, to: Square, promotion?: string) => {
    if (status || thinking) return;
    const c = chessRef.current;
    if (c.turn() !== playerColor) return;
    const m = c.move({ from, to, promotion });
    if (!m) return;
    setHintArrow(null);
    playChessSound(
      m.san.includes("+") || m.san.includes("#")
        ? "check"
        : m.captured
        ? "capture"
        : m.san.startsWith("O-O")
        ? "castle"
        : "move",
      muted,
      settings.soundVolume
    );
    setFen(c.fen());
    setMoves((prev) => [...prev, { san: m.san, from: m.from, to: m.to }]);
    if (!checkGameEnd()) {
      askBotMove();
    }
  };

  const handleTakeback = () => {
    if (thinking || moves.length < 2) return;
    chessRef.current.undo();
    chessRef.current.undo();
    setFen(chessRef.current.fen());
    setMoves((prev) => prev.slice(0, -2));
    setStatus(null);
    setHintArrow(null);
  };

  const handleHint = async () => {
    if (thinking || status) return;
    const w = await ensureWorker();
    const uci = await new Promise<string | null>((resolve) => {
      const onMsg = (ev: MessageEvent) => {
        const line = String(ev.data || "");
        if (line.startsWith("bestmove ")) {
          w.removeEventListener("message", onMsg);
          resolve(line.split(/\s+/)[1] || null);
        }
      };
      w.addEventListener("message", onMsg);
      w.postMessage("setoption name Skill Level value 20");
      w.postMessage(`position fen ${chessRef.current.fen()}`);
      w.postMessage("go depth 12");
    });
    if (uci && uci.length >= 4) {
      setHintArrow({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        color: "#81b64c",
      });
    }
  };

  const lastMove = moves.length ? { from: moves[moves.length - 1].from, to: moves[moves.length - 1].to } : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,600px)_1fr] gap-6 items-start">
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-[var(--brand,#FF5A1F)]" />
            <span className="text-sm font-semibold text-white">{selectedBot.name}</span>
            <Badge variant="default" className="font-mono text-xs">
              {selectedBot.elo}
            </Badge>
            {thinking && <span className="font-mono text-xs text-zinc-500">thinking...</span>}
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
          flipped={playerColor === "b"}
          lastMove={lastMove}
          arrows={hintArrow ? [hintArrow] : []}
          interactive={started && !status}
          playerColor={playerColor}
          allowPremoves={true}
          premove={premove}
          muted={muted}
          onPremoveChange={setPremove}
          onMoveAttempt={handlePlayerMove}
        />

        {status && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/15 bg-[#0c0c0f] p-4">
            <div>
              <div className="text-sm font-semibold text-white">
                {status.text} ({status.result})
              </div>
              <div className="text-xs text-zinc-400">
                vs {selectedBot.name} ({selectedBot.elo})
              </div>
            </div>
            <div className="flex items-center gap-2">
              {savedGameId && (
                <Button asChild variant="brand" size="sm">
                  <Link href={`/review/${savedGameId}`}>
                    <SearchCheck className="h-3.5 w-3.5" />
                    <span>Game Review</span>
                  </Link>
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" onClick={() => startNewGame()}>
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Rematch</span>
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Right Bot Selector & Controls */}
      <Card>
        <CardContent className="space-y-5">
          <div>
            <h1 className="text-lg font-semibold text-white">
              {lang === "ru" ? "Игра против ботов Stockfish 19" : "Play vs Stockfish 19 Bots"}
            </h1>
            <p className="mt-1 text-xs text-zinc-400">
              {lang === "ru"
                ? "100% локально в браузере, с премувами, подсказками и бесплатным разбором после партии."
                : "100% local in-browser bots with premoves, hints, and 1-click Game Review."}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {BOTS.map((bot) => {
              const active = selectedBot.id === bot.id;
              return (
                <button
                  key={bot.id}
                  type="button"
                  onClick={() => setSelectedBot(bot)}
                  className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                    active
                      ? "border-[var(--brand,#FF5A1F)] bg-white/[0.06]"
                      : "border-white/[0.08] bg-[#09090b] hover:border-white/25"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">{bot.name}</span>
                    <span className="font-mono text-xs text-zinc-400">{bot.elo}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-400">
                    {lang === "ru" ? bot.descRu : bot.descEn}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={playerColor === "w" ? "default" : "outline"}
              size="sm"
              onClick={() => setPlayerColor("w")}
              className="flex-1"
            >
              White
            </Button>
            <Button
              type="button"
              variant={playerColor === "b" ? "default" : "outline"}
              size="sm"
              onClick={() => setPlayerColor("b")}
              className="flex-1"
            >
              Black
            </Button>
          </div>

          <Button type="button" variant="brand" onClick={() => startNewGame()} className="w-full">
            {started ? "Restart vs " + selectedBot.name : "Start Game vs " + selectedBot.name}
          </Button>

          {started && !status && (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-white/[0.08]">
              <Button type="button" variant="outline" size="sm" onClick={handleHint} className="h-8 text-xs">
                <Lightbulb className="h-3.5 w-3.5" />
                <span>Hint</span>
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={handleTakeback} className="h-8 text-xs">
                <Undo2 className="h-3.5 w-3.5" />
                <span>Takeback</span>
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
                  const res = playerColor === "w" ? "0-1" : "1-0";
                  setStatus({ result: res, text: "Resigned" });
                  playChessSound("gameEnd", muted, settings.soundVolume);
                  saveCompletedBotGame(res, "resignation");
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
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
