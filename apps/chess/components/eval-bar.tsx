"use client";

import * as React from "react";
import { cpToWhiteWinPct, formatEvalLabel } from "@/lib/coach";

export function EvalBar({
  cp,
  mate,
  flipped = false,
}: {
  cp: number;
  mate?: number;
  flipped?: boolean;
}) {
  const whitePct = cpToWhiteWinPct(cp, mate);
  const label = formatEvalLabel(cp, mate);
  const whiteAhead = typeof mate === "number" ? mate >= 0 : cp >= 0;

  return (
    <div
      aria-label={`Evaluation ${label}`}
      className="relative w-7 sm:w-8 shrink-0 rounded-lg overflow-hidden border border-white/[0.1] bg-[#18181b] flex flex-col justify-end select-none"
    >
      {/* White portion */}
      <div
        className="w-full bg-[#f4f4f5] transition-[height] duration-300 ease-out"
        style={{
          height: `${flipped ? 100 - whitePct : whitePct}%`,
          ...(flipped ? { position: "absolute", top: 0, backgroundColor: "#18181b" } : {}),
        }}
      />
      {flipped && (
        <div
          className="w-full bg-[#f4f4f5] transition-[height] duration-300 ease-out absolute top-0 left-0 right-0"
          style={{ height: `${whitePct}%` }}
        />
      )}

      {/* Midline */}
      <div className="absolute left-0 right-0 top-1/2 h-px bg-zinc-500/50 pointer-events-none" />

      {/* Score label */}
      <span
        className={`absolute left-0 right-0 text-center font-mono text-[9px] sm:text-[10px] font-semibold leading-none px-0.5 pointer-events-none ${
          (whiteAhead && !flipped) || (!whiteAhead && flipped)
            ? "bottom-1.5 text-[#09090b]"
            : "top-1.5 text-zinc-200"
        }`}
      >
        {label}
      </span>
    </div>
  );
}
