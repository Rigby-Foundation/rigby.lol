"use client";

import * as React from "react";
import { type AnalyzedMove, CLASS_META, cpToWhiteWinPct } from "@/lib/coach";

export function EvalGraph({
  moves,
  activePly,
  onSelectPly,
}: {
  moves: AnalyzedMove[];
  activePly: number; // -1 = startpos, 0..moves.length-1
  onSelectPly: (ply: number) => void;
}) {
  if (moves.length === 0) return null;

  const width = 400;
  const height = 84;
  const points: { x: number; y: number; ply: number; move?: AnalyzedMove }[] = [];

  // Start position (ply -1)
  points.push({ x: 0, y: height / 2, ply: -1 });
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const whitePct = cpToWhiteWinPct(m.evalAfterWhiteCp, m.mateAfterWhite);
    const x = ((i + 1) / moves.length) * width;
    const y = height - (whitePct / 100) * height;
    points.push({ x, y, ply: i, move: m });
  }

  const linePath = points
    .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L${width},${height} L0,${height} Z`;

  const activePoint = points.find((p) => p.ply === activePly) || points[0];

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const idx = Math.round(frac * moves.length) - 1;
    onSelectPly(Math.max(-1, Math.min(moves.length - 1, idx)));
  };

  return (
    <div className="rounded-lg border border-white/[0.08] bg-[#09090b] p-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        onClick={handleClick}
        className="w-full h-20 cursor-pointer block"
      >
        {/* Black background & White area */}
        <rect x="0" y="0" width={width} height={height} fill="#141418" />
        <path d={areaPath} fill="rgba(255,255,255,0.16)" />

        {/* Equal 50% line */}
        <line
          x1="0"
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke="rgba(255,255,255,0.12)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {/* Eval curve */}
        <path d={linePath} fill="none" stroke="#e4e4e7" strokeWidth="1.6" />

        {/* Notable move dots (blunders, mistakes, misses, brilliants) */}
        {points.map((p) => {
          if (!p.move) return null;
          const cls = p.move.classification;
          if (cls !== "blunder" && cls !== "mistake" && cls !== "miss" && cls !== "brilliant") {
            return null;
          }
          return (
            <circle
              key={p.ply}
              cx={p.x}
              cy={p.y}
              r={cls === "blunder" || cls === "brilliant" ? 3.5 : 2.8}
              fill={CLASS_META[cls].color}
            />
          );
        })}

        {/* Active ply marker */}
        <line
          x1={activePoint.x}
          y1="0"
          x2={activePoint.x}
          y2={height}
          stroke="#FF5A1F"
          strokeWidth="1.5"
        />
        <circle cx={activePoint.x} cy={activePoint.y} r="4" fill="#FF5A1F" />
      </svg>
    </div>
  );
}
