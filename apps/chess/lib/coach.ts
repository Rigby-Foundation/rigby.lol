import { Chess, type Color, type Move, type PieceSymbol, type Square } from "chess.js";
import { detectOpeningAtPly, isBookPly } from "./openings";
import type { EngineLine, PositionEval } from "./stockfish-client";

export type MoveClass =
  | "brilliant"
  | "great"
  | "best"
  | "excellent"
  | "good"
  | "book"
  | "inaccuracy"
  | "mistake"
  | "miss"
  | "blunder";

export interface ClassMeta {
  id: MoveClass;
  symbol: string;
  labelEn: string;
  labelRu: string;
  color: string;
  bg: string;
}

export const CLASS_META: Record<MoveClass, ClassMeta> = {
  brilliant: {
    id: "brilliant",
    symbol: "!!",
    labelEn: "Brilliant",
    labelRu: "Блестяще",
    color: "#26c2a3",
    bg: "#26c2a3",
  },
  great: {
    id: "great",
    symbol: "!",
    labelEn: "Great",
    labelRu: "Отличный ход",
    color: "#5b8bb4",
    bg: "#5b8bb4",
  },
  best: {
    id: "best",
    symbol: "★",
    labelEn: "Best",
    labelRu: "Лучший ход",
    color: "#81b64c",
    bg: "#81b64c",
  },
  excellent: {
    id: "excellent",
    symbol: "✓",
    labelEn: "Excellent",
    labelRu: "Отлично",
    color: "#96bc4b",
    bg: "#96bc4b",
  },
  good: {
    id: "good",
    symbol: "✓",
    labelEn: "Good",
    labelRu: "Хорошо",
    color: "#7fa650",
    bg: "#7fa650",
  },
  book: {
    id: "book",
    symbol: "📖",
    labelEn: "Book",
    labelRu: "Теория",
    color: "#c89b6e",
    bg: "#a87c4f",
  },
  inaccuracy: {
    id: "inaccuracy",
    symbol: "?!",
    labelEn: "Inaccuracy",
    labelRu: "Неточность",
    color: "#f7c631",
    bg: "#d4a61e",
  },
  mistake: {
    id: "mistake",
    symbol: "?",
    labelEn: "Mistake",
    labelRu: "Ошибка",
    color: "#e58f2a",
    bg: "#d97a16",
  },
  miss: {
    id: "miss",
    symbol: "✕",
    labelEn: "Miss",
    labelRu: "Упущено",
    color: "#ff7769",
    bg: "#e05a4d",
  },
  blunder: {
    id: "blunder",
    symbol: "??",
    labelEn: "Blunder",
    labelRu: "Зевок",
    color: "#ef4444",
    bg: "#ca3431",
  },
};

export interface AnalyzedMove {
  ply: number; // 0-based
  moveNumber: number;
  color: Color;
  san: string;
  uci: string;
  from: Square;
  to: Square;
  fenBefore: string;
  fenAfter: string;
  classification: MoveClass;
  evalBeforeWhiteCp: number; // White perspective centipawns (clamped for display)
  evalAfterWhiteCp: number;
  mateBeforeWhite?: number;
  mateAfterWhite?: number;
  winPctBefore: number; // mover's perspective 0..100
  winPctAfter: number; // mover's perspective 0..100
  winPctLoss: number;
  moveAccuracy: number;
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  bestMoveFrom: Square | null;
  bestMoveTo: Square | null;
  bestLineSan: string[];
  bestLineUci: string[];
  refutationLineSan: string[];
  refutationLineUci: string[];
  openingName?: string;
  coachHeadlineEn: string;
  coachBodyEn: string;
  betterMoveNoteEn?: string;
  coachHeadlineRu: string;
  coachBodyRu: string;
  betterMoveNoteRu?: string;
}

