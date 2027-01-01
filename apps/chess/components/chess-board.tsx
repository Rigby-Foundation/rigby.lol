"use client";

import * as React from "react";
import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";
import { CLASS_META, type MoveClass } from "@/lib/coach";
import {
  ANIM_SPEED_MS,
  BOARD_THEMES,
  type BoardThemeId,
  type PieceStyleId,
} from "@/lib/settings";
import { playChessSound } from "@/lib/sounds";
import { ChessPieceSvg } from "./chess-pieces";
import { useChessPlatform } from "./platform-shell";

export interface BoardArrow {
  from: Square;
  to: Square;
  color: string;
  opacity?: number;
}

export interface PremoveSpec {
  from: Square;
  to: Square;
  promotion?: string;
}

export type BoardTheme = BoardThemeId;

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"] as const;

function squareToGridPos(sq: Square, flipped: boolean): { col: number; row: number } {
  const fileIdx = sq.charCodeAt(0) - 97;
  const rankIdx = 8 - Number(sq[1]);
  return {
    col: flipped ? 7 - fileIdx : fileIdx,
    row: flipped ? 7 - rankIdx : rankIdx,
  };
}

function squareToCoords(sq: Square, flipped: boolean): { x: number; y: number } {
  const { col, row } = squareToGridPos(sq, flipped);
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

function pointToSquare(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  flipped: boolean
): Square | null {
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return null;
  const col = Math.min(7, Math.max(0, Math.floor((x / rect.width) * 8)));
  const row = Math.min(7, Math.max(0, Math.floor((y / rect.height) * 8)));
  const fileIdx = flipped ? 7 - col : col;
  const rankIdx = flipped ? 7 - row : row;
  return `${FILES[fileIdx]}${RANKS[rankIdx]}` as Square;
}

function getPremoveTargets(chess: Chess, from: Square, color: Color): Set<Square> {
  const piece = chess.get(from);
  const targets = new Set<Square>();
  if (!piece || piece.color !== color) return targets;

  const f0 = from.charCodeAt(0) - 97;
  const r0 = Number(from[1]) - 1;
  const add = (f: number, r: number) => {
    if (f >= 0 && f < 8 && r >= 0 && r < 8) {
      targets.add(`${FILES[f]}${r + 1}` as Square);
    }
  };

  if (piece.type === "p") {
    const dir = color === "w" ? 1 : -1;
    add(f0, r0 + dir);
    if ((color === "w" && r0 === 1) || (color === "b" && r0 === 6)) add(f0, r0 + 2 * dir);
    add(f0 - 1, r0 + dir);
    add(f0 + 1, r0 + dir);
  } else if (piece.type === "n") {
    for (const [df, dr] of [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ]) {
      add(f0 + df, r0 + dr);
    }
  } else if (piece.type === "k") {
    for (let df = -1; df <= 1; df++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (df !== 0 || dr !== 0) add(f0 + df, r0 + dr);
      }
    }
    if ((color === "w" && from === "e1") || (color === "b" && from === "e8")) {
      add(f0 + 2, r0);
      add(f0 - 2, r0);
    }
  } else {
    const dirs: [number, number][] = [];
    if (piece.type === "b" || piece.type === "q") dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    if (piece.type === "r" || piece.type === "q") dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    for (const [df, dr] of dirs) {
      for (let step = 1; step < 8; step++) add(f0 + df * step, r0 + dr * step);
    }
  }
  targets.delete(from);
  return targets;
}

