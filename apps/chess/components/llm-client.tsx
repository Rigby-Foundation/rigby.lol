"use client";

import * as React from "react";
import Link from "next/link";
import { Chess, type Color, type Square } from "chess.js";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cpu,
  Flag,
  MessageSquare,
  Pause,
  Play,
  PlugZap,
  RefreshCw,
  RotateCcw,
  SearchCheck,
  Sparkles,
  Undo2,
  User,
  Zap,
} from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Checkbox } from "@rigby/ui/components/checkbox";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rigby/ui/components/select";
import {
  applyInsaneMove,
  buildChessSystemPrompt,
  buildChessUserPrompt,
  buildInsaneSystemPrompt,
  buildInsaneUserPrompt,
  fetchLocalBrowserLlm,
  isLocalBrowserUrl,
  LLM_PROVIDERS,
  resolveLlmMove,
  type LlmConfig,
  type LlmPersonalityId,
  type LlmProviderId,
} from "@/lib/llm-chess";
import { BOARD_THEMES, nextBoardTheme } from "@/lib/settings";
import { playChessSound } from "@/lib/sounds";
import { type BoardArrow, ChessBoard, type PremoveSpec } from "./chess-board";
import { useChessPlatform } from "./platform-shell";

interface MoveLogEntry {
  ply: number;
  san: string;
  by: "player" | "ai" | "bot";
  actorLabel?: string;
  comment?: string;
  retries?: number;
  latencyMs?: number;
  cheatBadge?: string;
}

interface StockfishOpponent {
  id: string;
  name: string;
  elo: number;
  skillLevel: number;
  depth: number;
}

const STOCKFISH_OPPONENTS: StockfishOpponent[] = [
  { id: "sprout", name: "Sprout", elo: 450, skillLevel: 0, depth: 2 },
  { id: "club", name: "Club", elo: 900, skillLevel: 3, depth: 4 },
  { id: "tactician", name: "Tactician", elo: 1350, skillLevel: 7, depth: 7 },
  { id: "candidate", name: "Candidate", elo: 1750, skillLevel: 12, depth: 10 },
  { id: "master", name: "Master", elo: 2150, skillLevel: 16, depth: 13 },
  { id: "rigby", name: "Rigby 19", elo: 2600, skillLevel: 20, depth: 15 },
];

type MatchMode = "human_vs_ai" | "ai_vs_bot";

const SESSION_CONFIG_KEY = "rigby_chess_llm_cfg_v1";

