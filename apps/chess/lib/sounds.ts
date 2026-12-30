"use client";

// Zero-dependency WebAudio synthesized chess sound engine
let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctor) audioCtx = new Ctor();
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export type ChessSoundKind =
  | "move"
  | "capture"
  | "check"
  | "castle"
  | "promote"
  | "premove"
  | "gameStart"
  | "gameEnd"
  | "lowTime"
  | "puzzleOk"
  | "puzzleFail";

function tone(
  ctx: AudioContext,
  freq: number,
  endFreq: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = "triangle",
  delay = 0
) {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.01);
}

export function playChessSound(kind: ChessSoundKind, muted = false, volume = 0.85) {
  if (muted || volume <= 0.01) return;
  const ctx = getCtx();
  if (!ctx) return;
  const v = Math.max(0.05, Math.min(1, volume));

  switch (kind) {
    case "move":
      tone(ctx, 260, 115, 0.065, 0.18 * v, "triangle");
      break;
    case "capture":
      tone(ctx, 340, 90, 0.09, 0.25 * v, "sawtooth");
      tone(ctx, 180, 70, 0.08, 0.2 * v, "triangle", 0.015);
      break;
    case "castle":
      tone(ctx, 250, 120, 0.06, 0.18 * v, "triangle", 0);
      tone(ctx, 290, 130, 0.065, 0.18 * v, "triangle", 0.075);
      break;
    case "check":
      tone(ctx, 640, 420, 0.11, 0.2 * v, "sine");
      tone(ctx, 880, 620, 0.11, 0.14 * v, "triangle", 0.04);
      break;
    case "promote":
      tone(ctx, 440, 660, 0.1, 0.18 * v, "triangle", 0);
      tone(ctx, 660, 880, 0.14, 0.2 * v, "triangle", 0.08);
      break;
    case "premove":
      tone(ctx, 520, 440, 0.045, 0.1 * v, "sine");
      break;
    case "gameStart":
      tone(ctx, 392, 392, 0.09, 0.14 * v, "triangle", 0);
      tone(ctx, 523.25, 523.25, 0.14, 0.16 * v, "triangle", 0.09);
      break;
    case "gameEnd":
      tone(ctx, 523.25, 523.25, 0.12, 0.16 * v, "triangle", 0);
      tone(ctx, 392, 330, 0.22, 0.18 * v, "triangle", 0.11);
      break;
    case "lowTime":
      tone(ctx, 740, 660, 0.07, 0.14 * v, "square");
      break;
    case "puzzleOk":
      tone(ctx, 523.25, 659.25, 0.1, 0.16 * v, "triangle", 0);
      tone(ctx, 659.25, 783.99, 0.14, 0.18 * v, "triangle", 0.09);
      break;
    case "puzzleFail":
      tone(ctx, 220, 150, 0.16, 0.2 * v, "sawtooth");
      break;
  }
}
