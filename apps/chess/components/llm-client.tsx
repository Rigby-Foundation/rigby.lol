"use client";

import * as React from "react";
import Link from "next/link";
import { Chess, type Color, type Square } from "chess.js";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Flag,
  MessageSquare,
  PlugZap,
  RefreshCw,
  RotateCcw,
  SearchCheck,
  Sparkles,
  Undo2,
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
  buildChessSystemPrompt,
  buildChessUserPrompt,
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
import { ChessBoard, type PremoveSpec } from "./chess-board";
import { useChessPlatform } from "./platform-shell";

interface MoveLogEntry {
  ply: number;
  san: string;
  by: "player" | "ai";
  comment?: string;
  retries?: number;
  latencyMs?: number;
}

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
  });
  const [rememberSession, setRememberSession] = React.useState(true);
  const [playerColor, setPlayerColor] = React.useState<Color>("w");

  const chessRef = React.useRef<Chess>(new Chess());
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
  const [illegalRetriesTotal, setIllegalRetriesTotal] = React.useState(0);
  const [lastLatencyMs, setLastLatencyMs] = React.useState<number | null>(null);
  const [testingConn, setTestingConn] = React.useState(false);
  const [testResult, setTestResult] = React.useState<{ ok: boolean; msg: string } | null>(null);

  const premoveRef = React.useRef<PremoveSpec | null>(null);
  premoveRef.current = premove;
  const gameSessionRef = React.useRef(0);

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
      const c = chessRef.current;
      if (c.history().length < 2) return;
      const aiLabel = `AI: ${config.model || config.provider}`;
      c.setHeader("White", playerColor === "w" ? "Player" : aiLabel);
      c.setHeader("Black", playerColor === "b" ? "Player" : aiLabel);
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
            botName: aiLabel,
            botElo: 1500,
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
      text =
        winnerColor === playerColor
          ? lang === "ru"
            ? "Мат — вы победили!"
            : "Checkmate — you win!"
          : lang === "ru"
            ? "Мат — ИИ победил"
            : "Checkmate — AI wins";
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
  }, [lang, muted, playerColor, saveCompletedAiGame, settings.soundVolume]);

  const requestAiMove = React.useCallback(async () => {
    const c = chessRef.current;
    if (c.isGameOver()) return;
    const sessionToken = gameSessionRef.current;

    setThinking(true);
    setAiError(null);
    const t0 = Date.now();

    try {
      const currentFen = c.fen();
      const legalMoves = c.moves();
      const sideToMove = c.turn() === "w" ? "White" : "Black";
      const systemPrompt = buildChessSystemPrompt(config.personality, lang);

      let chosenMove = null;
      let chosenComment = "";
      let retries = 0;
      let retryFeedback: string | undefined;

      for (let attempt = 0; attempt < 3; attempt++) {
        if (gameSessionRef.current !== sessionToken) return;
        const userPrompt = buildChessUserPrompt({
          fen: currentFen,
          pgn: c.history().join(" "),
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
        // After 3 illegal attempts, fall back to a random legal move so the game can continue (and flag it!)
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

      const latency = Date.now() - t0;
      setLastLatencyMs(latency);
      if (retries > 0) setIllegalRetriesTotal((n) => n + retries);
      if (chosenComment) setLatestComment(chosenComment);

      setFen(c.fen());
      setMoves((prev) => [...prev, { san: moved.san, from: moved.from, to: moved.to }]);
      setLog((prev) => [
        {
          ply: c.history().length,
          san: moved.san,
          by: "ai",
          comment: chosenComment || undefined,
          retries,
          latencyMs: latency,
        },
        ...prev,
      ]);

      playChessSound(
        c.inCheck() ? "check" : moved.captured ? "capture" : "move",
        muted,
        settings.soundVolume
      );
      setThinking(false);

      if (checkGameOver()) return;

      // Execute queued premove if still legal
      const pm = premoveRef.current;
      if (pm && c.turn() === playerColor) {
        setPremove(null);
        try {
          const pmResult = c.move({ from: pm.from, to: pm.to, promotion: pm.promotion || "q" });
          if (pmResult) {
            setFen(c.fen());
            setMoves((prev) => [
              ...prev,
              { san: pmResult.san, from: pmResult.from, to: pmResult.to },
            ]);
            setLog((prev) => [
              { ply: c.history().length, san: pmResult.san, by: "player" },
              ...prev,
            ]);
            playChessSound(
              c.inCheck() ? "check" : pmResult.captured ? "capture" : "move",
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
    config.personality,
    lang,
    muted,
    playerColor,
    settings.soundVolume,
  ]);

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
    setPlayerColor(color);
    setFen(chessRef.current.fen());
    setMoves([]);
    setLog([]);
    setStatus(null);
    setSavedGameId(null);
    setPremove(null);
    setAiError(null);
    setLatestComment(null);
    setIllegalRetriesTotal(0);
    setLastLatencyMs(null);
    setStarted(true);
    setThinking(false);

    if (color === "b") {
      window.setTimeout(() => void requestAiMove(), 150);
    }
  };

  const handlePlayerMove = (from: Square, to: Square, promotion?: string): boolean => {
    const c = chessRef.current;
    if (!started || status || thinking || c.turn() !== playerColor) return false;
    try {
      const moved = c.move({ from, to, promotion: promotion || "q" });
      if (!moved) return false;
      setFen(c.fen());
      setMoves((prev) => [...prev, { san: moved.san, from: moved.from, to: moved.to }]);
      setLog((prev) => [{ ply: c.history().length, san: moved.san, by: "player" }, ...prev]);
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
    const c = chessRef.current;
    if (!started || status || thinking || c.history().length === 0) return;
    c.undo();
    if (c.turn() !== playerColor && c.history().length > 0) c.undo();
    const hist = c.history({ verbose: true });
    setFen(c.fen());
    setMoves(hist.map((m) => ({ san: m.san, from: m.from, to: m.to })));
    setLog((prev) => prev.filter((e) => e.ply <= hist.length));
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
          interactive={started && !status && !thinking}
          playerColor={playerColor}
          allowPremoves={true}
          premove={premove}
          muted={muted}
          onPremoveChange={setPremove}
          onMoveAttempt={handlePlayerMove}
        />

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
                    {lang === "ru" ? "Ваш цвет" : "Your Color"}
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
                {started
                  ? (lang === "ru" ? "Заново vs " : "Restart vs ") + (config.model || "AI")
                  : (lang === "ru" ? "Начать vs " : "Play vs ") + (config.model || "AI")}
              </Button>
            </div>

            {started && !status && (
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
                      <span className={entry.by === "ai" ? "text-[var(--brand,#FF5A1F)] font-semibold" : "text-zinc-300"}>
                        #{Math.ceil(entry.ply / 2)} {entry.by === "ai" ? config.model : "You"}: {entry.san}
                      </span>
                      <span className="text-[10px] text-zinc-500">
                        {entry.latencyMs ? `${(entry.latencyMs / 1000).toFixed(1)}s` : ""}
                        {entry.retries ? ` · ${entry.retries} retry` : ""}
                      </span>
                    </div>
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