export interface GameReviewReport {
  headers: Record<string, string>;
  openingName: string;
  openingEco: string;
  moves: AnalyzedMove[];
  whiteAccuracy: number;
  blackAccuracy: number;
  whiteCounts: Record<MoveClass, number>;
  blackCounts: Record<MoveClass, number>;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

const PIECE_EN: Record<PieceSymbol, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

const PIECE_RU: Record<PieceSymbol, string> = {
  p: "пешку",
  n: "коня",
  b: "слона",
  r: "ладью",
  q: "ферзя",
  k: "короля",
};

const PIECE_RU_NOM: Record<PieceSymbol, string> = {
  p: "пешка",
  n: "конь",
  b: "слон",
  r: "ладья",
  q: "ферзь",
  k: "король",
};

export function lineToWhiteCp(line: EngineLine | undefined, sideToMove: Color): {
  cp: number;
  mate?: number;
} {
  if (!line) return { cp: 0 };
  const sign = sideToMove === "w" ? 1 : -1;
  if (typeof line.mate === "number") {
    const whiteMate = line.mate * sign;
    return { cp: whiteMate > 0 ? 10000 : -10000, mate: whiteMate };
  }
  return { cp: (line.cp ?? 0) * sign };
}

export function cpToWhiteWinPct(cp: number, mate?: number): number {
  if (typeof mate === "number") {
    return mate > 0 ? 100 : 0;
  }
  const clamped = Math.max(-2000, Math.min(2000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

export function winLossToAccuracy(winLoss: number): number {
  const loss = Math.max(0, winLoss);
  const raw = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

export function formatEvalLabel(cp: number, mate?: number): string {
  if (typeof mate === "number") {
    if (mate === 0) return "#";
    return `${mate > 0 ? "+" : "-"}M${Math.abs(mate)}`;
  }
  const pawns = cp / 100;
  if (Math.abs(pawns) < 0.05) return "0.0";
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(1)}`;
}

function uciToMoveObj(fen: string, uci: string): Move | null {
  try {
    const c = new Chess(fen);
    const from = uci.slice(0, 2) as Square;
    const to = uci.slice(2, 4) as Square;
    const promotion = uci.length > 4 ? (uci[4] as PieceSymbol) : undefined;
    return c.move({ from, to, promotion });
  } catch {
    return null;
  }
}

function uciPvToSan(fen: string, uciPv: string[], maxPlies = 6): string[] {
  const out: string[] = [];
  const c = new Chess(fen);
  for (let i = 0; i < Math.min(uciPv.length, maxPlies); i++) {
    const uci = uciPv[i];
    try {
      const m = c.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: uci.length > 4 ? (uci[4] as PieceSymbol) : undefined,
      });
      if (!m) break;
      out.push(m.san);
    } catch {
      break;
    }
  }
  return out;
}

function materialBalance(fen: string, color: Color): number {
  const c = new Chess(fen);
  let score = 0;
  for (const row of c.board()) {
    for (const sq of row) {
      if (!sq || sq.type === "k") continue;
      const v = PIECE_VALUES[sq.type];
      score += sq.color === color ? v : -v;
    }
  }
  return score;
}

function findHangingPiecesAfterMove(fenAfter: string, moverColor: Color): { piece: PieceSymbol; square: Square }[] {
  const opp: Color = moverColor === "w" ? "b" : "w";
  const c = new Chess(fenAfter);
  const hanging: { piece: PieceSymbol; square: Square }[] = [];

  for (const row of c.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== moverColor || sq.type === "k") continue;
      const attackers = c.attackers(sq.square, opp);
      if (attackers.length === 0) continue;
      const defenders = c.attackers(sq.square, moverColor);
      if (defenders.length === 0) {
        hanging.push({ piece: sq.type, square: sq.square });
      } else {
        // Check if attacked by a strictly lower-value piece
        const minAttacker = Math.min(
          ...attackers.map((aSq) => {
            const p = c.get(aSq);
            return p ? PIECE_VALUES[p.type] : 99;
          })
        );
        if (minAttacker < PIECE_VALUES[sq.type]) {
          hanging.push({ piece: sq.type, square: sq.square });
        }
      }
    }
  }
  return hanging.sort((a, b) => PIECE_VALUES[b.piece] - PIECE_VALUES[a.piece]);
}

function detectsFork(fenAfterMove: string, moverColor: Color, movedTo: Square): { targets: { piece: PieceSymbol; square: Square }[] } | null {
  const opp: Color = moverColor === "w" ? "b" : "w";
  const c = new Chess(fenAfterMove);
  // Check how many valuable opponent pieces (or king) are attacked by movedTo
  const attacked: { piece: PieceSymbol; square: Square }[] = [];
  for (const row of c.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== opp) continue;
      if (PIECE_VALUES[sq.type] < 3) continue; // knight/bishop/rook/queen/king
      const attackers = c.attackers(sq.square, moverColor);
      if (attackers.includes(movedTo)) {
        attacked.push({ piece: sq.type, square: sq.square });
      }
    }
  }
  if (attacked.length >= 2) {
    return { targets: attacked.sort((a, b) => PIECE_VALUES[b.piece] - PIECE_VALUES[a.piece]) };
  }
  return null;
}

function describeBetterMove(
  fenBefore: string,
  bestUci: string,
  bestSan: string,
  bestPvSan: string[],
  bestEval: EngineLine | undefined,
  moverColor: Color,
  playedSan: string
): { en: string; ru: string } {
  const move = uciToMoveObj(fenBefore, bestUci);
  if (!move) {
    return {
      en: `Stockfish recommends ${bestSan} instead.`,
      ru: `Stockfish рекомендует ${bestSan}.`,
    };
  }

  const cAfter = new Chess(fenBefore);
  cAfter.move({ from: move.from, to: move.to, promotion: move.promotion });
  const fenAfterBest = cAfter.fen();
  const opp: Color = moverColor === "w" ? "b" : "w";

  // 1. Forced mate
  if (bestEval?.mate && bestEval.mate > 0) {
    const n = bestEval.mate;
    return {
      en:
        n === 1
          ? `Better was ${bestSan}, which delivers immediate checkmate.`
          : `Better was ${bestSan}, starting a forced checkmate in ${n} moves (${bestPvSan.slice(0, 4).join(" ")}).`,
      ru:
        n === 1
          ? `Лучше было ${bestSan} - это мгновенный мат.`
          : `Лучше было ${bestSan} - форсированный мат в ${n} ходов (${bestPvSan.slice(0, 4).join(" ")}).`,
    };
  }

  // 2. Promotion
  if (move.promotion) {
    return {
      en: `Better was ${bestSan}, promoting your pawn to a ${PIECE_EN[move.promotion]} with decisive material advantage.`,
      ru: `Лучше было ${bestSan} - превращение пешки с решающим перевесом.`,
    };
  }

  // 3. Castling
  if (move.san === "O-O" || move.san === "O-O-O") {
    return {
      en: `Better was ${bestSan}, getting your king to safety and connecting your rooks.`,
      ru: `Лучше было ${bestSan} - увод короля в безопасность и подключение ладьи.`,
    };
  }

  // 4. Fork
  const fork = detectsFork(fenAfterBest, moverColor, move.to);
  if (fork && fork.targets.length >= 2) {
    const t1 = fork.targets[0];
    const t2 = fork.targets[1];
    return {
      en: `Better was ${bestSan}, forking the ${PIECE_EN[t1.piece]} on ${t1.square} and the ${PIECE_EN[t2.piece]} on ${t2.square}.`,
      ru: `Лучше было ${bestSan} - вилка на ${PIECE_RU[t1.piece]} (${t1.square}) и ${PIECE_RU[t2.piece]} (${t2.square}).`,
    };
  }

  // 5. Winning capture
  if (move.captured) {
    const cBefore = new Chess(fenBefore);
    const defendersBefore = cBefore.attackers(move.to, opp);
    if (defendersBefore.length === 0) {
      return {
        en: `Better was ${bestSan}, winning the undefended ${PIECE_EN[move.captured]} on ${move.to}.`,
        ru: `Лучше было ${bestSan} - выигрыш незащищённого материала (${PIECE_RU[move.captured]} на ${move.to}).`,
      };
    }
    if (PIECE_VALUES[move.captured] > PIECE_VALUES[move.piece]) {
      return {
        en: `Better was ${bestSan}, winning material by capturing the ${PIECE_EN[move.captured]} on ${move.to}.`,
        ru: `Лучше было ${bestSan} - выгодное взятие (${PIECE_RU[move.captured]} на ${move.to}).`,
      };
    }
    return {
      en: `Better was ${bestSan}, capturing on ${move.to} and keeping the initiative (${bestPvSan.slice(0, 4).join(" ")}).`,
      ru: `Лучше было ${bestSan} - взятие на ${move.to} с сохранением инициативы (${bestPvSan.slice(0, 4).join(" ")}).`,
    };
  }

  // 6. Saves an attacked piece
  const cBefore = new Chess(fenBefore);
  const wasAttacked = cBefore.attackers(move.from, opp).length > 0;
  const nowSafe = cAfter.attackers(move.to, opp).length === 0;
  if (wasAttacked && nowSafe && move.piece !== "p" && move.piece !== "k") {
    return {
      en: `Better was ${bestSan}, moving your attacked ${PIECE_EN[move.piece]} to safety instead of playing ${playedSan}.`,
      ru: `Лучше было ${bestSan} - увести атакованную фигуру (${PIECE_RU[move.piece]}) из-под боя вместо ${playedSan}.`,
    };
  }

  // 7. Giving check with strong follow-up
  if (cAfter.inCheck()) {
    return {
      en: `Better was ${bestSan}, delivering a strong check that disrupts the opponent's king (${bestPvSan.slice(0, 4).join(" ")}).`,
      ru: `Лучше было ${bestSan} - сильный шах, нарушающий координацию соперника (${bestPvSan.slice(0, 4).join(" ")}).`,
    };
  }

  // 8. Developing a minor piece from back rank
  const backRank = moverColor === "w" ? "1" : "8";
  if ((move.piece === "n" || move.piece === "b") && move.from[1] === backRank) {
    return {
      en: `Better was ${bestSan}, developing your ${PIECE_EN[move.piece]} to an active square and fighting for the center.`,
      ru: `Лучше было ${bestSan} - развитие фигуры (${PIECE_RU_NOM[move.piece]}) на активное поле с борьбой за центр.`,
    };
  }

  // 9. General engine best line
  const lineStr = bestPvSan.slice(0, 4).join(" ");
  return {
    en: `Better was ${bestSan}, keeping a stronger position along the line ${lineStr}.`,
    ru: `Лучше было ${bestSan}, сохраняя более сильную позицию по варианту ${lineStr}.`,
  };
}

function buildCoachExplanation(params: {
  classification: MoveClass;
  move: Move;
  fenBefore: string;
  fenAfter: string;
  evalBefore: EngineLine | undefined;
  evalAfter: EngineLine | undefined;
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  bestLineSan: string[];
  refutationLineSan: string[];
  openingName?: string;
}): {
  headlineEn: string;
  bodyEn: string;
  betterEn?: string;
  headlineRu: string;
  bodyRu: string;
  betterRu?: string;
} {
  const {
    classification,
    move,
    fenBefore,
    fenAfter,
    evalBefore,
    evalAfter,
    bestMoveUci,
    bestMoveSan,
    bestLineSan,
    refutationLineSan,
    openingName,
  } = params;

  const mover = move.color;
  const isPlayedBest = bestMoveUci === `${move.from}${move.to}${move.promotion || ""}`;
  const better =
    !isPlayedBest && bestMoveUci && bestMoveSan
      ? describeBetterMove(fenBefore, bestMoveUci, bestMoveSan, bestLineSan, evalBefore, mover, move.san)
      : undefined;

  if (classification === "book") {
    return {
      headlineEn: `${move.san} is a book move`,
      bodyEn: openingName
        ? `Standard opening theory in the ${openingName}.`
        : "Standard opening theory.",
      headlineRu: `${move.san} - теоретический ход`,
      bodyRu: openingName
        ? `Классическая дебютная теория (${openingName}).`
        : "Стандартный дебютный ход по теории.",
    };
  }

  if (classification === "brilliant") {
    return {
      headlineEn: `${move.san} is brilliant!`,
      bodyEn: `A bold tactical sacrifice that maintains a strong position. Follow-up: ${refutationLineSan.slice(0, 4).join(" ") || bestLineSan.slice(0, 4).join(" ")}.`,
      headlineRu: `${move.san} - блестящий ход!`,
      bodyRu: `Смелая тактическая жертва, сохраняющая сильную позицию. Продолжение: ${refutationLineSan.slice(0, 4).join(" ") || bestLineSan.slice(0, 4).join(" ")}.`,
    };
  }

  if (classification === "great") {
    return {
      headlineEn: `${move.san} is a great find`,
      bodyEn: "You found the only strong move in a critical position.",
      headlineRu: `${move.san} - отличный единственный ход`,
      bodyRu: "Вы нашли единственный сильный ход в критической позиции.",
    };
  }

  if (classification === "best") {
    if (move.san.includes("#")) {
      return {
        headlineEn: `${move.san} - Checkmate!`,
        bodyEn: "Game over. You delivered checkmate.",
        headlineRu: `${move.san} - Мат!`,
        bodyRu: "Партия окончена, вы поставили мат.",
      };
    }
    return {
      headlineEn: `${move.san} is the best move`,
      bodyEn: move.captured
        ? `Clean capture of the ${PIECE_EN[move.captured]} on ${move.to}, matching Stockfish's top choice.`
        : "Matches Stockfish's top engine recommendation.",
      headlineRu: `${move.san} - лучший ход`,
      bodyRu: move.captured
        ? `Точное взятие (${PIECE_RU[move.captured]} на ${move.to}), совпадает с первой линией Stockfish.`
        : "Совпадает с лучшим ходом по оценке Stockfish.",
    };
  }

  if (classification === "excellent" || classification === "good") {
    return {
      headlineEn: `${move.san} is ${classification === "excellent" ? "an excellent" : "a good"} move`,
      bodyEn:
        classification === "excellent"
          ? "Very close to the engine's top choice, keeping your position solid."
          : "A playable move that keeps the game on track, though a slightly sharper option existed.",
      betterEn: better?.en,
      headlineRu: `${move.san} - ${classification === "excellent" ? "отличный" : "хороший"} ход`,
      bodyRu:
        classification === "excellent"
          ? "Почти на уровне первой линии движка, позиция остаётся надёжной."
          : "Вполне игровой ход, но у Stockfish был чуть более точный вариант.",
      betterRu: better?.ru,
    };
  }

  // Inaccuracy, Mistake, Miss, Blunder - explain specifically WHAT went wrong!
  const refFirstSan = refutationLineSan[0];
  const oppHasMate = evalAfter?.mate && evalAfter.mate > 0; // evalAfter is from opponent's perspective!
  const missedMate = evalBefore?.mate && evalBefore.mate > 0;
  const hanging = findHangingPiecesAfterMove(fenAfter, mover);

  let bodyEn = "";
  let bodyRu = "";

  if (oppHasMate) {
    const n = evalAfter!.mate!;
    bodyEn = `Allows forced checkmate in ${n}${refFirstSan ? ` starting with ${refFirstSan}` : ""}.`;
    bodyRu = `Допускает форсированный мат в ${n} ходов${refFirstSan ? `, начиная с ${refFirstSan}` : ""}.`;
  } else if (missedMate) {
    const n = evalBefore!.mate!;
    bodyEn = `Missed a forced checkmate in ${n} moves${bestMoveSan ? ` starting with ${bestMoveSan}` : ""}.`;
    bodyRu = `Упущен форсированный мат в ${n} ходов${bestMoveSan ? `, начиная с ${bestMoveSan}` : ""}.`;
  } else if (hanging.length > 0 && refFirstSan) {
    const h = hanging[0];
    bodyEn = `Leaves your ${PIECE_EN[h.piece]} on ${h.square} vulnerable, allowing the opponent to punish with ${refFirstSan} (${refutationLineSan.slice(0, 4).join(" ")}).`;
    bodyRu = `Оставляет под ударом вашу фигуру (${PIECE_RU_NOM[h.piece]} на ${h.square}), позволяя сопернику ответить ${refFirstSan} (${refutationLineSan.slice(0, 4).join(" ")}).`;
  } else if (classification === "miss") {
    bodyEn = `You missed a major tactical chance to seize a winning advantage.${refFirstSan ? ` After ${move.san}, the opponent can equalize with ${refFirstSan}.` : ""}`;
    bodyRu = `Упущен серьёзный тактический шанс получить решающий перевес.${refFirstSan ? ` После ${move.san} соперник перехватывает инициативу ходом ${refFirstSan}.` : ""}`;
  } else if (refFirstSan) {
    bodyEn = `Weakens your position and lets the opponent seize the initiative with ${refFirstSan} (${refutationLineSan.slice(0, 4).join(" ")}).`;
    bodyRu = `Ослабляет позицию и позволяет сопернику перехватить инициативу ходом ${refFirstSan} (${refutationLineSan.slice(0, 4).join(" ")}).`;
  } else {
    bodyEn = "Gives away advantage compared to the strongest continuation.";
    bodyRu = "Упускает преимущество по сравнению с сильнейшим продолжением.";
  }

  const labelEn = CLASS_META[classification].labelEn.toLowerCase();
  const labelRu = CLASS_META[classification].labelRu.toLowerCase();

  return {
    headlineEn: `${move.san} is ${classification === "inaccuracy" ? "an" : "a"} ${labelEn}`,
    bodyEn,
    betterEn: better?.en,
    headlineRu: `${move.san} - ${labelRu}`,
    bodyRu,
    betterRu: better?.ru,
  };
}

export function buildGameReviewReport(
  pgn: string,
  positionEvals: PositionEval[] // length = moves.length + 1 (before move 0 .. after last move)
): GameReviewReport {
  const loader = new Chess();
  loader.loadPgn(pgn);

  const rawHeaders = loader.header();
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawHeaders)) {
    if (typeof v === "string") headers[k] = v;
  }

