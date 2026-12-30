export type LatLngTuple = [number, number]; // [lat, lng]

export type ToolMode =
  | "select"
  | "ruler"
  | "area"
  | "rings"
  | "arrow"
  | "line"
  | "polygon"
  | "freehand"
  | "marker";

export type BasemapId = "dark" | "tactical" | "satellite" | "topo" | "osm";
export type DistanceUnit = "km" | "mi" | "nm";
export type CoordFormat = "dd" | "dms" | "mgrs";
export type LineStyle = "solid" | "dashed" | "frontline";

export type TacticalIconId =
  | "pin"
  | "target"
  | "flag"
  | "shield"
  | "explosion"
  | "radar"
  | "airfield"
  | "fort"
  | "supply"
  | "warning"
  | "infantry"
  | "armor";

export interface MapFeature {
  id: string;
  kind: "ruler" | "area" | "rings" | "arrow" | "line" | "polygon" | "freehand" | "marker";
  label: string;
  color: string;
  points: LatLngTuple[];
  visible: boolean;
  lineStyle?: LineStyle;
  weight?: number;
  fillOpacity?: number;
  radiiKm?: number[]; // for rings (e.g. [5, 15, 30] or single drag radius)
  icon?: TacticalIconId; // for marker
  curved?: boolean; // for arrow
}

export interface ColorSwatch {
  id: string;
  name: string;
  hex: string;
}

export const TACTICAL_COLORS: ColorSwatch[] = [
  { id: "orange", name: "Rigby Orange", hex: "#FF5A1F" },
  { id: "red", name: "Hostile Red", hex: "#ef4444" },
  { id: "blue", name: "Friendly Blue", hex: "#3b82f6" },
  { id: "amber", name: "Amber / Contested", hex: "#f59e0b" },
  { id: "emerald", name: "Emerald / Safe", hex: "#10b981" },
  { id: "violet", name: "Air / Recon", hex: "#a855f7" },
  { id: "white", name: "Neutral White", hex: "#f4f4f5" },
];

export const TACTICAL_ICONS: { id: TacticalIconId; labelEn: string; labelRu: string }[] = [
  { id: "pin", labelEn: "Pin", labelRu: "Метка" },
  { id: "target", labelEn: "Target", labelRu: "Цель" },
  { id: "explosion", labelEn: "Impact / Strike", labelRu: "Удар / Взрыв" },
  { id: "infantry", labelEn: "Infantry (NATO)", labelRu: "Пехота (НАТО)" },
  { id: "armor", labelEn: "Armor (NATO)", labelRu: "Бронетехника" },
  { id: "shield", labelEn: "Defense", labelRu: "Оборона" },
  { id: "radar", labelEn: "Radar / EW", labelRu: "Радар / РЭБ" },
  { id: "airfield", labelEn: "Airfield", labelRu: "Аэродром" },
  { id: "fort", labelEn: "Fortification", labelRu: "Укрепление" },
  { id: "flag", labelEn: "Objective", labelRu: "Флаг / Точка" },
  { id: "supply", labelEn: "Logistics", labelRu: "Логистика" },
  { id: "warning", labelEn: "Hazard", labelRu: "Опасность" },
];

export const BASEMAPS: Record<
  BasemapId,
  {
    nameEn: string;
    nameRu: string;
    url: string;
    attribution: string;
    maxZoom: number;
    maxNativeZoom?: number;
    overlayUrl?: string;
    tileClassName?: string;
  }
> = {
  dark: {
    nameEn: "Dark",
    nameRu: "Тёмная",
    url: "/api/tiles/streets-v2-dark/{z}/{x}/{y}",
    attribution: "&copy; MapTiler &copy; OpenStreetMap",
    maxNativeZoom: 20,
    maxZoom: 20,
  },
  tactical: {
    nameEn: "Tactical",
    nameRu: "Тактика",
    url: "/api/tiles/dataviz-dark/{z}/{x}/{y}",
    attribution: "&copy; MapTiler &copy; OpenStreetMap",
    maxNativeZoom: 20,
    maxZoom: 20,
  },
  satellite: {
    nameEn: "Satellite",
    nameRu: "Спутник",
    url: "/api/tiles/hybrid/{z}/{x}/{y}",
    attribution: "&copy; MapTiler &copy; OpenStreetMap",
    maxNativeZoom: 20,
    maxZoom: 20,
  },
  topo: {
    nameEn: "Terrain",
    nameRu: "Рельеф",
    url: "/api/tiles/topo-v2/{z}/{x}/{y}",
    attribution: "&copy; MapTiler &copy; OpenStreetMap",
    maxNativeZoom: 20,
    maxZoom: 20,
  },
  osm: {
    nameEn: "Streets",
    nameRu: "Улицы",
    url: "/api/tiles/streets-v2/{z}/{x}/{y}",
    attribution: "&copy; MapTiler &copy; OpenStreetMap",
    maxNativeZoom: 20,
    maxZoom: 20,
  },
};