export function LlmClient() {
  const { lang, muted, settings, updateSettings } = useChessPlatform();

  const [config, setConfig] = React.useState<LlmConfig>({
    provider: "openai",
    baseUrl: "https://api.openai.com/v1",
    apiKey: "",
    model: "gpt-4o-mini",
    personality: "gm",
    temperature: 0.35,
    ollamaThink: false,
    insaneMode: false,
  });
  const [rememberSession, setRememberSession] = React.useState(true);
  const [matchMode, setMatchMode] = React.useState<MatchMode>("human_vs_ai");
  const [selectedBotId, setSelectedBotId] = React.useState<string>("tactician");
  const [playerColor, setPlayerColor] = React.useState<Color>("w");
  const [paused, setPaused] = React.useState(false);

  const selectedBot =
    STOCKFISH_OPPONENTS.find((b) => b.id === selectedBotId) || STOCKFISH_OPPONENTS[2];
  const workerRef = React.useRef<Worker | null>(null);
  const pausedRef = React.useRef(false);
  pausedRef.current = paused;
  const matchModeRef = React.useRef<MatchMode>(matchMode);
  matchModeRef.current = matchMode;
  const selectedBotRef = React.useRef<StockfishOpponent>(selectedBot);
  selectedBotRef.current = selectedBot;

  const chessRef = React.useRef<Chess>(new Chess());
  const fenStackRef = React.useRef<string[]>([new Chess().fen()]);
  const plyCountRef = React.useRef(0);
  const [fen, setFen] = React.useState(chessRef.current.fen());
  const [moves, setMoves] = React.useState<{ san: string; from: Square; to: Square }[]>([]);
  const [log, setLog] = React.useState<MoveLogEntry[]>([]);
  const [started, setStarted] = React.useState(false);
  const [thinking, setThinking] = React.useState(false);
  const [status, setStatus] = React.useState<{ result: string; text: string } | null>(null);
  const [savedGameId, setSavedGameId] = React.useState<string | null>(null);
  const [premove, setPremove] = React.useState<PremoveSpec | null>(null);
  const [confirmResignPending, setConfirmResignPending] = React.useState(false);

  const [aiError, setAiError] = React.useState<string | null>(null);
  const [latestComment, setLatestComment] = React.useState<string | null>(null);
  const [chaosBanner, setChaosBanner] = React.useState<string | null>(null);
  const [chaosArrow, setChaosArrow] = React.useState<BoardArrow | null>(null);
  const [cheatsTotal, setCheatsTotal] = React.useState(0);
  const cheatsTotalRef = React.useRef(0);
  cheatsTotalRef.current = cheatsTotal;
  const [illegalRetriesTotal, setIllegalRetriesTotal] = React.useState(0);
  const [lastLatencyMs, setLastLatencyMs] = React.useState<number | null>(null);
  const [testingConn, setTestingConn] = React.useState(false);
  const [testResult, setTestResult] = React.useState<{ ok: boolean; msg: string } | null>(null);

  const premoveRef = React.useRef<PremoveSpec | null>(null);
  premoveRef.current = premove;
  const gameSessionRef = React.useRef(0);
  const triggerNextTurnRef = React.useRef<() => void>(() => {});

  const ensureStockfishWorker = React.useCallback((): Promise<Worker> => {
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

  // Restore non-persistent session config if saved
  React.useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(SESSION_CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LlmConfig>;
        setConfig((prev) => ({ ...prev, ...parsed }));
      }
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    try {
      if (rememberSession) {
        window.sessionStorage.setItem(SESSION_CONFIG_KEY, JSON.stringify(config));
      } else {
        window.sessionStorage.removeItem(SESSION_CONFIG_KEY);
      }
    } catch {
      // ignore
    }
  }, [config, rememberSession]);

  React.useEffect(() => {
    if (!confirmResignPending) return;
    const t = window.setTimeout(() => setConfirmResignPending(false), 3500);
    return () => window.clearTimeout(t);
  }, [confirmResignPending]);

  const selectProvider = (id: LlmProviderId) => {
    const preset = LLM_PROVIDERS.find((p) => p.id === id);
    if (!preset) return;
    setTestResult(null);
    setAiError(null);
    setConfig((prev) => ({
      ...prev,
      provider: id,
      baseUrl: preset.defaultBaseUrl,
      model: preset.defaultModel,
    }));
  };

  const callProviderOnce = React.useCallback(
    async (systemPrompt: string, userPrompt: string): Promise<string> => {
      const useDirectLocal =
        config.provider === "ollama" ||
        (config.provider === "custom" && isLocalBrowserUrl(config.baseUrl));

      if (useDirectLocal) {
        return fetchLocalBrowserLlm({
          baseUrl: config.baseUrl,
          apiKey: config.apiKey,
          model: config.model,
          systemPrompt,
          userPrompt,
          temperature: config.temperature,
          ollamaThink: config.ollamaThink,
        });
      }

      const res = await fetch("/api/llm/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: config.provider,
          baseUrl: config.baseUrl,
          apiKey: config.apiKey,
          model: config.model,
          systemPrompt,
          userPrompt,
          temperature: config.temperature,
        }),
      });
      const data = (await res.json()) as { text?: string; error?: string };
      if (!res.ok || !data.text) {
        throw new Error(data.error || "Empty response from LLM");
      }
      return data.text;
    },
    [config]
  );

  const saveCompletedAiGame = React.useCallback(
    async (result: string, termination: string) => {
      // Games with reality-warping cheats don't have standard PGNs for Stockfish review
      if (cheatsTotalRef.current > 0) return;
      const c = chessRef.current;
      if (c.history().length < 2) return;
      const aiLabel = `AI: ${config.model || config.provider}`;
      const oppLabel =
        matchModeRef.current === "ai_vs_bot"
          ? `${selectedBotRef.current.name} (${selectedBotRef.current.elo})`
          : "Player";
      c.setHeader("White", playerColor === "w" ? oppLabel : aiLabel);
      c.setHeader("Black", playerColor === "b" ? oppLabel : aiLabel);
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
            botName: matchModeRef.current === "ai_vs_bot" ? `${aiLabel} vs ${oppLabel}` : aiLabel,
            botElo: selectedBotRef.current.elo,
          }),
        });
        const data = await res.json();
        if (data.id) setSavedGameId(data.id);
      } catch {
        // ignore
      }
    },
    [playerColor, config.model, config.provider]
  );

  const checkGameOver = React.useCallback((): boolean => {
    const c = chessRef.current;
    if (!c.isGameOver()) return false;
    let result = "1/2-1/2";
    let text = lang === "ru" ? "Ничья" : "Draw";
    let termination = "draw";
    if (c.isCheckmate()) {
      const winnerColor = c.turn() === "w" ? "b" : "w";
      result = winnerColor === "w" ? "1-0" : "0-1";
      if (matchModeRef.current === "ai_vs_bot") {
        const aiColor: Color = playerColor === "w" ? "b" : "w";
        text =
          winnerColor === aiColor
            ? lang === "ru"
              ? `Мат — ИИ (${config.model || "LLM"}) победил!`
              : `Checkmate — AI (${config.model || "LLM"}) wins!`
            : lang === "ru"
              ? `Мат — ${selectedBotRef.current.name} победил!`
              : `Checkmate — ${selectedBotRef.current.name} wins!`;
      } else {
        text =
          winnerColor === playerColor
            ? lang === "ru"
              ? "Мат — вы победили!"
              : "Checkmate — you win!"
            : lang === "ru"
              ? "Мат — ИИ победил"
              : "Checkmate — AI wins";
      }
      termination = "checkmate";
    } else if (c.isStalemate()) {
      text = lang === "ru" ? "Пат" : "Stalemate";
      termination = "stalemate";
    } else if (c.isThreefoldRepetition()) {
      text = lang === "ru" ? "Троекратное повторение" : "Threefold repetition";
      termination = "repetition";
    } else if (c.isInsufficientMaterial()) {
      text = lang === "ru" ? "Недостаточно материала" : "Insufficient material";
      termination = "insufficient";
    }
    setStatus({ result, text });
    playChessSound("gameEnd", muted, settings.soundVolume);
    saveCompletedAiGame(result, termination);
    return true;
  }, [config.model, lang, muted, playerColor, saveCompletedAiGame, settings.soundVolume]);

  const requestStockfishBotMove = React.useCallback(async () => {
    const c = chessRef.current;
    if (c.isGameOver() || pausedRef.current) return;
    const sessionToken = gameSessionRef.current;
    const bot = selectedBotRef.current;

    setThinking(true);
    try {
      const w = await ensureStockfishWorker();
      if (gameSessionRef.current !== sessionToken || pausedRef.current) {
        setThinking(false);
        return;
      }

      const bestUci = await new Promise<string | null>((resolve) => {
        const handler = (ev: MessageEvent) => {
          const line = String(ev.data || "");
          if (line.startsWith("bestmove")) {
            w.removeEventListener("message", handler);
            const parts = line.split(/\s+/);
            resolve(parts[1] && parts[1] !== "(none)" ? parts[1] : null);
          }
        };
        w.addEventListener("message", handler);
        w.postMessage(`setoption name Skill Level value ${bot.skillLevel}`);
        w.postMessage(`position fen ${c.fen()}`);
        w.postMessage(`go depth ${bot.depth}`);
      });

      if (gameSessionRef.current !== sessionToken || pausedRef.current) {
        setThinking(false);
        return;
      }

      let moved = null;
      if (bestUci && bestUci.length >= 4) {
        try {
          moved = c.move({
            from: bestUci.slice(0, 2) as Square,
            to: bestUci.slice(2, 4) as Square,
            promotion: (bestUci[4] as "q" | "r" | "b" | "n" | undefined) || "q",
          });
        } catch {
          moved = null;
        }
      }
      if (!moved) {
        const fallbackMoves = c.moves({ verbose: true });
        if (fallbackMoves.length > 0) {
          const pick = fallbackMoves[Math.floor(Math.random() * fallbackMoves.length)];
          moved = c.move({ from: pick.from, to: pick.to, promotion: pick.promotion });
        }
      }

      if (moved) {
        plyCountRef.current += 1;
        fenStackRef.current.push(c.fen());
        setChaosArrow(null);
        setFen(c.fen());
        setMoves((prev) => [...prev, { san: moved.san, from: moved.from, to: moved.to }]);
        setLog((prev) => [
          {
            ply: plyCountRef.current,
            san: moved.san,
            by: "bot",
            actorLabel: `${bot.name} (${bot.elo})`,
          },
          ...prev,
        ]);
        playChessSound(
          c.inCheck() ? "check" : moved.captured ? "capture" : "move",
          muted,
          settings.soundVolume
        );
      }

      setThinking(false);
      if (checkGameOver()) return;

      if (!pausedRef.current && gameSessionRef.current === sessionToken) {
        window.setTimeout(() => triggerNextTurnRef.current(), 350);
      }
    } catch {
      if (gameSessionRef.current === sessionToken) setThinking(false);
    }
  }, [checkGameOver, ensureStockfishWorker, muted, settings.soundVolume]);

  const requestAiMove = React.useCallback(async () => {
    const c = chessRef.current;
    if (c.isGameOver()) return;
    const sessionToken = gameSessionRef.current;

    setThinking(true);
    setAiError(null);
    const t0 = Date.now();

    try {
      const currentFen = c.fen();
      const aiColor: Color = c.turn();
      const legalMoves = c.moves();
      const sideToMove = aiColor === "w" ? "White" : "Black";
      const recentPgn = moves.map((m) => m.san).join(" ");

      let appliedSan = "";
      let appliedFrom: Square = "e2";
      let appliedTo: Square = "e4";
      let appliedCaptured = false;
      let chosenComment = "";
      let cheatBadge: string | undefined;
      let retries = 0;

      if (config.insaneMode) {
        const insaneSys = buildInsaneSystemPrompt(config.personality, lang);
        const insaneUser = buildInsaneUserPrompt({
          fen: currentFen,
          pgn: recentPgn,
          sideToMove,
          legalSanMoves: legalMoves,
        });

        let insaneOutcome = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          if (gameSessionRef.current !== sessionToken) return;
          const rawText = await callProviderOnce(insaneSys, insaneUser);
          insaneOutcome = applyInsaneMove(rawText, currentFen, aiColor);
          if (insaneOutcome) break;
          // If it tried something invalid (e.g. ignoring check), try parsing a normal move from it
          const normalTry = resolveLlmMove(rawText, currentFen);
          if (normalTry.move) {
            const moved = c.move({
              from: normalTry.move.from,
              to: normalTry.move.to,
              promotion: normalTry.move.promotion,
            });
            insaneOutcome = {
              ok: true,
              isCheat: false,
              actionType: "normal" as const,
              label: moved.san,
              comment: normalTry.comment,
              nextFen: c.fen(),
              from: moved.from,
              to: moved.to,
              captured: Boolean(moved.captured),
              rawCandidate: moved.san,
            };
            break;
          }
          retries++;
        }

        if (gameSessionRef.current !== sessionToken) return;

        if (!insaneOutcome) {
          const allVerbose = c.moves({ verbose: true });
          const fallback = allVerbose[Math.floor(Math.random() * allVerbose.length)];
          const moved = c.move({
            from: fallback.from,
            to: fallback.to,
            promotion: fallback.promotion,
          });
          appliedSan = moved.san;
          appliedFrom = moved.from;
          appliedTo = moved.to;
          appliedCaptured = Boolean(moved.captured);
          chosenComment =
            lang === "ru"
              ? "(Реальность дала сбой — сыгран случайный ход)"
              : "(Reality glitch — played fallback move)";
          setChaosBanner(null);
          setChaosArrow(null);
        } else {
          chessRef.current = new Chess(insaneOutcome.nextFen, { skipValidation: true });
          appliedSan = insaneOutcome.label;
          appliedFrom = insaneOutcome.from;
          appliedTo = insaneOutcome.to;
          appliedCaptured = Boolean(insaneOutcome.captured);
          chosenComment = insaneOutcome.comment;
          cheatBadge = insaneOutcome.cheatBadge;
          if (insaneOutcome.isCheat && insaneOutcome.cheatBadge) {
            setCheatsTotal((n) => n + 1);
            setChaosBanner(insaneOutcome.cheatBadge);
            setChaosArrow(
              insaneOutcome.from !== insaneOutcome.to
                ? {
                    from: insaneOutcome.from,
                    to: insaneOutcome.to,
                    color: "#c084fc",
                    opacity: 0.9,
                  }
                : null
            );
          } else {
            setChaosBanner(null);
            setChaosArrow(null);
          }
        }
      } else {
        setChaosBanner(null);
        setChaosArrow(null);
        const systemPrompt = buildChessSystemPrompt(config.personality, lang);
        let chosenMove = null;
        let retryFeedback: string | undefined;

        for (let attempt = 0; attempt < 3; attempt++) {
          if (gameSessionRef.current !== sessionToken) return;
          const userPrompt = buildChessUserPrompt({
            fen: currentFen,
            pgn: recentPgn,
            sideToMove,
            legalSanMoves: legalMoves,
            retryFeedback,
          });
          const rawText = await callProviderOnce(systemPrompt, userPrompt);
          const resolved = resolveLlmMove(rawText, currentFen);
          if (resolved.move) {
            chosenMove = resolved.move;
            chosenComment = resolved.comment;
            break;
          }
          retries++;
          retryFeedback = `Your previous answer "${resolved.rawCandidate}" is NOT a legal move. Pick strictly one exact string from: ${legalMoves.join(", ")}`;
        }

        if (gameSessionRef.current !== sessionToken) return;

        if (!chosenMove) {
          const allVerbose = c.moves({ verbose: true });
          chosenMove = allVerbose[Math.floor(Math.random() * allVerbose.length)];
          chosenComment =
            lang === "ru"
              ? "(ИИ сделал 3 невозможных хода подряд — сыгран случайный легальный ход)"
              : "(LLM hallucinated 3 illegal moves in a row — forced random legal fallback)";
        }

        const moved = c.move({
          from: chosenMove.from,
          to: chosenMove.to,
          promotion: chosenMove.promotion,
        });
        appliedSan = moved.san;
        appliedFrom = moved.from;
        appliedTo = moved.to;
        appliedCaptured = Boolean(moved.captured);
      }

      const latency = Date.now() - t0;
      const updatedChess = chessRef.current;
      plyCountRef.current += 1;
      fenStackRef.current.push(updatedChess.fen());

      setLastLatencyMs(latency);
      if (retries > 0) setIllegalRetriesTotal((n) => n + retries);
      if (chosenComment) setLatestComment(chosenComment);

      setFen(updatedChess.fen());
      setMoves((prev) => [...prev, { san: appliedSan, from: appliedFrom, to: appliedTo }]);
      setLog((prev) => [
        {
          ply: plyCountRef.current,
          san: appliedSan,
          by: "ai",
          comment: chosenComment || undefined,
          retries,
          latencyMs: latency,
          cheatBadge,
        },
        ...prev,
      ]);

      playChessSound(
        updatedChess.inCheck() ? "check" : appliedCaptured || cheatBadge ? "capture" : "move",
        muted,
        settings.soundVolume
      );
      setThinking(false);

      if (checkGameOver()) return;

      if (matchModeRef.current === "ai_vs_bot") {
        if (!pausedRef.current && gameSessionRef.current === sessionToken) {
          window.setTimeout(() => void requestStockfishBotMove(), 380);
        }
        return;
      }

      // Execute queued premove if still legal (human vs AI)
      const pm = premoveRef.current;
      if (pm && updatedChess.turn() === playerColor) {
        setPremove(null);
        try {
          const pmResult = updatedChess.move({
            from: pm.from,
            to: pm.to,
            promotion: pm.promotion || "q",
          });
          if (pmResult) {
            plyCountRef.current += 1;
            fenStackRef.current.push(updatedChess.fen());
            setFen(updatedChess.fen());
            setMoves((prev) => [
              ...prev,
              { san: pmResult.san, from: pmResult.from, to: pmResult.to },
            ]);
            setLog((prev) => [
              { ply: plyCountRef.current, san: pmResult.san, by: "player" },
              ...prev,
            ]);
            playChessSound(
              updatedChess.inCheck() ? "check" : pmResult.captured ? "capture" : "move",
              muted,
              settings.soundVolume
            );
            if (!checkGameOver()) {
              window.setTimeout(() => void requestAiMove(), 180);
            }
          }
        } catch {
          // premove illegal in new position
        }
      }
    } catch (err) {
      if (gameSessionRef.current !== sessionToken) return;
      setThinking(false);
      setAiError(err instanceof Error ? err.message : "LLM request failed");
    }
  }, [
    callProviderOnce,
    checkGameOver,
    config.insaneMode,
    config.personality,
    lang,
    moves,
    muted,
    playerColor,
    requestStockfishBotMove,
    settings.soundVolume,
  ]);

  triggerNextTurnRef.current = () => {
    const c = chessRef.current;
    if (c.isGameOver() || pausedRef.current) return;
    if (matchModeRef.current === "ai_vs_bot") {
      if (c.turn() === playerColor) {
        void requestStockfishBotMove();
      } else {
        void requestAiMove();
      }
    }
  };

  const startNewGame = (color: Color = playerColor) => {
    const preset = LLM_PROVIDERS.find((p) => p.id === config.provider);
    if (preset?.needsKey && !config.apiKey.trim()) {
      setAiError(
        lang === "ru"
          ? `Введите API ключ для ${preset.label}`
          : `Enter an API key for ${preset.label}`
      );
      return;
    }
    if (!config.model.trim()) {
      setAiError(lang === "ru" ? "Укажите название модели" : "Enter a model ID");
      return;
    }

    gameSessionRef.current += 1;
    chessRef.current = new Chess();
    fenStackRef.current = [chessRef.current.fen()];
    plyCountRef.current = 0;
    setPlayerColor(color);
    setPaused(false);
    pausedRef.current = false;
    setFen(chessRef.current.fen());
    setMoves([]);
    setLog([]);
    setStatus(null);
    setSavedGameId(null);
    setPremove(null);
    setAiError(null);
    setLatestComment(null);
    setChaosBanner(null);
    setChaosArrow(null);
    setCheatsTotal(0);
    setIllegalRetriesTotal(0);
    setLastLatencyMs(null);
    setStarted(true);
    setThinking(false);

    if (matchMode === "ai_vs_bot") {
      // In AI vs Bot, `playerColor` is the Stockfish Bot's color and the opposite color is the LLM's color
      if (color === "w") {
        window.setTimeout(() => void requestStockfishBotMove(), 200);
      } else {
        window.setTimeout(() => void requestAiMove(), 200);
      }
    } else if (color === "b") {
      window.setTimeout(() => void requestAiMove(), 150);
    }
  };

  const handlePlayerMove = (from: Square, to: Square, promotion?: string): boolean => {
    const c = chessRef.current;
    if (!started || status || thinking || c.turn() !== playerColor) return false;
    try {
      const moved = c.move({ from, to, promotion: promotion || "q" });
      if (!moved) return false;
      plyCountRef.current += 1;
      fenStackRef.current.push(c.fen());
      setChaosArrow(null);
      setFen(c.fen());
      setMoves((prev) => [...prev, { san: moved.san, from: moved.from, to: moved.to }]);
      setLog((prev) => [{ ply: plyCountRef.current, san: moved.san, by: "player" }, ...prev]);
      playChessSound(
        c.inCheck() ? "check" : moved.captured ? "capture" : "move",
        muted,
        settings.soundVolume
      );
      if (!checkGameOver()) {
        window.setTimeout(() => void requestAiMove(), 160);
      }
      return true;
    } catch {
      return false;
    }
  };

  const handleTakeback = () => {
    if (!started || status || thinking || fenStackRef.current.length <= 1) return;
    // Pop back to player's turn (usually 2 plies, or 1 if player moved last)
    let pops = 1;
    if (chessRef.current.turn() === playerColor && fenStackRef.current.length > 2) {
      pops = 2;
    }
    for (let i = 0; i < pops && fenStackRef.current.length > 1; i++) {
      fenStackRef.current.pop();
      plyCountRef.current = Math.max(0, plyCountRef.current - 1);
    }
    const prevFen = fenStackRef.current[fenStackRef.current.length - 1];
    chessRef.current = new Chess(prevFen, { skipValidation: true });
    setFen(prevFen);
    setMoves((prev) => prev.slice(0, plyCountRef.current));
    setLog((prev) => prev.filter((e) => e.ply <= plyCountRef.current));
    setChaosBanner(null);
    setChaosArrow(null);
    setPremove(null);
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setTestResult(null);
    setAiError(null);
    const t0 = Date.now();
    try {
      const startFen = new Chess().fen();
      const raw = await callProviderOnce(
        buildChessSystemPrompt("gm", lang),
        buildChessUserPrompt({
          fen: startFen,
          pgn: "",
          sideToMove: "White",
          legalSanMoves: new Chess().moves(),
        })
      );
      const res = resolveLlmMove(raw, startFen);
      const ms = Date.now() - t0;
      if (res.move) {
        setTestResult({
          ok: true,
          msg: `OK (${ms}ms) — chose ${res.move.san}`,
        });
      } else {
        setTestResult({
          ok: false,
          msg: `Connected (${ms}ms), but returned non-move: "${res.rawCandidate}"`,
        });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        msg: err instanceof Error ? err.message : "Connection failed",
      });
    } finally {
      setTestingConn(false);
    }
  };

  const lastMove =
    moves.length > 0
      ? { from: moves[moves.length - 1].from, to: moves[moves.length - 1].to }
      : null;

  const activePreset = LLM_PROVIDERS.find((p) => p.id === config.provider) || LLM_PROVIDERS[0];
  const showBaseUrlInput = config.provider === "ollama" || config.provider === "custom";
  const isLocalOllama =
    (config.provider === "ollama" || config.provider === "custom") &&
    /:11434\b/.test(config.baseUrl);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-[minmax(0,560px)_1fr] gap-6 items-start">
      {/* Left Board Column */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-4 w-4 text-[var(--brand,#FF5A1F)] shrink-0" />
            <span className="font-semibold text-white text-sm truncate">
              {config.model || activePreset.label}
            </span>
            <Badge variant="muted" className="font-mono text-[10px] shrink-0">
              {activePreset.label}
            </Badge>
            {thinking && (
              <Badge variant="default" className="animate-pulse text-[10px] shrink-0">
                {lang === "ru" ? "Думает..." : "Thinking..."}
              </Badge>
            )}
            {!thinking && lastLatencyMs !== null && (
              <span className="hidden sm:inline font-mono text-[11px] text-zinc-500">
                {(lastLatencyMs / 1000).toFixed(1)}s
              </span>
            )}
            {cheatsTotal > 0 && (
              <Badge variant="muted" className="font-mono text-[10px] text-purple-300 border-purple-500/40 bg-purple-500/15">
                ⚡ {cheatsTotal} {lang === "ru" ? "читов" : cheatsTotal === 1 ? "cheat" : "cheats"}
              </Badge>
            )}
            {illegalRetriesTotal > 0 && (
              <Badge variant="muted" className="font-mono text-[10px] text-amber-300 border-amber-500/30">
                {illegalRetriesTotal} {lang === "ru" ? "невозм." : "illegal"}
              </Badge>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => updateSettings({ boardTheme: nextBoardTheme(settings.boardTheme) })}
            className="h-7 text-xs shrink-0"
            title="Cycle board theme"
          >
            {lang === "ru"
              ? BOARD_THEMES[settings.boardTheme].nameRu
              : BOARD_THEMES[settings.boardTheme].nameEn}
          </Button>
        </div>

        {/* Insane Mode Chaos Alert */}
        {chaosBanner && (
          <div className="flex items-center gap-2 rounded-xl border border-purple-500/40 bg-purple-500/15 px-3.5 py-2 text-xs font-mono font-semibold text-purple-200">
            <Zap className="h-4 w-4 text-purple-300 shrink-0" />
            <span>{chaosBanner}</span>
          </div>
        )}

        {/* Live AI Commentary Bubble */}
        {latestComment && (
          <div className="flex items-start gap-2.5 rounded-xl border border-white/[0.08] bg-[#0e0e12] px-3.5 py-2.5 text-xs text-zinc-200">
            <MessageSquare className="h-3.5 w-3.5 text-[var(--brand,#FF5A1F)] shrink-0 mt-0.5" />
            <p className="leading-relaxed">“{latestComment}”</p>
          </div>
        )}

        <ChessBoard
          fen={fen}
          flipped={playerColor === "b"}
          lastMove={lastMove}
          arrows={chaosArrow ? [chaosArrow] : []}
          interactive={matchMode === "human_vs_ai" && started && !status && !thinking}
          playerColor={matchMode === "human_vs_ai" ? playerColor : null}
          allowPremoves={matchMode === "human_vs_ai"}
          premove={premove}
          muted={muted}
          onPremoveChange={setPremove}
          onMoveAttempt={handlePlayerMove}
        />

        {matchMode === "ai_vs_bot" && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#0c0c0f] px-3 py-2 text-xs text-zinc-300">
            <span className="flex items-center gap-2">
              <Bot className="h-3.5 w-3.5 text-zinc-400" />
              <span className="font-semibold text-white">{selectedBot.name}</span>
              <span className="font-mono text-zinc-500">({selectedBot.elo} Elo)</span>
              <span className="text-zinc-500">
                · {playerColor === "w" ? (lang === "ru" ? "Белые" : "White") : (lang === "ru" ? "Чёрные" : "Black")}
              </span>
            </span>
            {started && !status && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const nextPaused = !paused;
                  setPaused(nextPaused);
                  pausedRef.current = nextPaused;
                  if (!nextPaused && !thinking) {
                    window.setTimeout(() => triggerNextTurnRef.current(), 120);
                  }
                }}
                className="h-7 text-xs"
              >
                {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                <span>
                  {paused
                    ? lang === "ru"
                      ? "Продолжить"
                      : "Resume"
                    : lang === "ru"
                      ? "Пауза"
                      : "Pause"}
                </span>
              </Button>
            )}
          </div>
        )}

        {aiError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            <span className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
              <span className="break-words">{aiError}</span>
            </span>
            {started && !status && chessRef.current.turn() !== playerColor && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void requestAiMove()}
                className="h-7 text-xs shrink-0"
              >
                <RefreshCw className="h-3 w-3" />
                <span>{lang === "ru" ? "Повторить ход ИИ" : "Retry AI Move"}</span>
              </Button>
            )}
          </div>
        )}

        {status && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/15 bg-[#0c0c0f] p-4">
            <div>
              <div className="text-sm font-semibold text-white">
                {status.text} ({status.result})
              </div>
              <div className="text-xs text-zinc-400">
                vs {config.model} · {illegalRetriesTotal}{" "}
                {lang === "ru" ? "нелегальных попыток" : "illegal move retries"}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {savedGameId && (
                <Button asChild variant="brand" size="sm">
                  <Link href={`/review/${savedGameId}`}>
                    <SearchCheck className="h-3.5 w-3.5" />
                    <span>{lang === "ru" ? "Разбор партии" : "Game Review"}</span>
                  </Link>
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" onClick={() => startNewGame()}>
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{lang === "ru" ? "Реванш" : "Rematch"}</span>
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Right Configuration & Commentary Column */}
      <div className="space-y-4">
        <Card>
          <CardContent className="space-y-4">
            <div>
              <h1 className="text-lg font-semibold text-white flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[var(--brand,#FF5A1F)]" />
                <span>{lang === "ru" ? "Игра против ИИ (LLM)" : "Play vs Any AI (LLM)"}</span>
              </h1>
              <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
                {lang === "ru"
                  ? "Подключите OpenAI, Gemini, Claude, OpenRouter или свой локальный Ollama. Ключи не сохраняются на сервере; нелегальные ходы автоматически переспрашиваются."
                  : "Plug in OpenAI, Gemini, Claude, OpenRouter, or your own local Ollama. Keys are never stored on the server; illegal moves are auto-retried and tracked."}
              </p>
            </div>

            {/* Match Mode: Human vs AI or AI vs Stockfish Bot */}
            <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-white/[0.08] bg-[#09090b] p-1">
              <button
                type="button"
                onClick={() => {
                  gameSessionRef.current += 1;
                  setThinking(false);
                  setStarted(false);
                  setMatchMode("human_vs_ai");
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  matchMode === "human_vs_ai"
                    ? "bg-white/[0.12] text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <User className="h-3.5 w-3.5" />
                <span>{lang === "ru" ? "Вы vs ИИ" : "You vs AI"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  gameSessionRef.current += 1;
                  setThinking(false);
                  setStarted(false);
                  setMatchMode("ai_vs_bot");
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  matchMode === "ai_vs_bot"
                    ? "bg-[var(--brand,#FF5A1F)] text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Bot className="h-3.5 w-3.5" />
                <span>{lang === "ru" ? "ИИ vs Бот" : "AI vs Bot"}</span>
              </button>
            </div>

            {matchMode === "ai_vs_bot" && (
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400">
                  {lang === "ru" ? "Противник Stockfish 19" : "Stockfish 19 Opponent"}
                </Label>
                <Select value={selectedBotId} onValueChange={setSelectedBotId}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STOCKFISH_OPPONENTS.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name} ({b.elo} Elo)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Provider Picker */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {LLM_PROVIDERS.map((p) => {
                const active = config.provider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => selectProvider(p.id)}
                    className={`rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? "border-[var(--brand,#FF5A1F)] bg-white/[0.08] text-white"
                        : "border-white/[0.08] bg-[#09090b] text-zinc-400 hover:border-white/25 hover:text-zinc-200"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            {/* Endpoint / Model / Key */}
            <div className="space-y-3">
              {showBaseUrlInput && (
                <div className="space-y-1.5">
                  <Label htmlFor="llm-base-url" className="text-xs text-zinc-400">
                    {config.provider === "ollama"
                      ? lang === "ru"
                        ? "Локальный URL (вызывается напрямую из браузера)"
                        : "Local URL (called directly from your browser)"
                      : lang === "ru"
                        ? "OpenAI-совместимый HTTPS URL"
                        : "OpenAI-Compatible HTTPS Base URL"}
                  </Label>
                  <Input
                    id="llm-base-url"
                    value={config.baseUrl}
                    onChange={(e) => setConfig({ ...config, baseUrl: e.target.value })}
                    placeholder={activePreset.defaultBaseUrl}
                    className="font-mono text-xs bg-[#09090b] border-white/10"
                  />
                  {config.provider === "ollama" && (
                    <p className="text-[11px] text-zinc-500">
                      {lang === "ru"
                        ? "Запустите Ollama с OLLAMA_ORIGINS=* чтобы браузер мог обращаться к localhost:11434."
                        : "Run Ollama with OLLAMA_ORIGINS=* so your browser can reach localhost:11434 directly."}
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="llm-model" className="text-xs text-zinc-400">
                    {lang === "ru" ? "Модель" : "Model ID"}
                  </Label>
                  <Input
                    id="llm-model"
                    value={config.model}
                    onChange={(e) => setConfig({ ...config, model: e.target.value })}
                    placeholder={activePreset.placeholderModel}
                    className="font-mono text-xs bg-[#09090b] border-white/10"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="llm-key" className="text-xs text-zinc-400">
                    API Key {!activePreset.needsKey && (lang === "ru" ? "(опционально)" : "(optional)")}
                  </Label>
                  <Input
                    id="llm-key"
                    type="password"
                    value={config.apiKey}
                    onChange={(e) => setConfig({ ...config, apiKey: e.target.value })}
                    placeholder={activePreset.needsKey ? "sk-... / AIza..." : "Optional"}
                    className="font-mono text-xs bg-[#09090b] border-white/10"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-400">
                    {lang === "ru" ? "Стиль и комментарии" : "Playstyle & Banter"}
                  </Label>
                  <Select
                    value={config.personality}
                    onValueChange={(v) =>
                      setConfig({ ...config, personality: v as LlmPersonalityId })
                    }
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="gm">
                        {lang === "ru" ? "Гроссмейстер (макс. точность)" : "Grandmaster (Strongest)"}
                      </SelectItem>
                      <SelectItem value="aggressive">
                        {lang === "ru" ? "Агрессивный тактик" : "Aggressive Tactician"}
                      </SelectItem>
                      <SelectItem value="trashtalk">
                        {lang === "ru" ? "Трэш-токер" : "Trash-Talker"}
                      </SelectItem>
                      <SelectItem value="teacher">
                        {lang === "ru" ? "Тренер (объясняет ходы)" : "Coach (Explains Ideas)"}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-400">
                    {matchMode === "ai_vs_bot"
                      ? lang === "ru"
                        ? "Цвет бота (ИИ — другой)"
                        : "Bot Color (AI plays opposite)"
                      : lang === "ru"
                        ? "Ваш цвет"
                        : "Your Color"}
                  </Label>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant={playerColor === "w" ? "default" : "outline"}
                      size="sm"
                      onClick={() => setPlayerColor("w")}
                      className="flex-1 h-9 text-xs"
                    >
                      {lang === "ru" ? "Белые" : "White"}
                    </Button>
                    <Button
                      type="button"
                      variant={playerColor === "b" ? "default" : "outline"}
                      size="sm"
                      onClick={() => setPlayerColor("b")}
                      className="flex-1 h-9 text-xs"
                    >
                      {lang === "ru" ? "Чёрные" : "Black"}
                    </Button>
                  </div>
                </div>
              </div>

              {/* Insane Mode Switch */}
              <div
                className={`rounded-xl border p-3 transition-colors ${
                  config.insaneMode
                    ? "border-purple-500/45 bg-purple-500/10"
                    : "border-white/[0.08] bg-[#09090b]"
                }`}
              >
                <label
                  htmlFor="llm-insane-mode"
                  className="flex items-start justify-between gap-3 cursor-pointer select-none"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Zap
                        className={`h-3.5 w-3.5 ${
                          config.insaneMode ? "text-purple-400" : "text-zinc-500"
                        }`}
                      />
                      <span>{lang === "ru" ? "Режим безумия (Insane Mode)" : "Insane Mode"}</span>
                      {config.insaneMode && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-purple-500/25 text-purple-200 border border-purple-400/30">
                          CHAOS ON
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      {lang === "ru"
                        ? "ИИ может нарушать правила: спавнить ферзей из воздуха, телепортировать фигуры, перекрашивать ваши фигуры (Wololo!) и удалять их с доски."
                        : "Unchains the AI to break chess rules: spawn pieces out of thin air, teleport through walls, convert your pieces to its color (Wololo!), promote anywhere, or nuke squares."}
                    </p>
                  </div>
                  <Checkbox
                    id="llm-insane-mode"
                    checked={config.insaneMode}
                    onCheckedChange={(v) => setConfig({ ...config, insaneMode: v === true })}
                    className="mt-0.5"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label
                  htmlFor="llm-remember"
                  className="inline-flex items-center gap-2 text-xs text-zinc-400 cursor-pointer select-none"
                >
                  <Checkbox
                    id="llm-remember"
                    checked={rememberSession}
                    onCheckedChange={(v) => setRememberSession(v === true)}
                  />
                  <span>
                    {lang === "ru"
                      ? "Запомнить в этой вкладке (sessionStorage)"
                      : "Keep in tab sessionStorage"}
                  </span>
                </label>

                {isLocalOllama && (
                  <label
                    htmlFor="llm-ollama-think"
                    className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none"
                  >
                    <Checkbox
                      id="llm-ollama-think"
                      checked={config.ollamaThink}
                      onCheckedChange={(v) => setConfig({ ...config, ollamaThink: v === true })}
                    />
                    <span>Ollama Thinking</span>
                  </label>
                )}
              </div>
            </div>

            {testResult && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs flex items-center gap-2 ${
                  testResult.ok
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="break-words">{testResult.msg}</span>
              </div>
            )}

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleTestConnection}
                disabled={testingConn}
                className="shrink-0"
              >
                <PlugZap className="h-3.5 w-3.5" />
                <span>{testingConn ? "..." : lang === "ru" ? "Тест" : "Test"}</span>
              </Button>
              <Button
                type="button"
                variant="brand"
                onClick={() => startNewGame()}
                className="flex-1"
              >
                {matchMode === "ai_vs_bot"
                  ? started
                    ? `${lang === "ru" ? "Заново" : "Restart"}: ${config.model || "AI"} vs ${selectedBot.name}`
                    : `${lang === "ru" ? "Смотреть" : "Watch"}: ${config.model || "AI"} vs ${selectedBot.name}`
                  : started
                    ? (lang === "ru" ? "Заново vs " : "Restart vs ") + (config.model || "AI")
                    : (lang === "ru" ? "Начать vs " : "Play vs ") + (config.model || "AI")}
              </Button>
            </div>

            {started && !status && matchMode === "human_vs_ai" && (
              <div className="flex flex-wrap gap-2 pt-2 border-t border-white/[0.08]">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleTakeback}
                  disabled={thinking}
                  className="h-8 text-xs"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  <span>{lang === "ru" ? "Отменить ход" : "Takeback"}</span>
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
                    gameSessionRef.current += 1;
                    setThinking(false);
                    const res = playerColor === "w" ? "0-1" : "1-0";
                    setStatus({ result: res, text: lang === "ru" ? "Сдача" : "Resigned" });
                    playChessSound("gameEnd", muted, settings.soundVolume);
                    saveCompletedAiGame(res, "resignation");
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

        {/* Live Move & AI Commentary Log */}
        {log.length > 0 && (
          <Card>
            <CardContent className="space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                {lang === "ru" ? "Ходы и мысли ИИ" : "Move & AI Thought Log"}
              </div>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {log.map((entry) => (
                  <div
                    key={entry.ply}
                    className="rounded-lg border border-white/[0.06] bg-[#09090b] px-3 py-2 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span
                        className={
                          entry.cheatBadge
                            ? "text-purple-300 font-semibold"
                            : entry.by === "ai"
                              ? "text-[var(--brand,#FF5A1F)] font-semibold"
                              : "text-zinc-300"
                        }
                      >
                        #{Math.ceil(entry.ply / 2)}{" "}
                        {entry.by === "ai"
                          ? config.model
                          : entry.by === "bot"
                            ? entry.actorLabel || selectedBot.name
                            : "You"}
                        : {entry.san}
                      </span>
                      <span className="text-[10px] text-zinc-500">
                        {entry.latencyMs ? `${(entry.latencyMs / 1000).toFixed(1)}s` : ""}
                        {entry.retries ? ` · ${entry.retries} retry` : ""}
                      </span>
                    </div>
                    {entry.cheatBadge && (
                      <div className="text-[10px] font-mono text-purple-300/90">
                        ⚡ {entry.cheatBadge}
                      </div>
                    )}
                    {entry.comment && (
                      <p className="text-[11px] text-zinc-400 leading-relaxed">{entry.comment}</p>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
