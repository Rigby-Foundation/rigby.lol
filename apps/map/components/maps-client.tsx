"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import {
  Check,
  CircleDot,
  Copy,
  Download,
  Eye,
  EyeOff,
  Hexagon,
  Layers,
  LogOut,
  MapPin,
  MousePointer2,
  MoveUpRight,
  Navigation,
  Pencil,
  Pentagon,
  Ruler,
  Search,
  Share2,
  ShieldCheck,
  Spline,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rigby/ui/components/select";
import {
  circleAreaSqMeters,
  formatArea,
  formatCoordinates,
  formatDistance,
  parseDirectLatLng,
  polygonAreaSqMeters,
  polygonCentroid,
  totalDistanceMeters,
} from "@/lib/geo";
import {
  decodeStateFromHash,
  encodeStateToHash,
  exportFeaturesToGeoJson,
  importFeaturesFromGeoJson,
} from "@/lib/share";
import {
  BASEMAPS,
  type BasemapId,
  type CoordFormat,
  type DistanceUnit,
  type LatLngTuple,
  type LineStyle,
  type MapFeature,
  TACTICAL_COLORS,
  TACTICAL_ICONS,
  type TacticalIconId,
  type ToolMode,
} from "@/lib/types";
import type { FlyTarget } from "./leaflet-canvas";

const LeafletCanvas = dynamic(() => import("./leaflet-canvas"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center bg-[#09090b] font-mono text-xs text-zinc-500">
      Loading map tiles...
    </div>
  ),
});

type Lang = "en" | "ru";
const STORAGE_KEY = "rigby_maps_state_v1";

const RING_PRESETS: { id: string; label: string; radii: number[] }[] = [
  { id: "drag", label: "Click & measure radius", radii: [] },
  { id: "5-15-30", label: "5 / 15 / 30 km", radii: [5, 15, 30] },
  { id: "10-25-50", label: "10 / 25 / 50 km", radii: [10, 25, 50] },
  { id: "25-50-100", label: "25 / 50 / 100 km", radii: [25, 50, 100] },
  { id: "1-3-5", label: "1 / 3 / 5 km", radii: [1, 3, 5] },
];

const TOOL_DEFS: {
  id: ToolMode;
  key: string;
  labelEn: string;
  labelRu: string;
  hintEn: string;
  hintRu: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: "select",
    key: "1",
    labelEn: "Select / Pan",
    labelRu: "Выбор / Обзор",
    hintEn: "Click any object to inspect or edit · Right-click anywhere to copy coordinates",
    hintRu: "Клик по объекту для редактирования · ПКМ по карте чтобы скопировать координаты",
    icon: MousePointer2,
  },
  {
    id: "ruler",
    key: "2",
    labelEn: "Ruler",
    labelRu: "Линейка",
    hintEn: "Click waypoints to measure multi-point distance & bearing · Double-click or Enter to finish",
    hintRu: "Кликайте точки для замера расстояния и азимута · Двойной клик или Enter для завершения",
    icon: Ruler,
  },
  {
    id: "area",
    key: "3",
    labelEn: "Area (km²)",
    labelRu: "Площадь (км²)",
    hintEn: "Click 3+ vertices to count square km & perimeter · Double-click or Enter to finish",
    hintRu: "Кликните 3+ точки для подсчёта км² и периметра · Двойной клик или Enter",
    icon: Pentagon,
  },
  {
    id: "rings",
    key: "4",
    labelEn: "Range Rings",
    labelRu: "Радиус / Кольца",
    hintEn: "Click center then click edge for custom radius, or pick a multi-ring preset",
    hintRu: "Кликните центр и край для радиуса или выберите пресет концентрических колец",
    icon: CircleDot,
  },
  {
    id: "arrow",
    key: "5",
    labelEn: "Tactical Arrow",
    labelRu: "Стрелка",
    hintEn: "Click 2+ points to draw a tactical advance/movement arrow · Double-click or Enter to finish",
    hintRu: "Кликните 2+ точки для тактической стрелки · Двойной клик или Enter",
    icon: MoveUpRight,
  },
  {
    id: "line",
    key: "6",
    labelEn: "Line / Frontline",
    labelRu: "Линия / Фронт",
    hintEn: "Click points to draw a solid, dashed, or toothed frontline · Double-click or Enter to finish",
    hintRu: "Кликайте точки для линии или линии фронта · Двойной клик или Enter",
    icon: Spline,
  },
  {
    id: "polygon",
    key: "7",
    labelEn: "Zone / Sector",
    labelRu: "Зона / Сектор",
    hintEn: "Click 3+ vertices to draw a filled control zone · Double-click or Enter to finish",
    hintRu: "Кликните 3+ точки для зоны контроля · Двойной клик или Enter",
    icon: Hexagon,
  },
  {
    id: "freehand",
    key: "8",
    labelEn: "Freehand",
    labelRu: "Кисть",
    hintEn: "Hold left click and drag on the map to sketch freely",
    hintRu: "Удерживайте ЛКМ и ведите по карте для свободного рисования",
    icon: Pencil,
  },
  {
    id: "marker",
    key: "9",
    labelEn: "Marker",
    labelRu: "Маркер",
    hintEn: "Pick a tactical icon and click anywhere on the map to place it",
    hintRu: "Выберите тактическую иконку и кликните на карту",
    icon: MapPin,
  },
];

