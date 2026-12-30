// Rigby FairPlay - Multi-signal behavioral & statistical anti-cheat analyzer

export interface MoveTelemetrySample {
  ply: number;
  color: "w" | "b";
  thinkMs: number;
  tabBlurs: number;
  focusLostMs: number;
  isCapture: boolean;
  legalMoves: number;
  wasPremove?: boolean;
}

export interface FairPlaySideReport {
  score: number; // 0 (clean) .. 100 (highly suspicious)
  status: "clean" | "watch" | "flagged";
  timingCv: number | null; // coefficient of variation on think times
  avgThinkMs: number;
  totalTabBlurs: number;
  totalFocusLostMs: number;
  flags: string[];
}

export function analyzeSideFairPlay(
  samples: MoveTelemetrySample[],
  options?: { accuracy?: number; playerRating?: number }
): FairPlaySideReport {
  const flags: string[] = [];
  if (samples.length < 8) {
    return {
      score: 0,
      status: "clean",
      timingCv: null,
      avgThinkMs: 0,
      totalTabBlurs: samples.reduce((s, x) => s + (x.tabBlurs || 0), 0),
      totalFocusLostMs: samples.reduce((s, x) => s + (x.focusLostMs || 0), 0),
      flags: ["Too few moves for statistical profiling"],
    };
  }

  // Exclude opening first 4 moves & instant premoves for timing profile
  const midgame = samples.filter((s) => s.ply >= 8 && !s.wasPremove && s.thinkMs > 150);
  const times = midgame.map((s) => s.thinkMs);
  const avgThinkMs = times.length ? times.reduce((a, b) => a + b, 0) / times.length : 0;

  let timingCv: number | null = null;
  let score = 0;

  // 1. Metronome / Flat Timing Detection
  // Humans think fast on trivial moves (<=4 legal moves or obvious recaptures) and slow on complex moves.
  // Engine cheaters often have an unnaturally low Coefficient of Variation (CV) in the 2.5s - 9s band.
  if (times.length >= 10 && avgThinkMs >= 2000) {
    const variance =
      times.reduce((sum, x) => sum + Math.pow(x - avgThinkMs, 2), 0) / times.length;
    const stdDev = Math.sqrt(variance);
    timingCv = avgThinkMs > 0 ? stdDev / avgThinkMs : null;

    if (timingCv !== null && timingCv < 0.24 && avgThinkMs >= 2500 && avgThinkMs <= 12000) {
      score += 36;
      flags.push(
        `Metronome timing pattern detected (CV ${timingCv.toFixed(2)}, avg ${(avgThinkMs / 1000).toFixed(1)}s)`
      );
    } else if (timingCv !== null && timingCv < 0.34 && avgThinkMs >= 2500) {
      score += 16;
      flags.push(`Unusually uniform move cadence (CV ${timingCv.toFixed(2)})`);
    }
  }

  // 2. Trivial vs Complex timing inversion
  const forcedMoves = midgame.filter((m) => m.legalMoves <= 4);
  const complexMoves = midgame.filter((m) => m.legalMoves >= 28);
  if (forcedMoves.length >= 3 && complexMoves.length >= 5) {
    const avgForced = forcedMoves.reduce((a, b) => a + b.thinkMs, 0) / forcedMoves.length;
    const avgComplex = complexMoves.reduce((a, b) => a + b.thinkMs, 0) / complexMoves.length;
    if (avgForced > 2200 && avgComplex > 0 && avgForced / avgComplex > 0.85) {
      score += 18;
      flags.push(
        `Spent nearly equal time on forced moves (${(avgForced / 1000).toFixed(1)}s) as complex positions (${(avgComplex / 1000).toFixed(1)}s)`
      );
    }
  }

  // 3. Tab Blur / Focus-Loss Correlation
  const totalTabBlurs = samples.reduce((s, x) => s + (x.tabBlurs || 0), 0);
  const totalFocusLostMs = samples.reduce((s, x) => s + (x.focusLostMs || 0), 0);
  const blurMoves = midgame.filter((m) => m.tabBlurs > 0).length;
  const blurRatio = midgame.length ? blurMoves / midgame.length : 0;

  if (blurMoves >= 5 && blurRatio >= 0.35) {
    score += 38;
    flags.push(
      `Repeated window/tab switching before moves (${blurMoves}/${midgame.length} moves, ${Math.round(totalFocusLostMs / 1000)}s unfocused)`
    );
  } else if (blurMoves >= 3 && blurRatio >= 0.18) {
    score += 18;
    flags.push(`Frequent tab focus loss during play (${totalTabBlurs} blurs)`);
  }

  // 4. Accuracy vs Rating Band Anomaly (when Stockfish review accuracy is provided)
  if (typeof options?.accuracy === "number") {
    const elo = options.playerRating ?? 1500;
    const expectedCeiling = elo < 1200 ? 84 : elo < 1600 ? 90 : elo < 2000 ? 94 : 97;
    if (options.accuracy >= expectedCeiling + 5 && samples.length >= 16) {
      score += 34;
      flags.push(
        `Extreme engine accuracy (${options.accuracy.toFixed(1)}%) for ${Math.round(elo)} rating band`
      );
    } else if (options.accuracy >= expectedCeiling + 2 && samples.length >= 16) {
      score += 15;
      flags.push(`Above-band accuracy (${options.accuracy.toFixed(1)}%)`);
    }
  }

  const finalScore = Math.min(100, Math.round(score));
  const status: FairPlaySideReport["status"] =
    finalScore >= 65 ? "flagged" : finalScore >= 32 ? "watch" : "clean";

  if (flags.length === 0) {
    flags.push("Natural move timing and focus profile");
  }

  return {
    score: finalScore,
    status,
    timingCv,
    avgThinkMs: Math.round(avgThinkMs),
    totalTabBlurs,
    totalFocusLostMs: Math.round(totalFocusLostMs),
    flags,
  };
}