  const history = loader.history({ verbose: true });
  const uciMoves = history.map((m) => `${m.from}${m.to}${m.promotion || ""}`);

  let detectedOpeningName = headers.Opening || "Unclassified Opening";
  let detectedOpeningEco = headers.ECO || "";
  const fullOpening = detectOpeningAtPly(uciMoves, uciMoves.length - 1);
  if (fullOpening) {
    detectedOpeningName = fullOpening.name;
    detectedOpeningEco = fullOpening.eco;
  }

  const emptyCounts = (): Record<MoveClass, number> => ({
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  });

  const whiteCounts = emptyCounts();
  const blackCounts = emptyCounts();
  const whiteAccs: number[] = [];
  const blackAccs: number[] = [];
  const analyzedMoves: AnalyzedMove[] = [];

  for (let i = 0; i < history.length; i++) {
    const move = history[i];
    const evalBeforePos = positionEvals[i];
    const evalAfterPos = positionEvals[i + 1];

    const bestBefore = evalBeforePos?.lines[0];
    const secondBefore = evalBeforePos?.lines[1];
    const bestAfter = evalAfterPos?.lines[0];

    const beforeWhite = lineToWhiteCp(bestBefore, move.color);
    const oppColor: Color = move.color === "w" ? "b" : "w";

    // Handle terminal checkmate / stalemate positions cleanly
    const cAfter = new Chess(move.after);
    let afterWhite: { cp: number; mate?: number };
    if (cAfter.isCheckmate()) {
      afterWhite = { cp: move.color === "w" ? 10000 : -10000, mate: 0 };
    } else if (cAfter.isDraw()) {
      afterWhite = { cp: 0 };
    } else {
      afterWhite = lineToWhiteCp(bestAfter, oppColor);
    }

    const whiteWinBefore = cpToWhiteWinPct(beforeWhite.cp, beforeWhite.mate);
    const whiteWinAfter = cpToWhiteWinPct(afterWhite.cp, afterWhite.mate);
    const winPctBefore = move.color === "w" ? whiteWinBefore : 100 - whiteWinBefore;
    const winPctAfter = move.color === "w" ? whiteWinAfter : 100 - whiteWinAfter;
    const winPctLoss = Math.max(0, winPctBefore - winPctAfter);

    const bestUci = bestBefore?.pv[0] || null;
    const playedUci = `${move.from}${move.to}${move.promotion || ""}`;
    const isPlayedBest = Boolean(bestUci && bestUci === playedUci) || cAfter.isCheckmate();

    const bestMoveObj = bestUci ? uciToMoveObj(move.before, bestUci) : null;
    const bestMoveSan = bestMoveObj?.san || null;
    const bestLineUci = bestBefore?.pv.slice(0, 6) || [];
    const bestLineSan = uciPvToSan(move.before, bestLineUci, 6);
    const refutationLineUci = bestAfter?.pv.slice(0, 6) || [];
    const refutationLineSan = uciPvToSan(move.after, refutationLineUci, 6);

    // Check book move
    const bookHit = isBookPly(uciMoves, i);

    // Check Great Move (only strong move in position: big gap between #1 and #2)
    let isOnlyMove = false;
    if (isPlayedBest && secondBefore) {
      const secondWhite = lineToWhiteCp(secondBefore, move.color);
      const secondWinWhite = cpToWhiteWinPct(secondWhite.cp, secondWhite.mate);
      const secondWinMover = move.color === "w" ? secondWinWhite : 100 - secondWinWhite;
      if (winPctBefore - secondWinMover >= 16) {
        isOnlyMove = true;
      }
    }

    // Check Brilliant (sacrifices material or leaves a non-pawn piece en prise, yet stays top move & favorable/equal)
    let isBrilliant = false;
    if (!bookHit && (isPlayedBest || winPctLoss <= 2.5) && winPctAfter >= 52 && i >= 6) {
      const matBefore = materialBalance(move.before, move.color);
      const matAfter = materialBalance(move.after, move.color);
      const hangingAfter = findHangingPiecesAfterMove(move.after, move.color).filter(
        (h) => PIECE_VALUES[h.piece] >= 3
      );
      const sacrificedPiece =
        matAfter < matBefore ||
        (hangingAfter.length > 0 && !move.captured && PIECE_VALUES[move.piece] >= 3);
      if (sacrificedPiece && isOnlyMove) {
        isBrilliant = true;
      }
    }

    // Classify
    let classification: MoveClass;
    if (bookHit) {
      classification = "book";
    } else if (isBrilliant) {
      classification = "brilliant";
    } else if (isOnlyMove && winPctLoss <= 2) {
      classification = "great";
    } else if (isPlayedBest || winPctLoss <= 1.5) {
      classification = "best";
    } else if (winPctLoss <= 4.5) {
      classification = "excellent";
    } else if (winPctLoss <= 8.5) {
      classification = "good";
    } else if (winPctLoss <= 14.5) {
      classification = "inaccuracy";
    } else if (
      winPctBefore >= 72 &&
      winPctAfter >= 42 &&
      winPctLoss >= 18 &&
      !(bestAfter?.mate && bestAfter.mate > 0)
    ) {
      classification = "miss";
    } else if (winPctLoss <= 24) {
      classification = "mistake";
    } else {
      classification = "blunder";
    }

    const moveAccuracy = classification === "book" ? 100 : winLossToAccuracy(winPctLoss);

    if (move.color === "w") {
      whiteCounts[classification]++;
      whiteAccs.push(moveAccuracy);
    } else {
      blackCounts[classification]++;
      blackAccs.push(moveAccuracy);
    }

    const coach = buildCoachExplanation({
      classification,
      move,
      fenBefore: move.before,
      fenAfter: move.after,
      evalBefore: bestBefore,
      evalAfter: bestAfter,
      bestMoveUci: bestUci,
      bestMoveSan,
      bestLineSan,
      refutationLineSan,
      openingName: bookHit?.name,
    });

    analyzedMoves.push({
      ply: i,
      moveNumber: Math.floor(i / 2) + 1,
      color: move.color,
      san: move.san,
      uci: playedUci,
      from: move.from,
      to: move.to,
      fenBefore: move.before,
      fenAfter: move.after,
      classification,
      evalBeforeWhiteCp: beforeWhite.cp,
      evalAfterWhiteCp: afterWhite.cp,
      mateBeforeWhite: beforeWhite.mate,
      mateAfterWhite: afterWhite.mate,
      winPctBefore,
      winPctAfter,
      winPctLoss,
      moveAccuracy,
      bestMoveUci: bestUci,
      bestMoveSan,
      bestMoveFrom: bestMoveObj?.from || null,
      bestMoveTo: bestMoveObj?.to || null,
      bestLineSan,
      bestLineUci,
      refutationLineSan,
      refutationLineUci,
      openingName: bookHit?.name,
      coachHeadlineEn: coach.headlineEn,
      coachBodyEn: coach.bodyEn,
      betterMoveNoteEn: coach.betterEn,
      coachHeadlineRu: coach.headlineRu,
      coachBodyRu: coach.bodyRu,
      betterMoveNoteRu: coach.betterRu,
    });
  }

  const avg = (arr: number[]) =>
    arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : 0;

  return {
    headers,
    openingName: detectedOpeningName,
    openingEco: detectedOpeningEco,
    moves: analyzedMoves,
    whiteAccuracy: avg(whiteAccs),
    blackAccuracy: avg(blackAccs),
    whiteCounts,
    blackCounts,
  };
}