export function MapsClient() {
  const [lang, setLang] = React.useState<Lang>("en");
  const [basemap, setBasemap] = React.useState<BasemapId>("dark");
  const [tool, setTool] = React.useState<ToolMode>("ruler");
  const [unit, setUnit] = React.useState<DistanceUnit>("km");
  const [coordFmt, setCoordFmt] = React.useState<CoordFormat>("dd");

  // Drawing style controls
  const [activeColor, setActiveColor] = React.useState("#FF5A1F");
  const [activeLineStyle, setActiveLineStyle] = React.useState<LineStyle>("solid");
  const [activeIcon, setActiveIcon] = React.useState<TacticalIconId>("target");
  const [activeCurvedArrow, setActiveCurvedArrow] = React.useState(true);
  const [ringPresetId, setRingPresetId] = React.useState("drag");

  // Map data & view
  const [initialCenter, setInitialCenter] = React.useState<LatLngTuple>([49.0, 31.4]);
  const [initialZoom, setInitialZoom] = React.useState(6);
  const viewportRef = React.useRef<{ center: LatLngTuple; zoom: number }>({
    center: [49.0, 31.4],
    zoom: 6,
  });
  const [flyTarget, setFlyTarget] = React.useState<FlyTarget | null>(null);

  const [features, setFeatures] = React.useState<MapFeature[]>([]);
  const [history, setHistory] = React.useState<MapFeature[][]>([]);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [draftPoints, setDraftPoints] = React.useState<LatLngTuple[]>([]);
  const [cursor, setCursor] = React.useState<LatLngTuple | null>(null);

  // Panels & search & toast
  const [sidebarOpen, setSidebarOpen] = React.useState(true);
  const [rigbyUser, setRigbyUser] = React.useState<{ username: string } | null>(null);

  React.useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.authenticated && d.user) setRigbyUser(d.user);
      })
      .catch(() => {});
  }, []);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [searching, setSearching] = React.useState(false);
  const [toast, setToast] = React.useState<string | null>(null);
  const [hydrated, setHydrated] = React.useState(false);
  const importInputRef = React.useRef<HTMLInputElement>(null);

  const showToast = React.useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2400);
  }, []);

  // Load saved state or shared URL hash on mount
  React.useEffect(() => {
    const savedLang = window.localStorage.getItem("rigby_lang");
    if (savedLang === "ru" || savedLang === "en") {
      setLang(savedLang);
      document.documentElement.lang = savedLang;
    }

    (async () => {
      if (window.location.hash && window.location.hash.length > 4) {
        const decoded = await decodeStateFromHash(window.location.hash);
        if (decoded && Array.isArray(decoded.features)) {
          setFeatures(decoded.features);
          setBasemap(decoded.basemap || "dark");
          setInitialCenter(decoded.center);
          setInitialZoom(decoded.zoom);
          viewportRef.current = { center: decoded.center, zoom: decoded.zoom };
          setFlyTarget({ center: decoded.center, zoom: decoded.zoom, nonce: Date.now() });
          setHydrated(true);
          return;
        }
      }
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed.features)) setFeatures(parsed.features);
          if (parsed.basemap && BASEMAPS[parsed.basemap as BasemapId]) setBasemap(parsed.basemap);
        }
      } catch {
        // ignore
      }
      setHydrated(true);
    })();
  }, []);

  // Auto-save locally
  React.useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ basemap, features }));
    } catch {
      // ignore quota errors
    }
  }, [basemap, features, hydrated]);

  const pushFeatures = React.useCallback((updater: (prev: MapFeature[]) => MapFeature[]) => {
    setFeatures((prev) => {
      setHistory((h) => [...h.slice(-24), prev]);
      return updater(prev);
    });
  }, []);

  const handleUndo = React.useCallback(() => {
    if (draftPoints.length > 0) {
      setDraftPoints((pts) => pts.slice(0, -1));
      return;
    }
    setHistory((h) => {
      if (h.length === 0) return h;
      const last = h[h.length - 1];
      setFeatures(last);
      return h.slice(0, -1);
    });
  }, [draftPoints.length]);

  const handleFinishDraft = React.useCallback(
    (overridePoints?: LatLngTuple[]) => {
      const pts = overridePoints ?? draftPoints;
      setDraftPoints([]);

      if (tool === "rings") return; // handled in instant commit
      const minPts = tool === "area" || tool === "polygon" ? 3 : 2;
      if (pts.length < minPts) return;

      const kind =
        tool === "ruler" ||
        tool === "area" ||
        tool === "arrow" ||
        tool === "line" ||
        tool === "polygon" ||
        tool === "freehand"
          ? tool
          : "line";

      const id = `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newFeature: MapFeature = {
        id,
        kind,
        label: "",
        color: activeColor,
        points: pts,
        visible: true,
        lineStyle: kind === "line" || kind === "arrow" ? activeLineStyle : "solid",
        weight: kind === "arrow" ? 5 : 3,
        fillOpacity: 0.22,
        curved: kind === "arrow" ? activeCurvedArrow : false,
      };
      pushFeatures((prev) => [newFeature, ...prev]);
      setSelectedId(id);
    },
    [draftPoints, tool, activeColor, activeLineStyle, activeCurvedArrow, pushFeatures]
  );

  const handleCommitInstantFeature = React.useCallback(
    (partial: Omit<MapFeature, "id">) => {
      const id = `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const created: MapFeature = { id, ...partial };
      pushFeatures((prev) => [created, ...prev]);
      setSelectedId(id);
    },
    [pushFeatures]
  );

  // Keyboard shortcuts (1-9 tools, Enter finish, Esc cancel, Cmd/Ctrl+Z undo)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (e.key === "Escape") {
        if (draftPoints.length > 0) {
          setDraftPoints([]);
        } else {
          setTool("select");
        }
        return;
      }
      if (e.key === "Enter" && draftPoints.length > 0) {
        e.preventDefault();
        handleFinishDraft();
        return;
      }
      if (e.key === "Backspace" && draftPoints.length > 0) {
        e.preventDefault();
        setDraftPoints((pts) => pts.slice(0, -1));
        return;
      }

      const found = TOOL_DEFS.find((d) => d.key === e.key);
      if (found && !e.metaKey && !e.ctrlKey && !e.altKey) {
        setDraftPoints([]);
        setTool(found.id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [draftPoints.length, handleFinishDraft, handleUndo]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;

    const direct = parseDirectLatLng(q);
    if (direct) {
      setFlyTarget({ center: direct, zoom: 13, nonce: Date.now() });
      showToast(`Jumped to ${direct[0].toFixed(4)}, ${direct[1].toFixed(4)}`);
      return;
    }

    setSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`
      );
      const data = await res.json();
      if (Array.isArray(data) && data[0]) {
        const lat = Number(data[0].lat);
        const lon = Number(data[0].lon);
        setFlyTarget({ center: [lat, lon], zoom: 11, nonce: Date.now() });
      } else {
        showToast(lang === "ru" ? "Место не найдено" : "Location not found");
      }
    } catch {
      showToast("Search unavailable");
    } finally {
      setSearching(false);
    }
  };

  const handleShare = async () => {
    const encoded = await encodeStateToHash({
      v: 1,
      center: viewportRef.current.center,
      zoom: viewportRef.current.zoom,
      basemap,
      features,
    });
    const url = `${window.location.origin}${window.location.pathname}#s=${encoded}`;
    window.history.replaceState(null, "", `#s=${encoded}`);
    try {
      await navigator.clipboard.writeText(url);
      showToast(
        lang === "ru"
          ? "Ссылка на карту скопирована (всё в #фрагменте)"
          : "Share link copied (state stored in URL #fragment)"
      );
    } catch {
      showToast("URL updated with shareable map state");
    }
  };

  const handleExportGeoJson = () => {
    const json = exportFeaturesToGeoJson(features);
    const blob = new Blob([json], { type: "application/geo+json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rigby-map-${new Date().toISOString().slice(0, 10)}.geojson`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportGeoJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const imported = importFeaturesFromGeoJson(text);
      if (imported.length === 0) {
        showToast("No valid features found in GeoJSON");
        return;
      }
      pushFeatures((prev) => [...imported, ...prev]);
      if (imported[0]?.points[0]) {
        setFlyTarget({ center: imported[0].points[0], zoom: 9, nonce: Date.now() });
      }
      showToast(`Imported ${imported.length} features`);
    } catch {
      showToast("Invalid GeoJSON file");
    }
  };

  const handleCopyCoords = async (pt: LatLngTuple) => {
    const txt = formatCoordinates(pt[0], pt[1], coordFmt);
    try {
      await navigator.clipboard.writeText(txt);
      showToast(`Copied: ${txt}`);
    } catch {
      // ignore
    }
  };

  const toggleLang = () => {
    const next: Lang = lang === "en" ? "ru" : "en";
    setLang(next);
    document.documentElement.lang = next;
    window.localStorage.setItem("rigby_lang", next);
  };

  const updateSelected = (patch: Partial<MapFeature>) => {
    if (!selectedId) return;
    setFeatures((prev) => prev.map((f) => (f.id === selectedId ? { ...f, ...patch } : f)));
  };

  const deleteFeature = (id: string) => {
    pushFeatures((prev) => prev.filter((f) => f.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const flyToFeature = (f: MapFeature) => {
    if (f.points.length === 0) return;
    const target = f.points.length >= 3 ? polygonCentroid(f.points) : f.points[0];
    setFlyTarget({ center: target, zoom: 10, nonce: Date.now() });
    setSelectedId(f.id);
  };

  const featureMetric = (f: MapFeature): string => {
    if (f.kind === "ruler" || f.kind === "line" || f.kind === "arrow" || f.kind === "freehand") {
      return formatDistance(totalDistanceMeters(f.points), unit);
    }
    if (f.kind === "area" || f.kind === "polygon") {
      return formatArea(polygonAreaSqMeters(f.points), unit);
    }
    if (f.kind === "rings") {
      const radii = f.radiiKm || [];
      if (radii.length === 1) {
        const rMeters = radii[0] * 1000;
        return `R ${formatDistance(rMeters, unit)} · ${formatArea(circleAreaSqMeters(rMeters), unit)}`;
      }
      const maxR = Math.max(...radii, 0) * 1000;
      return `${radii.map((r) => `${r}km`).join("/")} · ${formatArea(circleAreaSqMeters(maxR), unit)}`;
    }
    if (f.points[0]) {
      return `${f.points[0][0].toFixed(3)}, ${f.points[0][1].toFixed(3)}`;
    }
    return "";
  };

  // Cumulative totals across visible features (km² and km)
  const totals = React.useMemo(() => {
    let areaSqM = 0;
    let distM = 0;
    for (const f of features) {
      if (!f.visible) continue;
      if ((f.kind === "area" || f.kind === "polygon") && f.points.length >= 3) {
        areaSqM += polygonAreaSqMeters(f.points);
      } else if (f.kind === "rings" && f.radiiKm?.length) {
        const maxR = Math.max(...f.radiiKm) * 1000;
        areaSqM += circleAreaSqMeters(maxR);
      } else if (f.kind === "ruler" && f.points.length >= 2) {
        distM += totalDistanceMeters(f.points);
      }
    }
    return { areaSqM, distM };
  }, [features]);

  const activeToolDef = TOOL_DEFS.find((d) => d.id === tool) || TOOL_DEFS[0];
  const selectedFeature = features.find((f) => f.id === selectedId) || null;
  const activeRingPreset = RING_PRESETS.find((r) => r.id === ringPresetId) || RING_PRESETS[0];

  return (
    <div className="h-svh w-screen flex flex-col bg-[#09090b] text-white overflow-hidden">
      {/* Compact Top Bar */}
      <header className="h-14 shrink-0 border-b border-white/[0.08] bg-[#09090b] px-3 sm:px-4 flex items-center justify-between gap-2.5 z-30">
        <div className="flex items-center gap-2.5 shrink-0">
          <a href="https://rigby.lol" className="inline-flex items-center gap-2 hover:opacity-90">
            <RigbyLogo className="h-5 w-auto" />
          </a>
          <span className="text-zinc-600 font-light">/</span>
          <span className="text-sm font-semibold text-white">Maps</span>
        </div>

        {/* Search / Coordinates jump */}
        <form onSubmit={handleSearch} className="hidden md:flex items-center gap-1.5 flex-1 max-w-md">
          <div className="relative flex-1">
            <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                lang === "ru"
                  ? "Город или координаты (50.45, 30.52)..."
                  : "Search place or lat, lng (50.45, 30.52)..."
              }
              className="h-8 pl-8 text-xs bg-[#0c0c0f]"
            />
          </div>
          <Button type="submit" variant="outline" size="sm" disabled={searching} className="h-8 px-2.5 text-xs">
            Go
          </Button>
        </form>

        {/* Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <Button type="button" variant="outline" size="sm" onClick={handleUndo} title="Undo (Ctrl+Z)" className="h-8 px-2.5 text-xs">
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleShare} className="h-8 text-xs">
            <Share2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{lang === "ru" ? "Ссылка" : "Share"}</span>
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleExportGeoJson} title="Export GeoJSON" className="h-8 px-2.5 text-xs">
            <Download className="h-3.5 w-3.5" />
          </Button>
          <input
            ref={importInputRef}
            type="file"
            accept=".geojson,.json"
            className="hidden"
            onChange={(e) => handleImportGeoJson(e.target.files?.[0])}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => importInputRef.current?.click()}
            title="Import GeoJSON"
            className="h-8 px-2.5 text-xs"
          >
            <Upload className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleLang}
            className="font-mono h-8 px-2 text-xs"
          >
            {lang === "en" ? "RU" : "EN"}
          </Button>
          {rigbyUser ? (
            <div className="hidden sm:inline-flex items-center gap-1">
              <Button asChild variant="outline" size="sm" className="h-8 px-2.5 text-xs font-mono">
                <a href="https://id.rigby.lol">@{rigbyUser.username}</a>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-zinc-400 hover:text-white"
                title="Sign out"
                onClick={async () => {
                  await fetch("/api/auth/logout", { method: "POST" });
                  setRigbyUser(null);
                }}
              >
                <LogOut className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : (
            <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex h-8 px-2.5 text-xs">
              <a href="/api/auth/rigby/start">
                <ShieldCheck className="h-3.5 w-3.5 text-[#FF5A1F]" />
                <span>RigbyID</span>
              </a>
            </Button>
          )}
          <Button
            type="button"
            variant={sidebarOpen ? "default" : "outline"}
            size="sm"
            onClick={() => setSidebarOpen((o) => !o)}
            className="h-8 px-2.5 text-xs"
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{features.length}</span>
          </Button>
        </div>
      </header>

      {/* Main Map Area */}
      <div className="relative flex-1 flex min-h-0">
        {/* Map Canvas Wrapper (floating map controls live INSIDE here so they never overlap the right sidebar) */}
        <div className="relative flex-1 min-w-0 h-full">
          {/* Left Floating Tool Dock */}
          <aside
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="absolute top-3 left-3 z-[500] flex flex-col items-start gap-2 pointer-events-none"
          >
            <div className="pointer-events-auto w-fit flex flex-col gap-1 rounded-xl border border-white/[0.1] bg-[#0c0c0f]/95 backdrop-blur-xl p-1.5 shadow-2xl">
            {TOOL_DEFS.map((def) => {
              const Icon = def.icon;
              const active = tool === def.id;
              return (
                <button
                  key={def.id}
                  type="button"
                  title={`${lang === "ru" ? def.labelRu : def.labelEn} (${def.key})`}
                  onClick={() => {
                    setDraftPoints([]);
                    setTool(def.id);
                  }}
                  className={`relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    active
                      ? "bg-[#FF5A1F] text-white"
                      : "text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="absolute bottom-0.5 right-1 font-mono text-[8px] opacity-60">
                    {def.key}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Active Tool Options Popover */}
          {tool !== "select" && (
            <div className="pointer-events-auto w-56 rounded-xl border border-white/[0.1] bg-[#0c0c0f]/95 backdrop-blur-xl p-3 shadow-2xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">
                  {lang === "ru" ? activeToolDef.labelRu : activeToolDef.labelEn}
                </span>
                {draftPoints.length > 0 && (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="brand"
                      size="sm"
                      onClick={() => handleFinishDraft()}
                      className="h-6 px-2 text-[11px]"
                    >
                      <Check className="h-3 w-3" />
                      <span>Done</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setDraftPoints([])}
                      className="h-6 px-1.5 text-[11px]"
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                )}
              </div>

              {/* Color Swatches */}
              <div className="flex flex-wrap gap-1.5">
                {TACTICAL_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    title={c.name}
                    onClick={() => setActiveColor(c.hex)}
                    style={{ backgroundColor: c.hex }}
                    className={`h-5 w-5 rounded-full cursor-pointer transition-transform ${
                      activeColor === c.hex
                        ? "ring-2 ring-white ring-offset-2 ring-offset-[#0c0c0f] scale-110"
                        : "opacity-80 hover:opacity-100"
                    }`}
                  />
                ))}
              </div>

              {/* Tool-specific options */}
              {tool === "rings" && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ring-preset">Ring mode</Label>
                  <Select value={ringPresetId} onValueChange={setRingPresetId}>
                    <SelectTrigger id="ring-preset" className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {RING_PRESETS.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {(tool === "line" || tool === "arrow") && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="line-style">Style</Label>
                  <Select
                    value={activeLineStyle}
                    onValueChange={(v) => setActiveLineStyle(v as LineStyle)}
                  >
                    <SelectTrigger id="line-style" className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="solid">Solid</SelectItem>
                      <SelectItem value="dashed">Dashed</SelectItem>
                      {tool === "line" && (
                        <SelectItem value="frontline">Frontline (ticks)</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                  {tool === "arrow" && (
                    <button
                      type="button"
                      onClick={() => setActiveCurvedArrow((c) => !c)}
                      className="text-left text-xs text-zinc-400 hover:text-white pt-1 cursor-pointer"
                    >
                      {activeCurvedArrow ? "✓ Smooth curved shaft" : "○ Straight segments"}
                    </button>
                  )}
                </div>
              )}

              {tool === "marker" && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="tactical-icon">Tactical symbol</Label>
                  <Select
                    value={activeIcon}
                    onValueChange={(v) => setActiveIcon(v as TacticalIconId)}
                  >
                    <SelectTrigger id="tactical-icon" className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TACTICAL_ICONS.map((ic) => (
                        <SelectItem key={ic.id} value={ic.id}>
                          {lang === "ru" ? ic.labelRu : ic.labelEn}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          )}
        </aside>

        {/* Top-Right Basemap Switcher */}
        <div className="absolute top-3 right-3 z-[500] flex items-center gap-1 rounded-xl border border-white/[0.1] bg-[#0c0c0f]/95 backdrop-blur-xl p-1 shadow-xl">
          {(Object.keys(BASEMAPS) as BasemapId[]).map((bm) => (
            <button
              key={bm}
              type="button"
              onClick={() => setBasemap(bm)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                basemap === bm
                  ? "bg-white text-[#09090b]"
                  : "text-zinc-400 hover:text-white hover:bg-white/[0.05]"
              }`}
            >
              {lang === "ru" ? BASEMAPS[bm].nameRu : BASEMAPS[bm].nameEn}
            </button>
          ))}
        </div>

          {/* Toast Notification */}
          {toast && (
            <div className="absolute top-14 left-1/2 -translate-x-1/2 z-[600] rounded-lg border border-white/15 bg-[#0c0c0f]/95 backdrop-blur-xl px-3.5 py-2 text-xs font-medium text-white shadow-2xl">
              {toast}
            </div>
          )}

          {/* Leaflet Map */}
          <LeafletCanvas
            initialCenter={initialCenter}
            initialZoom={initialZoom}
            basemap={basemap}
            tool={tool}
            unit={unit}
            activeColor={activeColor}
            activeLineStyle={activeLineStyle}
            activeIcon={activeIcon}
            activeCurvedArrow={activeCurvedArrow}
            ringPresetKm={activeRingPreset.radii}
            features={features}
            selectedId={selectedId}
            draftPoints={draftPoints}
            flyTarget={flyTarget}
            onSelectFeature={setSelectedId}
            onAddDraftPoint={(pt) => setDraftPoints((prev) => [...prev, pt])}
            onFinishDraft={handleFinishDraft}
            onCommitInstantFeature={handleCommitInstantFeature}
            onCursorMove={setCursor}
            onViewportChange={(c, z) => {
              viewportRef.current = { center: c, zoom: z };
            }}
            onRightClickCoords={handleCopyCoords}
          />
        </div>

        {/* Right Collapsible Layers & Inspector Sidebar */}
        {sidebarOpen && (
          <aside className="w-72 sm:w-80 shrink-0 border-l border-white/[0.08] bg-[#0c0c0f] flex flex-col z-20">
            <div className="p-3.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                {lang === "ru" ? `Слои (${features.length})` : `Layers (${features.length})`}
              </span>
              {features.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    pushFeatures(() => []);
                    setSelectedId(null);
                  }}
                  className="h-7 px-2 text-xs text-zinc-400 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{lang === "ru" ? "Очистить" : "Clear"}</span>
                </Button>
              )}
            </div>

            {/* Cumulative km² & Distance Totals */}
            {(totals.areaSqM > 0 || totals.distM > 0) && (
              <div className="grid grid-cols-2 gap-px bg-white/[0.08] border-b border-white/[0.08]">
                <div className="bg-[#09090b] px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    {lang === "ru" ? "Общая площадь" : "Total Area"}
                  </div>
                  <div className="font-mono text-xs font-semibold text-white truncate">
                    {totals.areaSqM > 0 ? formatArea(totals.areaSqM, unit) : "0 km²"}
                  </div>
                </div>
                <div className="bg-[#09090b] px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    {lang === "ru" ? "Линейки" : "Ruler Total"}
                  </div>
                  <div className="font-mono text-xs font-semibold text-white truncate">
                    {totals.distM > 0 ? formatDistance(totals.distM, unit) : "0 m"}
                  </div>
                </div>
              </div>
            )}

            {/* Selected Feature Inspector */}
            {selectedFeature && (
              <div className="p-3.5 border-b border-white/[0.08] bg-[#09090b] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase text-zinc-400">
                    {selectedFeature.kind} · {featureMetric(selectedFeature)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="text-zinc-500 hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="feat-label">{lang === "ru" ? "Подпись" : "Label"}</Label>
                  <Input
                    id="feat-label"
                    value={selectedFeature.label}
                    onChange={(e) => updateSelected({ label: e.target.value })}
                    placeholder={lang === "ru" ? "Название объекта..." : "Add label..."}
                    className="h-8 text-xs"
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {TACTICAL_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => updateSelected({ color: c.hex })}
                      style={{ backgroundColor: c.hex }}
                      className={`h-5 w-5 rounded-full cursor-pointer ${
                        selectedFeature.color === c.hex
                          ? "ring-2 ring-white ring-offset-2 ring-offset-[#09090b]"
                          : "opacity-75 hover:opacity-100"
                      }`}
                    />
                  ))}
                </div>

                {(selectedFeature.kind === "line" || selectedFeature.kind === "arrow") && (
                  <div className="flex items-center gap-1.5">
                    {(["solid", "dashed", ...(selectedFeature.kind === "line" ? ["frontline"] : [])] as LineStyle[]).map(
                      (st) => (
                        <Button
                          key={st}
                          type="button"
                          variant={selectedFeature.lineStyle === st ? "default" : "outline"}
                          size="sm"
                          onClick={() => updateSelected({ lineStyle: st })}
                          className="h-7 px-2 text-[11px] capitalize"
                        >
                          {st}
                        </Button>
                      )
                    )}
                  </div>
                )}

                {selectedFeature.kind === "marker" && (
                  <Select
                    value={selectedFeature.icon || "pin"}
                    onValueChange={(v) => updateSelected({ icon: v as TacticalIconId })}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TACTICAL_ICONS.map((ic) => (
                        <SelectItem key={ic.id} value={ic.id}>
                          {lang === "ru" ? ic.labelRu : ic.labelEn}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => deleteFeature(selectedFeature.id)}
                  className="w-full h-7 text-xs"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{lang === "ru" ? "Удалить объект" : "Delete object"}</span>
                </Button>
              </div>
            )}

            {/* Feature List */}
            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
              {features.length === 0 ? (
                <div className="p-6 text-center text-xs text-zinc-500 leading-relaxed">
                  {lang === "ru"
                    ? "Выберите инструмент слева (например, Линейку или Стрелку) и кликайте по карте."
                    : "Pick a tool on the left (Ruler, Range Rings, Tactical Arrow, Zone) and click on the map."}
                </div>
              ) : (
                features.map((f) => {
                  const active = f.id === selectedId;
                  return (
                    <div
                      key={f.id}
                      onClick={() => setSelectedId(f.id)}
                      className={`flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer transition-colors ${
                        active ? "bg-white/[0.08]" : "hover:bg-white/[0.03]"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: f.color }}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">
                            {f.label || `${f.kind.charAt(0).toUpperCase() + f.kind.slice(1)}`}
                          </div>
                          <div className="font-mono text-[11px] text-zinc-500 truncate">
                            {featureMetric(f)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          title="Fly to"
                          onClick={(e) => {
                            e.stopPropagation();
                            flyToFeature(f);
                          }}
                          className="p-1.5 text-zinc-500 hover:text-white cursor-pointer"
                        >
                          <Navigation className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Toggle visibility"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFeatures((prev) =>
                              prev.map((item) =>
                                item.id === f.id ? { ...item, visible: !item.visible } : item
                              )
                            );
                          }}
                          className="p-1.5 text-zinc-500 hover:text-white cursor-pointer"
                        >
                          {f.visible ? (
                            <Eye className="h-3.5 w-3.5" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5 opacity-50" />
                          )}
                        </button>
                        <button
                          type="button"
                          title="Delete"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteFeature(f.id);
                          }}
                          className="p-1.5 text-zinc-500 hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Tactical Status Bar */}
      <footer className="h-9 shrink-0 border-t border-white/[0.08] bg-[#09090b] px-3 sm:px-4 flex items-center justify-between gap-3 text-[11px] text-zinc-400 z-30">
        <div className="truncate hidden sm:block">
          {lang === "ru" ? activeToolDef.hintRu : activeToolDef.hintEn}
        </div>

        <div className="flex items-center gap-3 ml-auto shrink-0">
          {/* Unit Switcher */}
          <div className="flex items-center rounded border border-white/[0.1] overflow-hidden font-mono text-[10px]">
            {(["km", "mi", "nm"] as DistanceUnit[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setUnit(u)}
                className={`px-1.5 py-0.5 uppercase cursor-pointer ${
                  unit === u ? "bg-white text-[#09090b] font-semibold" : "text-zinc-400 hover:text-white"
                }`}
              >
                {u}
              </button>
            ))}
          </div>

          {/* Coord Format + Live Readout */}
          <button
            type="button"
            onClick={() =>
              setCoordFmt((f) => (f === "dd" ? "dms" : f === "dms" ? "mgrs" : "dd"))
            }
            title="Switch coordinate format (DD / DMS / MGRS)"
            className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded border border-white/[0.1] text-zinc-300 hover:text-white cursor-pointer"
          >
            {coordFmt}
          </button>

          <button
            type="button"
            onClick={() => cursor && handleCopyCoords(cursor)}
            className="inline-flex items-center gap-1.5 font-mono text-[11px] text-zinc-200 hover:text-white min-w-[148px] justify-end cursor-pointer"
            title="Click or right-click map to copy coordinates"
          >
            <span>
              {cursor ? formatCoordinates(cursor[0], cursor[1], coordFmt) : "—"}
            </span>
            {cursor && <Copy className="h-3 w-3 text-zinc-500" />}
          </button>
        </div>
      </footer>
    </div>
  );
}
