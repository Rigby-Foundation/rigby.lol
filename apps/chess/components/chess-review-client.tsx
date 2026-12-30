"use client";

import * as React from "react";
import { Chess, type Square } from "chess.js";
import {
  ArrowLeftRight,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  Flag,
  FolderOpen,
  Lightbulb,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Swords,
  Target,
  X,
} from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rigby/ui/components/select";
import { Textarea } from "@rigby/ui/components/textarea";
import { useChessPlatform } from "./platform-shell";
import {
  type AnalyzedMove,
  CLASS_META,
  type GameReviewReport,
  type MoveClass,
  buildGameReviewReport,
  formatEvalLabel,
} from "@/lib/coach";
import {
  type ImportedGameSummary,
  SAMPLE_GAMES,
  fetchChessComUserGames,
  fetchLichessGameByUrl,
  fetchLichessUserGames,
} from "@/lib/importers";
import { BOARD_THEMES, nextBoardTheme } from "@/lib/settings";
import { type PositionEval, StockfishClient } from "@/lib/stockfish-client";
import { type BoardArrow, ChessBoard } from "./chess-board";
import { EvalBar } from "./eval-bar";
import { EvalGraph } from "./eval-graph";

type Lang = "en" | "ru";
type ImportTab = "pgn" | "lichess" | "chesscom";
type RightTab = "moves" | "summary";

const CLASS_ORDER: MoveClass[] = [
  "brilliant",
  "great",
  "best",
  "excellent",
  "good",
  "book",
  "inaccuracy",
  "mistake",
  "miss",
  "blunder",
];

const DICT: Record<Lang, Record<string, string>> = {
  en: {
    hero_title: "Local Stockfish game review & tactical coach.",
    hero_sub:
      "Paste any PGN from Lichess, ICC, or Chess.com. Stockfish 19 WASM runs locally in your browser to classify every move, explain what went wrong, and recommend a better move.",
    tab_pgn: "Paste PGN",
    tab_lichess: "Lichess",
    tab_chesscom: "Chess.com",
    label_pgn: "Game PGN (Lichess, ICC, Chess.com, OTB)",
    ph_pgn: "Paste your PGN here...",
    label_depth: "Engine depth",
    btn_analyze: "Analyze Game",
    btn_cancel: "Cancel",
    btn_new_game: "Load Game",
    sample_heading: "Or try an instant sample game",
    lichess_url_label: "Lichess game URL",
    lichess_user_label: "Or fetch recent games by Lichess username",
    chesscom_user_label: "Fetch recent games by Chess.com username",
    btn_fetch: "Fetch",
    btn_load_url: "Analyze URL",
    coach_title: "Coach",
    better_move: "Better move",
    show_best: "Show best line",
    show_refutation: "Show refutation",
    retry_mistake: "Retry move",
    exit_preview: "Back to game",
    next_mistake: "Next mistake",
    tab_moves: "Moves",
    tab_summary: "Summary",
    accuracy: "Accuracy",
    start_pos: "Starting position",
    start_hint: "Step forward with the arrow keys or click any move to see the coach explanation.",
    retry_prompt: "Find a better move on the board! Click a piece to move it.",
    retry_success: "Great find! You played Stockfish's best move.",
    retry_good: "Solid alternative! That move is much better than what was played.",
    retry_wrong: "Not quite. Try another move or click Hint.",
    hint: "Hint",
    best_line_banner: "Previewing Stockfish best line",
    refutation_banner: "Previewing refutation",
  },
  ru: {
    hero_title: "Локальный разбор партий со Stockfish и тренером.",
    hero_sub:
      "Вставьте PGN с Lichess, ICC или Chess.com. Stockfish 19 WASM работает прямо в браузере: оценивает каждый ход, объясняет ошибки и предлагает лучший ход.",
    tab_pgn: "Вставить PGN",
    tab_lichess: "Lichess",
    tab_chesscom: "Chess.com",
    label_pgn: "PGN партии (Lichess, ICC, Chess.com)",
    ph_pgn: "Вставьте PGN партии сюда...",
    label_depth: "Глубина анализа",
    btn_analyze: "Разобрать партию",
    btn_cancel: "Отмена",
    btn_new_game: "Другая партия",
    sample_heading: "Или откройте готовую партию для примера",
    lichess_url_label: "Ссылка на партию Lichess",
    lichess_user_label: "Или загрузите последние партии по нику Lichess",
    chesscom_user_label: "Загрузите последние партии по нику Chess.com",
    btn_fetch: "Найти",
    btn_load_url: "Разобрать ссылку",
    coach_title: "Тренер",
    better_move: "Лучший ход",
    show_best: "Показать лучший вариант",
    show_refutation: "Показать опровержение",
    retry_mistake: "Переиграть ошибку",
    exit_preview: "Вернуться к партии",
    next_mistake: "Следующая ошибка",
    tab_moves: "Ходы",
    tab_summary: "Итоги",
    accuracy: "Точность",
    start_pos: "Начальная позиция",
    start_hint: "Листайте ходы стрелками на клавиатуре или кликните по любому ходу в списке.",
    retry_prompt: "Найдите лучший ход на доске! Кликните фигуру, чтобы походить.",
    retry_success: "Отлично! Вы нашли лучший ход по Stockfish.",
    retry_good: "Хороший вариант! Это намного сильнее сыгранного хода.",
    retry_wrong: "Не совсем то. Попробуйте другой ход или нажмите Подсказка.",
    hint: "Подсказка",
    best_line_banner: "Просмотр лучшей линии Stockfish",
    refutation_banner: "Просмотр опровержения",
  },
};