export function ChessBoard({
  fen,
  flipped = false,
  theme,
  pieceStyle,
  lastMove,
  badgeSquare,
  badgeClass,
  arrows = [],
  interactive = false,
  playerColor = null,
  allowPremoves = false,
  premove = null,
  muted,
  onPremoveChange,
  onMoveAttempt,
}: {
  fen: string;
  flipped?: boolean;
  theme?: BoardTheme;
  pieceStyle?: PieceStyleId;
  lastMove?: { from: Square; to: Square } | null;
  badgeSquare?: Square | null;
  badgeClass?: MoveClass | null;
  arrows?: BoardArrow[];
  interactive?: boolean;
  playerColor?: Color | null;
  allowPremoves?: boolean;
  premove?: PremoveSpec | null;
  muted?: boolean;
  onPremoveChange?: (pm: PremoveSpec | null) => void;
  onMoveAttempt?: (from: Square, to: Square, promotion?: string) => void;
}) {
  const { settings, muted: globalMuted } = useChessPlatform();
  const effectiveThemeId: BoardThemeId = theme || settings.boardTheme;
  const effectivePieceStyle: PieceStyleId = pieceStyle || settings.pieceStyle;
  const effectiveMuted = muted ?? globalMuted;
  const animMs = ANIM_SPEED_MS[settings.animSpeed];

  const boardRef = React.useRef<HTMLDivElement | null>(null);
  const [selected, setSelected] = React.useState<Square | null>(null);
  const [pendingPromo, setPendingPromo] = React.useState<{
    from: Square;
    to: Square;
    color: Color;
  } | null>(null);
  const [dragState, setDragState] = React.useState<{
    from: Square;
    color: Color;
    type: PieceSymbol;
    startX: number;
    startY: number;
    relX: number;
    relY: number;
    moved: boolean;
    pointerId: number;
  } | null>(null);
  const dragRef = React.useRef<typeof dragState>(null);
  dragRef.current = dragState;

  // Smooth piece sliding animation state (triggered whenever fen+lastMove updates without a local drag-drop)
  const [slideAnim, setSlideAnim] = React.useState<{
    square: Square;
    dxPct: number;
    dyPct: number;
    active: boolean;
    key: number;
  } | null>(null);
  const prevFenRef = React.useRef<string>(fen);
  const skippedDragKeyRef = React.useRef<string | null>(null);

  React.useLayoutEffect(() => {
    const prevFen = prevFenRef.current;
    prevFenRef.current = fen;

    if (prevFen === fen || !lastMove || animMs <= 0) {
      setSlideAnim(null);
      return;
    }

    const moveKey = `${lastMove.from}-${lastMove.to}`;
    if (skippedDragKeyRef.current === moveKey) {
      skippedDragKeyRef.current = null;
      setSlideAnim(null);
      return;
    }

    const fromPos = squareToGridPos(lastMove.from, flipped);
    const toPos = squareToGridPos(lastMove.to, flipped);
    const dxPct = (fromPos.col - toPos.col) * 100;
    const dyPct = (fromPos.row - toPos.row) * 100;

    if (dxPct === 0 && dyPct === 0) return;

    const animKey = Date.now();
    // 1. Place piece at its starting offset (no transition yet)
    setSlideAnim({ square: lastMove.to, dxPct, dyPct, active: false, key: animKey });

    // 2. Next frame: transition smoothly to (0, 0)
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setSlideAnim((curr) => (curr && curr.key === animKey ? { ...curr, active: true } : curr));
      });
    });

    const timer = window.setTimeout(() => {
      setSlideAnim((curr) => (curr && curr.key === animKey ? null : curr));
    }, animMs + 40);

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(timer);
    };
  }, [fen, lastMove?.from, lastMove?.to, flipped, animMs]);

  const chess = React.useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      try {
        return new Chess(fen, { skipValidation: true });
      } catch {
        return new Chess();
      }
    }
  }, [fen]);

  const turn = chess.turn();
  const isMyTurn = !playerColor || turn === playerColor;
  const canPremoveNow = Boolean(
    interactive && allowPremoves && settings.enablePremoves && playerColor && turn !== playerColor
  );

  React.useEffect(() => {
    setSelected(null);
    setPendingPromo(null);
  }, [fen, interactive]);

  const board = chess.board();
  const inCheckColor = chess.inCheck() ? turn : null;

  const legalTargets = React.useMemo(() => {
    if (!interactive || !selected) return new Set<Square>();
    if (isMyTurn) {
      const moves = chess.moves({ square: selected, verbose: true });
      return new Set(moves.map((m) => m.to));
    }
    if (canPremoveNow && playerColor) {
      return getPremoveTargets(chess, selected, playerColor);
    }
    return new Set<Square>();
  }, [chess, interactive, selected, isMyTurn, canPremoveNow, playerColor]);

  const attemptMoveOrPremove = React.useCallback(
    (from: Square, to: Square, viaDrag = false) => {
      if (!interactive) return false;
      const piece = chess.get(from);
      if (!piece) return false;

      if (isMyTurn) {
        if (!onMoveAttempt) return false;
        const legal = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
        if (legal.length === 0) return false;
        if (viaDrag) skippedDragKeyRef.current = `${from}-${to}`;
        const isPromo = legal.some((m) => Boolean(m.promotion));
        if (isPromo) {
          if (settings.autoQueen) {
            onMoveAttempt(from, to, "q");
          } else {
            setPendingPromo({ from, to, color: piece.color });
          }
          setSelected(null);
          return true;
        }
        onMoveAttempt(from, to);
        setSelected(null);
        return true;
      }

      if (canPremoveNow && playerColor && piece.color === playerColor && onPremoveChange) {
        const targets = getPremoveTargets(chess, from, playerColor);
        if (!targets.has(to)) return false;
        const isPromo =
          piece.type === "p" &&
          ((playerColor === "w" && to[1] === "8") || (playerColor === "b" && to[1] === "1"));
        onPremoveChange({ from, to, promotion: isPromo ? "q" : undefined });
        playChessSound("premove", effectiveMuted);
        setSelected(null);
        return true;
      }
      return false;
    },
    [
      chess,
      interactive,
      isMyTurn,
      canPremoveNow,
      playerColor,
      onMoveAttempt,
      onPremoveChange,
      effectiveMuted,
      settings.autoQueen,
    ]
  );

  const flippedRef = React.useRef(flipped);
  flippedRef.current = flipped;
  const attemptMoveRef = React.useRef(attemptMoveOrPremove);
  attemptMoveRef.current = attemptMoveOrPremove;

  const isDraggingActive = Boolean(dragState);

  // Attach window pointer listeners ONCE per drag gesture (never re-bound per frame!)
  React.useEffect(() => {
    if (!isDraggingActive) return;

    const onPointerMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      const rect = boardRef.current?.getBoundingClientRect();
      if (!rect) return;
      const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      const moved = cur.moved || dist >= 6;
      const next = {
        ...cur,
        relX: e.clientX - rect.left,
        relY: e.clientY - rect.top,
        moved,
      };
      dragRef.current = next;
      setDragState(next);
    };

    const finishDrag = (e: PointerEvent, cancelled: boolean) => {
      const cur = dragRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      if (!cancelled && cur.moved) {
        const rect = boardRef.current?.getBoundingClientRect();
        if (rect) {
          const targetSq = pointToSquare(e.clientX, e.clientY, rect, flippedRef.current);
          if (targetSq && targetSq !== cur.from) {
            attemptMoveRef.current(cur.from, targetSq, true);
          }
        }
      }
      dragRef.current = null;
      setDragState(null);
    };

    const onPointerUp = (e: PointerEvent) => finishDrag(e, false);
    const onPointerCancel = (e: PointerEvent) => finishDrag(e, true);

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
    };
  }, [isDraggingActive]);

  const handleSquarePointerDown = (e: React.PointerEvent, sq: Square) => {
    if (!interactive) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!e.isPrimary) return;

    if (selected && legalTargets.has(sq)) {
      attemptMoveOrPremove(selected, sq, false);
      return;
    }

    const clicked = chess.get(sq);
    const selectableColor = playerColor || turn;
    if (clicked && clicked.color === selectableColor && (isMyTurn || canPremoveNow)) {
      // Tap same already-selected square to deselect on release if not dragged? Keep selected so drag or tap-target both work seamlessly!
      setSelected(sq);
      const rect = boardRef.current?.getBoundingClientRect();
      const next = {
        from: sq,
        color: clicked.color,
        type: clicked.type,
        startX: e.clientX,
        startY: e.clientY,
        relX: rect ? e.clientX - rect.left : 0,
        relY: rect ? e.clientY - rect.top : 0,
        moved: false,
        pointerId: e.pointerId,
      };
      dragRef.current = next;
      setDragState(next);
    } else {
      setSelected(null);
      if (premove && onPremoveChange) onPremoveChange(null);
    }
  };

  const orderedRanks = flipped ? [...RANKS].reverse() : [...RANKS];
  const orderedFiles = flipped ? [...FILES].reverse() : [...FILES];

  const palette = BOARD_THEMES[effectiveThemeId] || BOARD_THEMES.slate;
  const badgeMeta = badgeClass ? CLASS_META[badgeClass] : null;

  return (
    <div
      ref={boardRef}
      onContextMenu={(e) => {
        if (premove && onPremoveChange) {
          e.preventDefault();
          onPremoveChange(null);
        }
      }}
      className="relative w-full aspect-square select-none touch-none rounded-xl border border-white/[0.1] shadow-2xl"
    >
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full rounded-xl overflow-hidden">
        {orderedRanks.map((rank, rIdx) =>
          orderedFiles.map((file, fIdx) => {
            const sq = `${file}${rank}` as Square;
            const boardRow = 8 - Number(rank);
            const boardCol = file.charCodeAt(0) - 97;
            const isLight = (boardRow + boardCol) % 2 === 0;
            const piece = board[boardRow]?.[boardCol];
            const isLast =
              settings.highlightLastMove &&
              lastMove &&
              (lastMove.from === sq || lastMove.to === sq);
            const isSelected = selected === sq;
            const isPremoveSq = premove && (premove.from === sq || premove.to === sq);
            const isTarget = settings.showLegalMoves && legalTargets.has(sq);
            const isKingInCheck = Boolean(
              inCheckColor && piece?.type === "k" && piece.color === inCheckColor
            );
            const showBadge = Boolean(badgeSquare === sq && badgeMeta);
            const isBeingDragged = Boolean(dragState?.moved && dragState.from === sq);
            const isAnimatingPiece = Boolean(slideAnim && slideAnim.square === sq);

            const pieceAnimStyle: React.CSSProperties = isAnimatingPiece
              ? {
                  transform: slideAnim!.active
                    ? "translate3d(0%, 0%, 0)"
                    : `translate3d(${slideAnim!.dxPct}%, ${slideAnim!.dyPct}%, 0)`,
                  transition: slideAnim!.active
                    ? `transform ${animMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
                    : "none",
                  zIndex: 25,
                  willChange: "transform",
                }
              : {};

            return (
              <div
                key={sq}
                onPointerDown={(e) => handleSquarePointerDown(e, sq)}
                style={{ backgroundColor: isLight ? palette.light : palette.dark }}
                className={`relative flex items-center justify-center touch-none select-none ${
                  interactive ? "cursor-pointer" : ""
                }`}
              >
                {/* Last move highlight */}
                {isLast && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ backgroundColor: palette.lastMove }}
                  />
                )}

                {/* Queued premove highlight */}
                {isPremoveSq && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ backgroundColor: "rgba(168, 85, 247, 0.48)" }}
                  />
                )}

                {/* Selected highlight */}
                {isSelected && (
                  <div className="absolute inset-0 bg-amber-400/35 pointer-events-none" />
                )}

                {/* Check highlight */}
                {isKingInCheck && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        "radial-gradient(circle, rgba(239,68,68,0.85) 0%, rgba(239,68,68,0.2) 65%, transparent 100%)",
                    }}
                  />
                )}

                {/* Coordinates */}
                {settings.showCoordinates && fIdx === 0 && (
                  <span
                    className="absolute top-0.5 left-1 text-[10px] font-mono font-semibold leading-none pointer-events-none"
                    style={{ color: isLight ? palette.coordLight : palette.coordDark }}
                  >
                    {rank}
                  </span>
                )}
                {settings.showCoordinates && rIdx === 7 && (
                  <span
                    className="absolute bottom-0.5 right-1 text-[10px] font-mono font-semibold leading-none pointer-events-none"
                    style={{ color: isLight ? palette.coordLight : palette.coordDark }}
                  >
                    {file}
                  </span>
                )}

                {/* Legal target indicator */}
                {isTarget && !piece && (
                  <div
                    className={`h-[26%] w-[26%] rounded-full pointer-events-none z-10 ${
                      canPremoveNow ? "bg-purple-400/55" : "bg-black/30"
                    }`}
                  />
                )}
                {isTarget && piece && (
                  <div
                    className={`absolute inset-1 rounded-full border-[4px] pointer-events-none z-10 ${
                      canPremoveNow ? "border-purple-400/60" : "border-black/30"
                    }`}
                  />
                )}

                {/* Piece (with exact 1-square smooth slide animation!) */}
                {piece && !isBeingDragged && (
                  <div
                    style={pieceAnimStyle}
                    className="relative z-10 w-full h-full flex items-center justify-center pointer-events-none"
                  >
                    <div className="w-[86%] h-[86%] drop-shadow-[0_2px_2px_rgba(0,0,0,0.35)]">
                      <ChessPieceSvg
                        color={piece.color}
                        type={piece.type}
                        pieceStyle={effectivePieceStyle}
                      />
                    </div>
                  </div>
                )}

                {/* Classification badge */}
                {showBadge && badgeMeta && (
                  <div
                    title={badgeMeta.labelEn}
                    style={{ backgroundColor: badgeMeta.bg }}
                    className="absolute -top-0.5 -right-0.5 z-30 flex h-[34%] w-[34%] min-h-[18px] min-w-[18px] items-center justify-center rounded-full border-[1.5px] border-[#09090b] text-[10px] sm:text-[11px] font-bold leading-none text-white shadow-md pointer-events-none"
                  >
                    {badgeMeta.symbol === "📖" ? "B" : badgeMeta.symbol}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* SVG Arrows Overlay */}
      {arrows.length > 0 && (
        <svg
          viewBox="0 0 800 800"
          className="absolute inset-0 w-full h-full pointer-events-none z-20"
        >
          <defs>
            {arrows.map((a, idx) => (
              <marker
                key={`m-${idx}`}
                id={`arrowhead-${idx}`}
                markerWidth="4"
                markerHeight="4"
                refX="2.4"
                refY="2"
                orient="auto"
              >
                <polygon points="0 0, 4 2, 0 4" fill={a.color} />
              </marker>
            ))}
          </defs>
          {arrows.map((a, idx) => {
            const start = squareToCoords(a.from, flipped);
            const end = squareToCoords(a.to, flipped);
            const dx = end.x - start.x;
            const dy = end.y - start.y;
            const len = Math.hypot(dx, dy);
            if (len < 1) return null;
            const ux = dx / len;
            const uy = dy / len;
            return (
              <line
                key={`arr-${idx}-${a.from}-${a.to}`}
                x1={start.x + ux * 20}
                y1={start.y + uy * 20}
                x2={end.x - ux * 24}
                y2={end.y - uy * 24}
                stroke={a.color}
                strokeWidth="15"
                strokeLinecap="round"
                opacity={a.opacity ?? 0.85}
                markerEnd={`url(#arrowhead-${idx})`}
              />
            );
          })}
        </svg>
      )}

      {/* Dragging piece ghost — positioned relative to board container so parent CSS transforms/scroll NEVER offset it */}
      {dragState?.moved && (
        <div
          style={{
            position: "absolute",
            left: dragState.relX,
            top: dragState.relY,
            width: "12.5%",
            height: "12.5%",
            transform: "translate(-50%, -50%) scale(1.12)",
            pointerEvents: "none",
            zIndex: 60,
            willChange: "left, top",
          }}
          className="flex items-center justify-center drop-shadow-[0_8px_14px_rgba(0,0,0,0.55)]"
        >
          <div className="w-[88%] h-[88%]">
            <ChessPieceSvg
              color={dragState.color}
              type={dragState.type}
              pieceStyle={effectivePieceStyle}
            />
          </div>
        </div>
      )}

      {/* Pawn Promotion Picker */}
      {pendingPromo && (
        <div className="absolute inset-0 z-40 bg-black/60 backdrop-blur-[2px] flex items-center justify-center">
          <div className="rounded-xl border border-white/15 bg-[#0c0c0f] p-3 shadow-2xl space-y-2">
            <div className="text-center text-xs font-medium text-zinc-400">Promote to</div>
            <div className="flex items-center gap-2">
              {(["q", "r", "b", "n"] as PieceSymbol[]).map((promo) => (
                <button
                  key={promo}
                  type="button"
                  onClick={() => {
                    onMoveAttempt?.(pendingPromo.from, pendingPromo.to, promo);
                    setPendingPromo(null);
                  }}
                  className="h-14 w-14 rounded-lg border border-white/[0.1] bg-[#141418] hover:bg-white/[0.1] p-1.5 cursor-pointer transition-colors"
                >
                  <ChessPieceSvg
                    color={pendingPromo.color}
                    type={promo}
                    pieceStyle={effectivePieceStyle}
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
