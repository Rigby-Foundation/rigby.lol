"use client";

import * as React from "react";
import Link from "next/link";
import { Chess, type Square } from "chess.js";
import {
  Fingerprint,
  Palette,
  Play,
  RotateCcw,
  Sliders,
  Volume2,
} from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Label } from "@rigby/ui/components/label";
import {
  ACCENT_PRESETS,
  type AccentId,
  type AnimSpeedId,
  BOARD_THEMES,
  type BoardThemeId,
  PIECE_STYLES,
  type PieceStyleId,
} from "@/lib/settings";
import { playChessSound } from "@/lib/sounds";
import { ChessBoard } from "./chess-board";
import { useChessPlatform } from "./platform-shell";

const DEMO_SEQUENCE: [Square, Square][] = [
  ["e2", "e4"],
  ["e7", "e5"],
  ["g1", "f3"],
  ["b8", "c6"],
  ["f1", "c4"],
  ["f8", "c5"],
  ["e1", "g1"],
];

function SettingToggle({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 border-b border-white/[0.06] last:border-0">
      <div>
        <div className="text-sm font-medium text-white">{label}</div>
        <div className="text-xs text-zinc-500">{desc}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
          checked
            ? "border-transparent bg-white"
            : "border-white/15 bg-[#09090b]"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full transition-transform ${
            checked
              ? "translate-x-5.5 bg-[#09090b]"
              : "translate-x-1 bg-zinc-500"
          }`}
        />
      </button>
    </div>
  );
}

export function SettingsClient() {
  const { user, lang, muted, toggleMuted, settings, updateSettings, resetSettings } =
    useChessPlatform();

  const demoChessRef = React.useRef<Chess>(new Chess());
  const [demoFen, setDemoFen] = React.useState(demoChessRef.current.fen());
  const [demoLast, setDemoLast] = React.useState<{ from: Square; to: Square } | null>(null);
  const [demoStep, setDemoStep] = React.useState(0);

  const playDemoMove = () => {
    let step = demoStep;
    if (step >= DEMO_SEQUENCE.length) {
      demoChessRef.current = new Chess();
      step = 0;
    }
    const [from, to] = DEMO_SEQUENCE[step];
    const m = demoChessRef.current.move({ from, to });
    if (m) {
      setDemoFen(demoChessRef.current.fen());
      setDemoLast({ from: m.from, to: m.to });
      setDemoStep(step + 1);
      playChessSound(m.san.startsWith("O-O") ? "castle" : "move", muted, settings.soundVolume);
    }
  };

  const resetDemo = () => {
    demoChessRef.current = new Chess();
    setDemoFen(demoChessRef.current.fen());
    setDemoLast(null);
    setDemoStep(0);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            {lang === "ru" ? "Настройки и кастомизация" : "Settings & Customization"}
          </h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            {lang === "ru"
              ? "Настройте доску, стиль фигур, плавность анимации и поведение игры."
              : "Personalize board themes, piece styles, piece slide speed, sound, and gameplay behavior."}
          </p>
        </div>

        <Button type="button" variant="outline" size="sm" onClick={resetSettings}>
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{lang === "ru" ? "Сбросить" : "Reset defaults"}</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
        {/* Left: Controls */}
        <div className="space-y-5">
          {/* Appearance */}
          <Card>
            <CardContent className="space-y-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Palette className="h-4 w-4 text-zinc-400" />
                <span>{lang === "ru" ? "Внешний вид" : "Board & Interface"}</span>
              </div>

              {/* Board Theme Swatches */}
              <div className="space-y-2">
                <Label>{lang === "ru" ? "Тема доски" : "Board theme"}</Label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {(Object.keys(BOARD_THEMES) as BoardThemeId[]).map((id) => {
                    const th = BOARD_THEMES[id];
                    const active = settings.boardTheme === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => updateSettings({ boardTheme: id })}
                        className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                          active
                            ? "border-white bg-white/[0.08]"
                            : "border-white/[0.08] bg-[#09090b] hover:border-white/25"
                        }`}
                      >
                        <div className="grid grid-cols-2 h-8 w-full rounded overflow-hidden border border-black/30">
                          <div style={{ backgroundColor: th.light }} />
                          <div style={{ backgroundColor: th.dark }} />
                          <div style={{ backgroundColor: th.dark }} />
                          <div style={{ backgroundColor: th.light }} />
                        </div>
                        <div className="mt-2 text-[11px] font-medium text-white truncate">
                          {lang === "ru" ? th.nameRu : th.nameEn}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Piece Style */}
              <div className="space-y-2">
                <Label>{lang === "ru" ? "Стиль фигур" : "Piece style"}</Label>
                <div className="grid grid-cols-3 gap-2">
                  {(Object.keys(PIECE_STYLES) as PieceStyleId[]).map((id) => {
                    const st = PIECE_STYLES[id];
                    const active = settings.pieceStyle === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => updateSettings({ pieceStyle: id })}
                        className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? "border-white bg-white text-[#09090b]"
                            : "border-white/[0.08] bg-[#09090b] text-zinc-300 hover:border-white/25"
                        }`}
                      >
                        {lang === "ru" ? st.nameRu : st.nameEn}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Animation Speed */}
              <div className="space-y-2">
                <Label>{lang === "ru" ? "Скорость анимации фигур" : "Piece move animation"}</Label>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      { id: "off", label: "Off" },
                      { id: "fast", label: "Fast (120ms)" },
                      { id: "normal", label: "Normal (200ms)" },
                      { id: "smooth", label: "Smooth (300ms)" },
                    ] as { id: AnimSpeedId; label: string }[]
                  ).map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => {
                        updateSettings({ animSpeed: sp.id });
                        window.setTimeout(playDemoMove, 40);
                      }}
                      className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        settings.animSpeed === sp.id
                          ? "border-white bg-white text-[#09090b]"
                          : "border-white/[0.08] bg-[#09090b] text-zinc-300 hover:border-white/25"
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Accent Color */}
              <div className="space-y-2">
                <Label>{lang === "ru" ? "Акцент интерфейса" : "Interface accent"}</Label>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(ACCENT_PRESETS) as AccentId[]).map((id) => {
                    const a = ACCENT_PRESETS[id];
                    const active = settings.accent === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => updateSettings({ accent: id })}
                        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? "border-white bg-white/[0.08] text-white"
                            : "border-white/[0.08] bg-[#09090b] text-zinc-400 hover:text-white"
                        }`}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-full"
                          style={{ backgroundColor: a.hex }}
                        />
                        <span>{a.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Gameplay & Board Toggles */}
          <Card>
            <CardContent className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-white mb-2">
                <Sliders className="h-4 w-4 text-zinc-400" />
                <span>{lang === "ru" ? "Геймплей и доска" : "Gameplay & Board"}</span>
              </div>

              <SettingToggle
                label={lang === "ru" ? "Премувы (Premoves)" : "Enable premoves"}
                desc={
                  lang === "ru"
                    ? "Позволяет запланировать ход во время хода соперника или бота."
                    : "Queue your next move during opponent's turn for 0ms execution."
                }
                checked={settings.enablePremoves}
                onChange={(v) => updateSettings({ enablePremoves: v })}
              />
              <SettingToggle
                label={lang === "ru" ? "Авто-ферзь при превращении" : "Auto-promote to Queen"}
                desc={
                  lang === "ru"
                    ? "Мгновенно превращает пешку в ферзя без всплывающего окна (удобно в пуле)."
                    : "Instantly promote pawns to a Queen without a picker (great for Bullet)."
                }
                checked={settings.autoQueen}
                onChange={(v) => updateSettings({ autoQueen: v })}
              />
              <SettingToggle
                label={lang === "ru" ? "Подтверждать сдачу" : "Confirm resignation"}
                desc={
                  lang === "ru"
                    ? "Запрашивает повторный клик перед сдачей партии."
                    : "Require a second click before resigning a live match."
                }
                checked={settings.confirmResign}
                onChange={(v) => updateSettings({ confirmResign: v })}
              />
              <SettingToggle
                label={lang === "ru" ? "Показывать координаты" : "Show board coordinates"}
                desc={
                  lang === "ru"
                    ? "Отображает буквы a-h и цифры 1-8 на краю доски."
                    : "Display file (a-h) and rank (1-8) labels on board edges."
                }
                checked={settings.showCoordinates}
                onChange={(v) => updateSettings({ showCoordinates: v })}
              />
              <SettingToggle
                label={lang === "ru" ? "Подсказки возможных ходов" : "Show legal move dots"}
                desc={
                  lang === "ru"
                    ? "Подсвечивает клетки, куда может пойти выбранная фигура."
                    : "Show target dots on legal destination squares when selecting a piece."
                }
                checked={settings.showLegalMoves}
                onChange={(v) => updateSettings({ showLegalMoves: v })}
              />
              <SettingToggle
                label={lang === "ru" ? "Подсветка последнего хода" : "Highlight last move"}
                desc={
                  lang === "ru"
                    ? "Выделяет исходную и конечную клетку последнего хода."
                    : "Highlight origin and destination squares of the previous move."
                }
                checked={settings.highlightLastMove}
                onChange={(v) => updateSettings({ highlightLastMove: v })}
              />
            </CardContent>
          </Card>

          {/* Audio & Security */}
          <Card>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Volume2 className="h-4 w-4 text-zinc-400" />
                <span>{lang === "ru" ? "Звук и безопасность" : "Sound & Security"}</span>
              </div>

              <SettingToggle
                label={lang === "ru" ? "Звуки ходов" : "Board sounds"}
                desc={
                  lang === "ru"
                    ? "Звуки ходов, взятий, шаха, рокировки и цейтнота."
                    : "Synthesized move, capture, check, castle, and low-time sounds."
                }
                checked={!muted}
                onChange={() => toggleMuted()}
              />

              <div className="flex items-center justify-between gap-4 pt-1">
                <Label htmlFor="sound-vol">{lang === "ru" ? "Громкость" : "Volume"}</Label>
                <div className="flex items-center gap-3 w-52">
                  <input
                    id="sound-vol"
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(settings.soundVolume * 100)}
                    onChange={(e) => {
                      const vol = Number(e.target.value) / 100;
                      updateSettings({ soundVolume: vol });
                    }}
                    onMouseUp={() => playChessSound("move", muted, settings.soundVolume)}
                    className="w-full accent-white cursor-pointer"
                  />
                  <span className="font-mono text-xs text-zinc-400 w-9 text-right">
                    {Math.round(settings.soundVolume * 100)}%
                  </span>
                </div>
              </div>

              {user && (
                <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-zinc-400">
                    <Fingerprint className="h-4 w-4 text-zinc-300" />
                    <span>Manage Passkeys (Touch ID / Face ID / Security Keys)</span>
                  </div>
                  <Button asChild variant="outline" size="sm" className="h-8 text-xs">
                    <Link href={`/profile/${encodeURIComponent(user.username)}`}>
                      Open Profile
                    </Link>
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right: Live Interactive Preview Board */}
        <div className="lg:sticky lg:top-24 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              {lang === "ru" ? "Предпросмотр в реальном времени" : "Live Board Preview"}
            </span>
            <div className="flex items-center gap-1.5">
              <Button type="button" variant="brand" size="sm" onClick={playDemoMove} className="h-7 text-xs">
                <Play className="h-3 w-3" />
                <span>{lang === "ru" ? "Тест хода" : "Animate Move"}</span>
              </Button>
              <Button type="button" variant="ghost" size="icon" onClick={resetDemo} className="h-7 w-7" title="Reset preview">
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <ChessBoard
            fen={demoFen}
            lastMove={demoLast}
            interactive={true}
            onMoveAttempt={(from, to, promo) => {
              const m = demoChessRef.current.move({ from, to, promotion: promo });
              if (m) {
                setDemoFen(demoChessRef.current.fen());
                setDemoLast({ from: m.from, to: m.to });
                playChessSound(m.captured ? "capture" : "move", muted, settings.soundVolume);
              }
            }}
          />

          <p className="text-xs text-zinc-500 leading-relaxed">
            {lang === "ru"
              ? "Нажмите «Тест хода» или подвигайте фигуры мышью, чтобы проверить плавность анимации и тему."
              : "Click Animate Move or drag pieces directly to preview your animation speed, board theme, and piece style."}
          </p>
        </div>
      </div>
    </div>
  );
}
