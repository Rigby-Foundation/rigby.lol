export type BoardThemeId = "slate" | "tournament" | "midnight" | "walnut" | "charcoal";
export type PieceStyleId = "classic" | "neo" | "contrast";
export type AnimSpeedId = "off" | "fast" | "normal" | "smooth";
export type AccentId = "orange" | "emerald" | "blue" | "violet" | "mono";

export interface ChessSettings {
  boardTheme: BoardThemeId;
  pieceStyle: PieceStyleId;
  animSpeed: AnimSpeedId;
  accent: AccentId;
  showCoordinates: boolean;
  showLegalMoves: boolean;
  highlightLastMove: boolean;
  enablePremoves: boolean;
  autoQueen: boolean;
  confirmResign: boolean;
  soundVolume: number; // 0..1
}

export const DEFAULT_SETTINGS: ChessSettings = {
  boardTheme: "slate",
  pieceStyle: "classic",
  animSpeed: "normal",
  accent: "orange",
  showCoordinates: true,
  showLegalMoves: true,
  highlightLastMove: true,
  enablePremoves: true,
  autoQueen: false,
  confirmResign: true,
  soundVolume: 0.85,
};

export const BOARD_THEMES: Record<
  BoardThemeId,
  {
    nameEn: string;
    nameRu: string;
    light: string;
    dark: string;
    coordLight: string;
    coordDark: string;
    lastMove: string;
  }
> = {
  slate: {
    nameEn: "Obsidian Slate",
    nameRu: "Сланцевая",
    light: "#52525b",
    dark: "#27272a",
    coordLight: "#d4d4d8",
    coordDark: "#a1a1aa",
    lastMove: "rgba(255, 90, 31, 0.28)",
  },
  tournament: {
    nameEn: "Tournament Green",
    nameRu: "Турнирная зелёная",
    light: "#ebecd0",
    dark: "#739552",
    coordLight: "#56703c",
    coordDark: "#ebecd0",
    lastMove: "rgba(246, 246, 105, 0.5)",
  },
  midnight: {
    nameEn: "Midnight Blue",
    nameRu: "Полночно-синяя",
    light: "#8ca2ad",
    dark: "#4b7399",
    coordLight: "#2c465e",
    coordDark: "#dbe7ee",
    lastMove: "rgba(250, 204, 21, 0.36)",
  },
  walnut: {
    nameEn: "Walnut Wood",
    nameRu: "Ореховое дерево",
    light: "#f0d9b5",
    dark: "#b58863",
    coordLight: "#7c573a",
    coordDark: "#f0d9b5",
    lastMove: "rgba(246, 246, 105, 0.48)",
  },
  charcoal: {
    nameEn: "Mono Charcoal",
    nameRu: "Монохром",
    light: "#3f3f46",
    dark: "#18181b",
    coordLight: "#a1a1aa",
    coordDark: "#71717a",
    lastMove: "rgba(255, 255, 255, 0.16)",
  },
};

export const PIECE_STYLES: Record<
  PieceStyleId,
  {
    nameEn: string;
    nameRu: string;
    whiteFill: string;
    whiteStroke: string;
    whiteDetail: string;
    blackFill: string;
    blackStroke: string;
    blackDetail: string;
  }
> = {
  classic: {
    nameEn: "Classic",
    nameRu: "Классика",
    whiteFill: "#f8fafc",
    whiteStroke: "#18181b",
    whiteDetail: "#18181b",
    blackFill: "#18181b",
    blackStroke: "#f4f4f5",
    blackDetail: "#d4d4d8",
  },
  neo: {
    nameEn: "Warm Ivory",
    nameRu: "Слоновая кость",
    whiteFill: "#f5efe2",
    whiteStroke: "#292524",
    whiteDetail: "#44403c",
    blackFill: "#1f2430",
    blackStroke: "#e2e8f0",
    blackDetail: "#94a3b8",
  },
  contrast: {
    nameEn: "High Contrast",
    nameRu: "Контрастные",
    whiteFill: "#ffffff",
    whiteStroke: "#09090b",
    whiteDetail: "#09090b",
    blackFill: "#09090b",
    blackStroke: "#ffffff",
    blackDetail: "#ffffff",
  },
};

export const ANIM_SPEED_MS: Record<AnimSpeedId, number> = {
  off: 0,
  fast: 120,
  normal: 200,
  smooth: 300,
};

export const ACCENT_PRESETS: Record<
  AccentId,
  { name: string; hex: string; fg: string }
> = {
  orange: { name: "Rigby Orange", hex: "#FF5A1F", fg: "#ffffff" },
  emerald: { name: "Emerald", hex: "#10b981", fg: "#ffffff" },
  blue: { name: "Sky Blue", hex: "#3b82f6", fg: "#ffffff" },
  violet: { name: "Violet", hex: "#a855f7", fg: "#ffffff" },
  mono: { name: "Silver Mono", hex: "#d4d4d8", fg: "#09090b" },
};

export const BOARD_THEME_ORDER: BoardThemeId[] = [
  "slate",
  "tournament",
  "midnight",
  "walnut",
  "charcoal",
];

export function nextBoardTheme(current: BoardThemeId): BoardThemeId {
  const idx = BOARD_THEME_ORDER.indexOf(current);
  return BOARD_THEME_ORDER[(idx + 1) % BOARD_THEME_ORDER.length];
}

const SETTINGS_STORAGE_KEY = "rigby_chess_settings_v1";

export function loadSettings(): ChessSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      boardTheme: BOARD_THEMES[parsed.boardTheme as BoardThemeId]
        ? parsed.boardTheme
        : DEFAULT_SETTINGS.boardTheme,
      pieceStyle: PIECE_STYLES[parsed.pieceStyle as PieceStyleId]
        ? parsed.pieceStyle
        : DEFAULT_SETTINGS.pieceStyle,
      animSpeed:
        typeof ANIM_SPEED_MS[parsed.animSpeed as AnimSpeedId] === "number"
          ? parsed.animSpeed
          : DEFAULT_SETTINGS.animSpeed,
      accent: ACCENT_PRESETS[parsed.accent as AccentId]
        ? parsed.accent
        : DEFAULT_SETTINGS.accent,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: ChessSettings) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}