export function ChessReviewClient({ gameId }: { gameId?: string } = {}) {
  const { lang, settings, updateSettings } = useChessPlatform();

  // Import state
  const [importTab, setImportTab] = React.useState<ImportTab>("pgn");
  const [pgnInput, setPgnInput] = React.useState(SAMPLE_GAMES[0].pgn);
  const [depth, setDepth] = React.useState("12");
  const [lichessUrl, setLichessUrl] = React.useState("");
  const [lichessUser, setLichessUser] = React.useState("");
  const [chesscomUser, setChesscomUser] = React.useState("");
  const [fetchedGames, setFetchedGames] = React.useState<ImportedGameSummary[]>([]);
  const [fetchBusy, setFetchBusy] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState("");

  // Engine & report state
  const [analyzing, setAnalyzing] = React.useState(false);
  const [progress, setProgress] = React.useState({ current: 0, total: 0 });
  const [report, setReport] = React.useState<GameReviewReport | null>(null);
  const [showImport, setShowImport] = React.useState(true);

  // Board & navigation state
  const [activePly, setActivePly] = React.useState(-1); // -1 = start position
  const [flipped, setFlipped] = React.useState(false);
  const [showBestArrow, setShowBestArrow] = React.useState(true);
  const [rightTab, setRightTab] = React.useState<RightTab>("moves");

  // Line preview state (Show Best Line / Show Refutation)
  const [previewMode, setPreviewMode] = React.useState<{
    kind: "best" | "refutation";
    startFen: string;
    uciMoves: string[];
    sanMoves: string[];
    step: number; // 1..uciMoves.length
  } | null>(null);

  // Retry Mistake interactive puzzle state
  const [retryState, setRetryState] = React.useState<{
    fen: string;
    status: "prompt" | "success" | "wrong";
    message: string;
    showHint: boolean;
  } | null>(null);

  const engineRef = React.useRef<StockfishClient | null>(null);
  const cancelRef = React.useRef(false);
  const activeMoveBtnRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    return () => {
      engineRef.current?.terminate();
    };
  }, []);

  const t = DICT[lang];

  const selectPly = React.useCallback((nextPly: number) => {
    setPreviewMode(null);
    setRetryState(null);
    setActivePly(nextPly);
  }, []);

  // Keyboard shortcuts
  React.useEffect(() => {
    if (!report || showImport) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (previewMode) {
          setPreviewMode((p) =>
            p && p.step < p.uciMoves.length ? { ...p, step: p.step + 1 } : p
          );
        } else {
          selectPly(Math.min(report.moves.length - 1, activePly + 1));
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (previewMode) {
          setPreviewMode((p) => (p && p.step > 1 ? { ...p, step: p.step - 1 } : null));
        } else {
          selectPly(Math.max(-1, activePly - 1));
        }
      } else if (e.key === "ArrowUp" || e.key === "Home") {
        e.preventDefault();
        selectPly(-1);
      } else if (e.key === "ArrowDown" || e.key === "End") {
        e.preventDefault();
        selectPly(report.moves.length - 1);
      } else if (e.key.toLowerCase() === "f") {
        setFlipped((f) => !f);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [report, showImport, activePly, previewMode, selectPly]);

  // Auto-scroll active move in list
  React.useEffect(() => {
    activeMoveBtnRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activePly]);

  const runAnalysis = async (rawPgn: string) => {
    setErrorMsg("");
    const cleaned = rawPgn.trim();
    if (!cleaned) {
      setErrorMsg("Paste a valid PGN first.");
      return;
    }

    const loader = new Chess();
    try {
      loader.loadPgn(cleaned);
    } catch {
      setErrorMsg("Could not parse PGN. Make sure the moves are valid standard algebraic notation.");
      return;
    }

    const history = loader.history({ verbose: true });
    if (history.length === 0) {
      setErrorMsg("No moves found in this PGN.");
      return;
    }

    // Build FEN list: [startpos, after ply 0, after ply 1, ...]
    const fens: string[] = [history[0].before, ...history.map((m) => m.after)];

    cancelRef.current = false;
    setAnalyzing(true);
    setProgress({ current: 0, total: fens.length });
    setPreviewMode(null);
    setRetryState(null);

    try {
      if (!engineRef.current) {
        engineRef.current = new StockfishClient();
      }
      await engineRef.current.init();

      const targetDepth = Number(depth) || 12;
      const evals: PositionEval[] = [];

      for (let i = 0; i < fens.length; i++) {
        if (cancelRef.current) {
          setAnalyzing(false);
          return;
        }
        const fen = fens[i];
        const c = new Chess(fen);
        if (c.isGameOver()) {
          evals.push({ fen, depth: 0, lines: [] });
        } else {
          // MultiPV=2 for positions before moves (to detect Great/Brilliant), MultiPV=1 for final position
          const mpv = i < history.length ? 2 : 1;
          const ev = await engineRef.current.evaluatePosition(fen, targetDepth, mpv);
          evals.push(ev);
        }
        setProgress({ current: i + 1, total: fens.length });
      }

      if (cancelRef.current) return;
      const built = buildGameReviewReport(cleaned, evals);
      setReport(built);
      setActivePly(0);
      setShowImport(false);
      setRightTab("moves");

      if (gameId) {
        fetch(`/api/games/${encodeURIComponent(gameId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            whiteAccuracy: built.whiteAccuracy,
            blackAccuracy: built.blackAccuracy,
            openingName: built.openingName,
          }),
        }).catch(() => {});
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Engine analysis failed.");
    } finally {
      setAnalyzing(false);
    }
  };

  const runAnalysisRef = React.useRef(runAnalysis);
  runAnalysisRef.current = runAnalysis;

  React.useEffect(() => {
    if (!gameId) return;
    let active = true;
    fetch(`/api/games/${encodeURIComponent(gameId)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!active || !d.game?.pgn) return;
        setPgnInput(d.game.pgn);
        runAnalysisRef.current(d.game.pgn);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [gameId]);

  const cancelAnalysis = () => {
    cancelRef.current = true;
    engineRef.current?.stop();
    setAnalyzing(false);
  };

  const handleFetchLichessUrl = async () => {
    setErrorMsg("");
    setFetchBusy(true);
    try {
      const pgn = await fetchLichessGameByUrl(lichessUrl);
      setPgnInput(pgn);
      await runAnalysis(pgn);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load Lichess URL");
    } finally {
      setFetchBusy(false);
    }
  };

  const handleFetchLichessUser = async () => {
    setErrorMsg("");
    setFetchBusy(true);
    setFetchedGames([]);
    try {
      const games = await fetchLichessUserGames(lichessUser);
      setFetchedGames(games);
      if (games.length === 0) setErrorMsg("No public games found for this Lichess user.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to fetch Lichess games");
    } finally {
      setFetchBusy(false);
    }
  };

  const handleFetchChessComUser = async () => {
    setErrorMsg("");
    setFetchBusy(true);
    setFetchedGames([]);
    try {
      const games = await fetchChessComUserGames(chesscomUser);
      setFetchedGames(games);
      if (games.length === 0) setErrorMsg("No public games found for this Chess.com user.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to fetch Chess.com games");
    } finally {
      setFetchBusy(false);
    }
  };

  const activeMove: AnalyzedMove | null =
    report && activePly >= 0 ? report.moves[activePly] || null : null;

  // Compute displayed FEN, lastMove, badge, and arrows
  const displayState = React.useMemo(() => {
    if (retryState && activeMove) {
      const arrows: BoardArrow[] = [];
      if (retryState.showHint && activeMove.bestMoveFrom && activeMove.bestMoveTo) {
        arrows.push({ from: activeMove.bestMoveFrom, to: activeMove.bestMoveTo, color: "#81b64c" });
      }
      return {
        fen: retryState.fen,
        lastMove: null as { from: Square; to: Square } | null,
        badgeSquare: null as Square | null,
        badgeClass: null as MoveClass | null,
        arrows,
      };
    }

    if (previewMode) {
      const c = new Chess(previewMode.startFen);
      let last: { from: Square; to: Square } | null = null;
      for (let i = 0; i < previewMode.step && i < previewMode.uciMoves.length; i++) {
        const uci = previewMode.uciMoves[i];
        try {
          const m = c.move({
            from: uci.slice(0, 2) as Square,
            to: uci.slice(2, 4) as Square,
            promotion: uci.length > 4 ? uci[4] : undefined,
          });
          if (m) last = { from: m.from, to: m.to };
        } catch {
          break;
        }
      }
      const nextUci = previewMode.uciMoves[previewMode.step];
      const arrows: BoardArrow[] = nextUci
        ? [
            {
              from: nextUci.slice(0, 2) as Square,
              to: nextUci.slice(2, 4) as Square,
              color: previewMode.kind === "best" ? "#81b64c" : "#ef4444",
            },
          ]
        : [];
      return {
        fen: c.fen(),
        lastMove: last,
        badgeSquare: null as Square | null,
        badgeClass: null as MoveClass | null,
        arrows,
      };
    }

    if (!report) {
      return {
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        lastMove: null,
        badgeSquare: null,
        badgeClass: null,
        arrows: [] as BoardArrow[],
      };
    }

    if (!activeMove) {
      return {
        fen: report.moves[0]?.fenBefore || new Chess().fen(),
        lastMove: null,
        badgeSquare: null,
        badgeClass: null,
        arrows: [] as BoardArrow[],
      };
    }

    const arrows: BoardArrow[] = [];
    const isSuboptimal =
      activeMove.classification === "inaccuracy" ||
      activeMove.classification === "mistake" ||
      activeMove.classification === "miss" ||
      activeMove.classification === "blunder" ||
      activeMove.classification === "good";

    if (
      showBestArrow &&
      isSuboptimal &&
      activeMove.bestMoveFrom &&
      activeMove.bestMoveTo &&
      activeMove.bestMoveUci !== activeMove.uci
    ) {
      arrows.push({
        from: activeMove.bestMoveFrom,
        to: activeMove.bestMoveTo,
        color: "#81b64c",
        opacity: 0.88,
      });
    }

    return {
      fen: activeMove.fenAfter,
      lastMove: { from: activeMove.from, to: activeMove.to },
      badgeSquare: activeMove.to,
      badgeClass: activeMove.classification,
      arrows,
    };
  }, [report, activeMove, previewMode, retryState, showBestArrow]);

  const startBestLinePreview = () => {
    if (!activeMove || activeMove.bestLineUci.length === 0) return;
    setRetryState(null);
    setPreviewMode({
      kind: "best",
      startFen: activeMove.fenBefore,
      uciMoves: activeMove.bestLineUci,
      sanMoves: activeMove.bestLineSan,
      step: 1,
    });
  };

  const startRefutationPreview = () => {
    if (!activeMove || activeMove.refutationLineUci.length === 0) return;
    setRetryState(null);
    setPreviewMode({
      kind: "refutation",
      startFen: activeMove.fenAfter,
      uciMoves: activeMove.refutationLineUci,
      sanMoves: activeMove.refutationLineSan,
      step: 1,
    });
  };

  const startRetryMistake = () => {
    if (!activeMove) return;
    setPreviewMode(null);
    setRetryState({
      fen: activeMove.fenBefore,
      status: "prompt",
      message: t.retry_prompt,
      showHint: false,
    });
  };

  const handleRetryMoveAttempt = (from: Square, to: Square, promotion?: string) => {
    if (!retryState || !activeMove) return;
    const attemptUci = `${from}${to}${promotion || ""}`;
    if (activeMove.bestMoveUci && attemptUci === activeMove.bestMoveUci) {
      const c = new Chess(activeMove.fenBefore);
      c.move({ from, to, promotion });
      setRetryState({
        fen: c.fen(),
        status: "success",
        message: `${t.retry_success} (${activeMove.bestMoveSan})`,
        showHint: false,
      });
    } else if (attemptUci === activeMove.uci) {
      setRetryState((prev) =>
        prev
          ? {
              ...prev,
              status: "wrong",
              message:
                lang === "ru"
                  ? `Это тот же ход (${activeMove.san}), который был в партии. Попробуйте другой!`
                  : `That's the move played in the game (${activeMove.san}). Try a stronger move!`,
            }
          : null
      );
    } else {
      setRetryState((prev) =>
        prev
          ? {
              ...prev,
              status: "wrong",
              message: t.retry_wrong,
            }
          : null
      );
    }
  };

  const jumpToNextMistake = () => {
    if (!report) return;
    const isBad = (c: MoveClass) =>
      c === "blunder" || c === "mistake" || c === "miss" || c === "inaccuracy";
    for (let i = activePly + 1; i < report.moves.length; i++) {
      if (isBad(report.moves[i].classification)) {
        selectPly(i);
        return;
      }
    }
    for (let i = 0; i <= activePly && i < report.moves.length; i++) {
      if (isBad(report.moves[i].classification)) {
        selectPly(i);
        return;
      }
    }
  };

  // Group moves into pairs for 2-column notation table
  const movePairs = React.useMemo(() => {
    if (!report) return [];
    const pairs: { num: number; white?: AnalyzedMove; black?: AnalyzedMove }[] = [];
    for (let i = 0; i < report.moves.length; i += 2) {
      pairs.push({
        num: Math.floor(i / 2) + 1,
        white: report.moves[i],
        black: report.moves[i + 1],
      });
    }
    return pairs;
  }, [report]);

  const whiteName = report?.headers.White || "White";
  const blackName = report?.headers.Black || "Black";
  const whiteElo = report?.headers.WhiteElo;
  const blackElo = report?.headers.BlackElo;
  const topPlayer = flipped
    ? { name: whiteName, elo: whiteElo, acc: report?.whiteAccuracy, isWhite: true }
    : { name: blackName, elo: blackElo, acc: report?.blackAccuracy, isWhite: false };
  const bottomPlayer = flipped
    ? { name: blackName, elo: blackElo, acc: report?.blackAccuracy, isWhite: false }
    : { name: whiteName, elo: whiteElo, acc: report?.whiteAccuracy, isWhite: true };

  const currentEvalCp = activeMove ? activeMove.evalAfterWhiteCp : 20;
  const currentMate = activeMove ? activeMove.mateAfterWhite : undefined;
  const activeMeta = activeMove ? CLASS_META[activeMove.classification] : null;
  const isBadMove =
    activeMove &&
    (activeMove.classification === "inaccuracy" ||
      activeMove.classification === "mistake" ||
      activeMove.classification === "miss" ||
      activeMove.classification === "blunder");

  return (
    <div className="space-y-4">
      {report && !showImport && (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowImport(true)}
            className="h-8 text-xs"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>{t.btn_new_game}</span>
          </Button>
        </div>
      )}
      <div>
        {/* IMPORT / START SCREEN */}
        {(showImport || !report) && (
          <div className="max-w-3xl mx-auto space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-white">
                  {t.hero_title}
                </h1>
                <p className="mt-2.5 text-sm sm:text-base text-zinc-400 leading-relaxed">
                  {t.hero_sub}
                </p>
              </div>
              {report && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowImport(false)}
                >
                  <X className="h-4 w-4" />
                  <span>Close</span>
                </Button>
              )}
            </div>

            {/* Import Source Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex gap-1 rounded-xl border border-white/[0.08] bg-[#0c0c0f] p-1">
                {(
                  [
                    { id: "pgn", label: t.tab_pgn },
                    { id: "lichess", label: t.tab_lichess },
                    { id: "chesscom", label: t.tab_chesscom },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setImportTab(tab.id);
                      setFetchedGames([]);
                      setErrorMsg("");
                    }}
                    className={`rounded-lg px-3.5 py-2 text-sm font-medium transition-colors cursor-pointer ${
                      importTab === tab.id
                        ? "bg-white text-[#09090b]"
                        : "text-zinc-400 hover:text-white hover:bg-white/[0.04]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2.5">
                <Label htmlFor="engine-depth" className="whitespace-nowrap">
                  {t.label_depth}
                </Label>
                <Select value={depth} onValueChange={setDepth}>
                  <SelectTrigger id="engine-depth" className="w-40 h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">Fast (Depth 10)</SelectItem>
                    <SelectItem value="12">Balanced (Depth 12)</SelectItem>
                    <SelectItem value="15">Deep (Depth 15)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Card>
              <CardContent className="space-y-5">
                {importTab === "pgn" && (
                  <>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="pgn-input">{t.label_pgn}</Label>
                      <Textarea
                        id="pgn-input"
                        rows={7}
                        value={pgnInput}
                        onChange={(e) => setPgnInput(e.target.value)}
                        placeholder={t.ph_pgn}
                        className="font-mono text-xs leading-relaxed"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="font-mono text-xs text-zinc-500">
                        Stockfish 19 WASM · 100% local in browser
                      </span>
                      <Button
                        type="button"
                        variant="brand"
                        disabled={analyzing}
                        onClick={() => runAnalysis(pgnInput)}
                      >
                        <Play className="h-4 w-4" />
                        <span>{t.btn_analyze}</span>
                      </Button>
                    </div>
                  </>
                )}

                {importTab === "lichess" && (
                  <div className="space-y-5">
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="lichess-url">{t.lichess_url_label}</Label>
                      <div className="flex gap-2">
                        <Input
                          id="lichess-url"
                          value={lichessUrl}
                          onChange={(e) => setLichessUrl(e.target.value)}
                          placeholder="https://lichess.org/abcdefgh"
                        />
                        <Button
                          type="button"
                          variant="brand"
                          disabled={fetchBusy || analyzing || !lichessUrl.trim()}
                          onClick={handleFetchLichessUrl}
                        >
                          {t.btn_load_url}
                        </Button>
                      </div>
                    </div>

                    <div className="border-t border-white/[0.08] pt-4 flex flex-col gap-2">
                      <Label htmlFor="lichess-user">{t.lichess_user_label}</Label>
                      <div className="flex gap-2">
                        <Input
                          id="lichess-user"
                          value={lichessUser}
                          onChange={(e) => setLichessUser(e.target.value)}
                          placeholder="DrNykterstein"
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleFetchLichessUser();
                          }}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          disabled={fetchBusy || !lichessUser.trim()}
                          onClick={handleFetchLichessUser}
                        >
                          {t.btn_fetch}
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {importTab === "chesscom" && (
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="chesscom-user">{t.chesscom_user_label}</Label>
                    <div className="flex gap-2">
                      <Input
                        id="chesscom-user"
                        value={chesscomUser}
                        onChange={(e) => setChesscomUser(e.target.value)}
                        placeholder="Hikaru"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleFetchChessComUser();
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        disabled={fetchBusy || !chesscomUser.trim()}
                        onClick={handleFetchChessComUser}
                      >
                        {t.btn_fetch}
                      </Button>
                    </div>
                  </div>
                )}

                {fetchedGames.length > 0 && (
                  <div className="divide-y divide-white/[0.08] rounded-lg border border-white/[0.08] bg-[#09090b] max-h-64 overflow-y-auto">
                    {fetchedGames.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        disabled={analyzing}
                        onClick={() => {
                          setPgnInput(g.pgn);
                          runAnalysis(g.pgn);
                        }}
                        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.04] transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-white truncate">
                            {g.white} {g.whiteElo ? `(${g.whiteElo})` : ""} vs {g.black}{" "}
                            {g.blackElo ? `(${g.blackElo})` : ""}
                          </div>
                          <div className="text-xs text-zinc-500 truncate">
                            {g.opening || g.timeControl || g.source}
                            {g.date ? ` · ${g.date}` : ""}
                          </div>
                        </div>
                        <Badge variant="default" className="font-mono shrink-0">
                          {g.result}
                        </Badge>
                      </button>
                    ))}
                  </div>
                )}

                {analyzing && (
                  <div className="rounded-lg border border-white/[0.1] bg-[#09090b] p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-2 font-mono text-zinc-300">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FF5A1F]" />
                        Stockfish 19 analyzing position {progress.current} / {progress.total}...
                      </span>
                      <Button type="button" variant="ghost" size="sm" onClick={cancelAnalysis}>
                        {t.btn_cancel}
                      </Button>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full bg-[#FF5A1F] transition-all duration-150"
                        style={{
                          width: `${
                            progress.total ? Math.round((progress.current / progress.total) * 100) : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}
              </CardContent>
            </Card>

            {/* Quick Sample Games */}
            <div className="space-y-2.5">
              <div className="text-xs font-medium text-zinc-500">{t.sample_heading}</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {SAMPLE_GAMES.map((sg) => (
                  <button
                    key={sg.id}
                    type="button"
                    disabled={analyzing}
                    onClick={() => {
                      setPgnInput(sg.pgn);
                      runAnalysis(sg.pgn);
                    }}
                    className="rounded-xl border border-white/[0.08] bg-[#0c0c0f] hover:bg-[#111115] transition-colors p-4 text-left cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white truncate">
                        {sg.white} vs {sg.black}
                      </span>
                      <span className="font-mono text-xs text-zinc-500">{sg.result}</span>
                    </div>
                    <div className="mt-1 text-xs text-zinc-400">{sg.opening}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* GAME REVIEW WORKSPACE */}
        {report && !showImport && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_430px] gap-6 items-start">
            {/* LEFT COLUMN: Players + EvalBar + Board + Controls */}
            <div className="space-y-3">
              {/* Top player bar */}
              <div className="flex items-center justify-between gap-3 px-1">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`h-3 w-3 rounded-sm border border-white/20 shrink-0 ${
                      topPlayer.isWhite ? "bg-white" : "bg-zinc-900"
                    }`}
                  />
                  <span className="text-sm font-semibold text-white truncate">{topPlayer.name}</span>
                  {topPlayer.elo && (
                    <span className="font-mono text-xs text-zinc-500">{topPlayer.elo}</span>
                  )}
                </div>
                {typeof topPlayer.acc === "number" && (
                  <Badge variant="default" className="font-mono">
                    {topPlayer.acc.toFixed(1)}%
                  </Badge>
                )}
              </div>

              {/* EvalBar + Board */}
              <div className="flex gap-2.5 sm:gap-3 items-stretch">
                <EvalBar cp={currentEvalCp} mate={currentMate} flipped={flipped} />
                <div className="flex-1 min-w-0 max-w-[640px]">
                  <ChessBoard
                    fen={displayState.fen}
                    flipped={flipped}
                    lastMove={displayState.lastMove}
                    badgeSquare={displayState.badgeSquare}
                    badgeClass={displayState.badgeClass}
                    arrows={displayState.arrows}
                    interactive={Boolean(retryState && retryState.status !== "success")}
                    onMoveAttempt={handleRetryMoveAttempt}
                  />
                </div>
              </div>

              {/* Bottom player bar */}
              <div className="flex items-center justify-between gap-3 px-1">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`h-3 w-3 rounded-sm border border-white/20 shrink-0 ${
                      bottomPlayer.isWhite ? "bg-white" : "bg-zinc-900"
                    }`}
                  />
                  <span className="text-sm font-semibold text-white truncate">
                    {bottomPlayer.name}
                  </span>
                  {bottomPlayer.elo && (
                    <span className="font-mono text-xs text-zinc-500">{bottomPlayer.elo}</span>
                  )}
                </div>
                {typeof bottomPlayer.acc === "number" && (
                  <Badge variant="default" className="font-mono">
                    {bottomPlayer.acc.toFixed(1)}%
                  </Badge>
                )}
              </div>

              {/* Playback & Board Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#0c0c0f] p-2">
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    title="Start"
                    disabled={activePly <= -1}
                    onClick={() => selectPly(-1)}
                  >
                    <ChevronFirst className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    title="Previous move"
                    disabled={activePly <= -1}
                    onClick={() => selectPly(Math.max(-1, activePly - 1))}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    title="Next move"
                    disabled={activePly >= report.moves.length - 1}
                    onClick={() => selectPly(Math.min(report.moves.length - 1, activePly + 1))}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    title="End"
                    disabled={activePly >= report.moves.length - 1}
                    onClick={() => selectPly(report.moves.length - 1)}
                  >
                    <ChevronLast className="h-4 w-4" />
                  </Button>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant={showBestArrow ? "secondary" : "ghost"}
                    size="sm"
                    onClick={() => setShowBestArrow((s) => !s)}
                    className="h-8 text-xs"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    <span>Best arrow</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      updateSettings({ boardTheme: nextBoardTheme(settings.boardTheme) })
                    }
                    className="h-8 text-xs"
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
                    title="Flip board (F)"
                    onClick={() => setFlipped((f) => !f)}
                  >
                    <ArrowLeftRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Coach Card + Eval Graph + Moves/Summary */}
            <div className="space-y-4">
              {/* Opening header */}
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="text-xs text-zinc-400 truncate">
                  {report.openingEco ? (
                    <span className="font-mono text-zinc-500 mr-1.5">{report.openingEco}</span>
                  ) : null}
                  <span>{report.openingName}</span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={jumpToNextMistake}
                  className="h-7 text-xs shrink-0"
                >
                  <Flag className="h-3 w-3" />
                  <span>{t.next_mistake}</span>
                </Button>
              </div>

              {/* COACH EXPLANATION CARD */}
              <Card>
                <CardContent className="p-5 space-y-4">
                  {/* Line preview banner */}
                  {previewMode && (
                    <div className="rounded-lg border border-white/15 bg-[#09090b] p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">
                          {previewMode.kind === "best"
                            ? t.best_line_banner
                            : t.refutation_banner}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setPreviewMode(null)}
                          className="h-7 text-xs px-2"
                        >
                          {t.exit_preview}
                        </Button>
                      </div>
                      <div className="flex flex-wrap gap-1.5 font-mono text-xs">
                        {previewMode.sanMoves.map((san, idx) => (
                          <button
                            key={`${san}-${idx}`}
                            type="button"
                            onClick={() => setPreviewMode({ ...previewMode, step: idx + 1 })}
                            className={`rounded px-1.5 py-0.5 cursor-pointer transition-colors ${
                              previewMode.step === idx + 1
                                ? "bg-[#FF5A1F] text-white"
                                : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]"
                            }`}
                          >
                            {san}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={previewMode.step <= 1}
                          onClick={() =>
                            setPreviewMode((p) => (p ? { ...p, step: p.step - 1 } : null))
                          }
                          className="h-7 text-xs"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={previewMode.step >= previewMode.uciMoves.length}
                          onClick={() =>
                            setPreviewMode((p) => (p ? { ...p, step: p.step + 1 } : null))
                          }
                          className="h-7 text-xs"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Retry Mistake banner */}
                  {retryState && activeMove && (
                    <div className="rounded-lg border border-white/15 bg-[#09090b] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                          <Target className="h-3.5 w-3.5 text-[#FF5A1F]" />
                          {t.retry_mistake}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setRetryState(null)}
                          className="h-7 text-xs px-2"
                        >
                          {t.exit_preview}
                        </Button>
                      </div>
                      <p
                        className={`text-xs leading-relaxed ${
                          retryState.status === "success"
                            ? "text-emerald-400"
                            : retryState.status === "wrong"
                            ? "text-amber-400"
                            : "text-zinc-300"
                        }`}
                      >
                        {retryState.message}
                      </p>
                      {retryState.status !== "success" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setRetryState((prev) => (prev ? { ...prev, showHint: true } : null))
                          }
                          className="h-7 text-xs"
                        >
                          <Lightbulb className="h-3.5 w-3.5" />
                          <span>{t.hint}</span>
                        </Button>
                      )}
                    </div>
                  )}

                  {/* Normal Coach Analysis */}
                  {!activeMove ? (
                    <div className="space-y-1.5">
                      <div className="text-sm font-semibold text-white">{t.start_pos}</div>
                      <p className="text-xs text-zinc-400 leading-relaxed">{t.start_hint}</p>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            style={{ backgroundColor: activeMeta?.bg }}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white shadow"
                          >
                            {activeMeta?.symbol === "📖" ? "B" : activeMeta?.symbol}
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white leading-snug">
                              {activeMove.moveNumber}
                              {activeMove.color === "w" ? "." : "..."}{" "}
                              {lang === "ru"
                                ? activeMove.coachHeadlineRu
                                : activeMove.coachHeadlineEn}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                              {formatEvalLabel(
                                activeMove.evalBeforeWhiteCp,
                                activeMove.mateBeforeWhite
                              )}{" "}
                              →{" "}
                              {formatEvalLabel(
                                activeMove.evalAfterWhiteCp,
                                activeMove.mateAfterWhite
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                        {lang === "ru" ? activeMove.coachBodyRu : activeMove.coachBodyEn}
                      </p>

                      {/* STOCKFISH BETTER MOVE RECOMMENDATION BOX */}
                      {activeMove.bestMoveSan &&
                        activeMove.bestMoveUci !== activeMove.uci &&
                        activeMove.classification !== "book" &&
                        activeMove.classification !== "best" &&
                        activeMove.classification !== "brilliant" &&
                        activeMove.classification !== "great" && (
                          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                                <Sparkles className="h-3.5 w-3.5" />
                                {t.better_move}:{" "}
                                <span className="font-mono text-white bg-emerald-500/20 px-1.5 py-0.5 rounded">
                                  {activeMove.bestMoveSan}
                                </span>
                              </span>
                            </div>
                            <p className="text-xs text-zinc-300 leading-relaxed">
                              {lang === "ru"
                                ? activeMove.betterMoveNoteRu
                                : activeMove.betterMoveNoteEn}
                            </p>
                          </div>
                        )}

                      {/* Interactive Coach Actions */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {activeMove.bestLineUci.length > 0 &&
                          activeMove.bestMoveUci !== activeMove.uci &&
                          activeMove.classification !== "book" && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={startBestLinePreview}
                              className="h-8 text-xs"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>{t.show_best}</span>
                            </Button>
                          )}

                        {isBadMove && activeMove.refutationLineUci.length > 0 && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={startRefutationPreview}
                            className="h-8 text-xs"
                          >
                            <Swords className="h-3.5 w-3.5" />
                            <span>{t.show_refutation}</span>
                          </Button>
                        )}

                        {isBadMove && activeMove.bestMoveUci && (
                          <Button
                            type="button"
                            variant="brand"
                            size="sm"
                            onClick={startRetryMistake}
                            className="h-8 text-xs"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>{t.retry_mistake}</span>
                          </Button>
                        )}
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>

              {/* Eval Graph */}
              <EvalGraph moves={report.moves} activePly={activePly} onSelectPly={selectPly} />

              {/* Right Tabs: Moves / Summary */}
              <Card>
                <div className="flex border-b border-white/[0.08] px-3 pt-2 gap-1">
                  {(
                    [
                      { id: "moves", label: t.tab_moves },
                      { id: "summary", label: t.tab_summary },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setRightTab(tab.id)}
                      className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                        rightTab === tab.id
                          ? "border-white text-white"
                          : "border-transparent text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {rightTab === "moves" ? (
                  <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.04] p-2">
                    {movePairs.map((pair) => (
                      <div
                        key={pair.num}
                        className="grid grid-cols-[36px_1fr_1fr] items-center text-xs font-mono py-0.5"
                      >
                        <span className="text-zinc-600 pl-2">{pair.num}.</span>
                        {[pair.white, pair.black].map((m, sideIdx) => {
                          if (!m) return <div key={sideIdx} />;
                          const active = m.ply === activePly;
                          const meta = CLASS_META[m.classification];
                          return (
                            <button
                              key={m.ply}
                              ref={active ? activeMoveBtnRef : undefined}
                              type="button"
                              onClick={() => selectPly(m.ply)}
                              className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                                active
                                  ? "bg-white/[0.12] text-white"
                                  : "text-zinc-300 hover:bg-white/[0.05]"
                              }`}
                            >
                              <span>{m.san}</span>
                              <span
                                style={{ color: meta.color }}
                                className="text-[11px] font-bold"
                                title={lang === "ru" ? meta.labelRu : meta.labelEn}
                              >
                                {meta.symbol === "📖" ? "B" : meta.symbol}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-4 space-y-4">
                    {/* Accuracy comparison */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-lg border border-white/[0.08] bg-[#09090b] p-3">
                        <div className="text-[11px] text-zinc-500 truncate">{whiteName}</div>
                        <div className="mt-1 font-mono text-2xl font-semibold text-white">
                          {report.whiteAccuracy.toFixed(1)}%
                        </div>
                        <div className="text-[11px] text-zinc-500">{t.accuracy}</div>
                      </div>
                      <div className="rounded-lg border border-white/[0.08] bg-[#09090b] p-3">
                        <div className="text-[11px] text-zinc-500 truncate">{blackName}</div>
                        <div className="mt-1 font-mono text-2xl font-semibold text-white">
                          {report.blackAccuracy.toFixed(1)}%
                        </div>
                        <div className="text-[11px] text-zinc-500">{t.accuracy}</div>
                      </div>
                    </div>

                    {/* Move Class Breakdown */}
                    <div className="space-y-1.5 text-xs">
                      {CLASS_ORDER.map((cls) => {
                        const meta = CLASS_META[cls];
                        const wc = report.whiteCounts[cls];
                        const bc = report.blackCounts[cls];
                        return (
                          <div
                            key={cls}
                            className="grid grid-cols-[1fr_44px_44px] items-center py-1 border-b border-white/[0.04] last:border-0"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                style={{ backgroundColor: meta.bg }}
                                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white"
                              >
                                {meta.symbol === "📖" ? "B" : meta.symbol}
                              </span>
                              <span className="text-zinc-300">
                                {lang === "ru" ? meta.labelRu : meta.labelEn}
                              </span>
                            </div>
                            <span className="font-mono text-right text-zinc-200">{wc}</span>
                            <span className="font-mono text-right text-zinc-200">{bc}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
