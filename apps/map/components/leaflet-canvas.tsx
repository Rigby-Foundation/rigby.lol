"use client";

import * as React from "react";
import L from "leaflet";
import {
  bearingDegrees,
  buildArrowHeadPolygon,
  buildFrontlineTicks,
  buildTacticalMarkerHtml,
  circleAreaSqMeters,
  destinationPoint,
  distanceMeters,
  formatArea,
  formatBearing,
  formatDistance,
  midpoint,
  polygonAreaSqMeters,
  polygonCentroid,
  smoothCurve,
  totalDistanceMeters,
} from "@/lib/geo";
import {
  BASEMAPS,
  type BasemapId,
  type DistanceUnit,
  type LatLngTuple,
  type LineStyle,
  type MapFeature,
  type TacticalIconId,
  type ToolMode,
} from "@/lib/types";

export interface FlyTarget {
  center: LatLngTuple;
  zoom?: number;
  nonce: number;
}

export interface LeafletCanvasProps {
  initialCenter: LatLngTuple;
  initialZoom: number;
  basemap: BasemapId;
  tool: ToolMode;
  unit: DistanceUnit;
  activeColor: string;
  activeLineStyle: LineStyle;
  activeIcon: TacticalIconId;
  activeCurvedArrow: boolean;
  ringPresetKm: number[];
  features: MapFeature[];
  selectedId: string | null;
  draftPoints: LatLngTuple[];
  flyTarget: FlyTarget | null;
  onSelectFeature: (id: string | null) => void;
  onAddDraftPoint: (pt: LatLngTuple) => void;
  onFinishDraft: (overridePoints?: LatLngTuple[]) => void;
  onCommitInstantFeature: (feature: Omit<MapFeature, "id">) => void;
  onCursorMove: (pt: LatLngTuple | null) => void;
  onViewportChange: (center: LatLngTuple, zoom: number) => void;
  onRightClickCoords: (pt: LatLngTuple) => void;
}

export default function LeafletCanvas(props: LeafletCanvasProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<L.Map | null>(null);
  const baseTileRef = React.useRef<L.TileLayer | null>(null);
  const overlayTileRef = React.useRef<L.TileLayer | null>(null);
  const featuresGroupRef = React.useRef<L.LayerGroup | null>(null);
  const draftGroupRef = React.useRef<L.LayerGroup | null>(null);

  const cursorRef = React.useRef<LatLngTuple | null>(null);
  const freehandActiveRef = React.useRef(false);
  const freehandPtsRef = React.useRef<LatLngTuple[]>([]);

  // Always-fresh props ref for Leaflet event handlers
  const propsRef = React.useRef(props);
  propsRef.current = props;

  // Render draft preview helper
  const renderDraft = React.useCallback(() => {
    const group = draftGroupRef.current;
    if (!group) return;
    group.clearLayers();

    const p = propsRef.current;
    const pts = freehandActiveRef.current ? freehandPtsRef.current : p.draftPoints;
    const cursor = cursorRef.current;
    if (pts.length === 0) return;

    const previewPts =
      !freehandActiveRef.current &&
      cursor &&
      (p.tool === "ruler" ||
        p.tool === "area" ||
        p.tool === "arrow" ||
        p.tool === "line" ||
        p.tool === "polygon" ||
        p.tool === "rings")
        ? [...pts, cursor]
        : pts;

    // Rings drag preview (1 click = center, moving cursor = live radius!)
    if (p.tool === "rings" && pts.length === 1 && cursor) {
      const center = pts[0];
      const rMeters = distanceMeters(center, cursor);
      L.circle(center, {
        radius: rMeters,
        color: p.activeColor,
        weight: 2,
        dashArray: "6 6",
        fillColor: p.activeColor,
        fillOpacity: 0.1,
        interactive: false,
      }).addTo(group);

      L.polyline([center, cursor], {
        color: p.activeColor,
        weight: 1.5,
        dashArray: "4 4",
        interactive: false,
      }).addTo(group);

      const brng = bearingDegrees(center, cursor);
      const cArea = circleAreaSqMeters(rMeters);
      L.tooltip({ permanent: true, direction: "top", className: "rigby-map-tooltip" })
        .setLatLng(cursor)
        .setContent(
          `R: ${formatDistance(rMeters, p.unit)} · ${formatArea(cArea, p.unit)} · ${formatBearing(brng)}`
        )
        .addTo(group);
      return;
    }

    // Vertices for click tools
    if (!freehandActiveRef.current) {
      for (const pt of pts) {
        L.marker(pt, {
          interactive: false,
          icon: L.divIcon({
            className: "rigby-vertex-handle",
            iconSize: [10, 10],
            iconAnchor: [5, 5],
          }),
        }).addTo(group);
      }
    }

    if (previewPts.length < 2) return;

    if (p.tool === "area" || p.tool === "polygon") {
      L.polygon(previewPts, {
        color: p.activeColor,
        weight: 2,
        dashArray: "6 6",
        fillColor: p.activeColor,
        fillOpacity: 0.16,
        interactive: false,
      }).addTo(group);
      if (previewPts.length >= 3) {
        const area = polygonAreaSqMeters(previewPts);
        const perim = totalDistanceMeters([...previewPts, previewPts[0]]);
        L.tooltip({ permanent: true, direction: "center", className: "rigby-map-tooltip" })
          .setLatLng(polygonCentroid(previewPts))
          .setContent(`${formatArea(area, p.unit)} · P: ${formatDistance(perim, p.unit)}`)
          .addTo(group);
      }
      return;
    }

    const linePts =
      p.tool === "arrow" && p.activeCurvedArrow ? smoothCurve(previewPts) : previewPts;
    L.polyline(linePts, {
      color: p.activeColor,
      weight: p.tool === "arrow" ? 5 : 2.5,
      dashArray:
        p.tool === "ruler" || p.activeLineStyle === "dashed" ? "6 6" : undefined,
      interactive: false,
    }).addTo(group);

    if (p.tool === "arrow") {
      const head = buildArrowHeadPolygon(linePts);
      if (head.length >= 3) {
        L.polygon(head, {
          color: p.activeColor,
          fillColor: p.activeColor,
          fillOpacity: 0.9,
          weight: 1,
          interactive: false,
        }).addTo(group);
      }
    }

    if (p.tool === "ruler") {
      // Segment readouts for confirmed segments
      for (let i = 1; i < pts.length; i++) {
        const segD = distanceMeters(pts[i - 1], pts[i]);
        const segB = bearingDegrees(pts[i - 1], pts[i]);
        L.tooltip({ permanent: true, direction: "center", className: "rigby-map-tooltip" })
          .setLatLng(midpoint(pts[i - 1], pts[i]))
          .setContent(`${formatDistance(segD, p.unit)} · ${formatBearing(segB)}`)
          .addTo(group);
      }
      // Live total at cursor
      if (cursor) {
        const total = totalDistanceMeters(previewPts);
        const lastSeg = distanceMeters(pts[pts.length - 1], cursor);
        const lastBrng = bearingDegrees(pts[pts.length - 1], cursor);
        L.tooltip({ permanent: true, direction: "top", offset: [0, -10], className: "rigby-map-tooltip" })
          .setLatLng(cursor)
          .setContent(
            `Total: ${formatDistance(total, p.unit)} (+${formatDistance(lastSeg, p.unit)} · ${formatBearing(lastBrng)})`
          )
          .addTo(group);
      }
    }
  }, []);

  // Initialize Leaflet map once
  React.useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: propsRef.current.initialCenter,
      zoom: propsRef.current.initialZoom,
      zoomControl: false,
      doubleClickZoom: true,
    });

    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.control.scale({ position: "bottomleft", imperial: true, metric: true }).addTo(map);

    featuresGroupRef.current = L.layerGroup().addTo(map);
    draftGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    map.on("mousemove", (ev: L.LeafletMouseEvent) => {
      const pt: LatLngTuple = [ev.latlng.lat, ev.latlng.lng];
      cursorRef.current = pt;
      propsRef.current.onCursorMove(pt);

      if (freehandActiveRef.current && propsRef.current.tool === "freehand") {
        const last = freehandPtsRef.current[freehandPtsRef.current.length - 1];
        if (!last || distanceMeters(last, pt) > 5) {
          freehandPtsRef.current.push(pt);
          renderDraft();
        }
        return;
      }

      if (propsRef.current.draftPoints.length > 0) {
        renderDraft();
      }
    });

    map.on("mouseout", () => {
      cursorRef.current = null;
      propsRef.current.onCursorMove(null);
    });

    map.on("moveend", () => {
      const c = map.getCenter();
      propsRef.current.onViewportChange([c.lat, c.lng], map.getZoom());
    });

    map.on("contextmenu", (ev: L.LeafletMouseEvent) => {
      ev.originalEvent.preventDefault();
      propsRef.current.onRightClickCoords([ev.latlng.lat, ev.latlng.lng]);
    });

    map.on("mousedown", (ev: L.LeafletMouseEvent) => {
      if (propsRef.current.tool === "freehand" && ev.originalEvent.button === 0) {
        freehandActiveRef.current = true;
        freehandPtsRef.current = [[ev.latlng.lat, ev.latlng.lng]];
        renderDraft();
      }
    });

    map.on("mouseup", () => {
      if (freehandActiveRef.current && propsRef.current.tool === "freehand") {
        freehandActiveRef.current = false;
        const pts = [...freehandPtsRef.current];
        freehandPtsRef.current = [];
        draftGroupRef.current?.clearLayers();
        if (pts.length >= 2) {
          propsRef.current.onFinishDraft(pts);
        }
      }
    });

    map.on("click", (ev: L.LeafletMouseEvent) => {
      const p = propsRef.current;
      const pt: LatLngTuple = [ev.latlng.lat, ev.latlng.lng];

      if (p.tool === "select") {
        p.onSelectFeature(null);
        return;
      }

      if (p.tool === "freehand") return;

      if (p.tool === "marker") {
        p.onCommitInstantFeature({
          kind: "marker",
          label: "",
          color: p.activeColor,
          points: [pt],
          visible: true,
          icon: p.activeIcon,
        });
        return;
      }

      if (p.tool === "rings") {
        if (p.ringPresetKm.length > 0) {
          // Instant multi-ring drop!
          p.onCommitInstantFeature({
            kind: "rings",
            label: `${p.ringPresetKm.join("/")} km rings`,
            color: p.activeColor,
            points: [pt],
            visible: true,
            radiiKm: [...p.ringPresetKm],
          });
        } else if (p.draftPoints.length === 0) {
          p.onAddDraftPoint(pt);
        } else {
          const rKm = Math.max(0.05, distanceMeters(p.draftPoints[0], pt) / 1000);
          p.onCommitInstantFeature({
            kind: "rings",
            label: `Radius ${rKm < 10 ? rKm.toFixed(2) : rKm.toFixed(1)} km`,
            color: p.activeColor,
            points: [p.draftPoints[0]],
            visible: true,
            radiiKm: [Number(rKm.toFixed(2))],
          });
          p.onFinishDraft([]); // clear draft
        }
        return;
      }

      p.onAddDraftPoint(pt);
    });

    map.on("dblclick", (ev: L.LeafletMouseEvent) => {
      const p = propsRef.current;
      if (
        p.tool === "ruler" ||
        p.tool === "area" ||
        p.tool === "arrow" ||
        p.tool === "line" ||
        p.tool === "polygon"
      ) {
        L.DomEvent.stop(ev);
        p.onFinishDraft();
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [renderDraft]);

  // Toggle map interactions based on active tool
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const isDrawing = props.tool !== "select";
    if (isDrawing) {
      map.doubleClickZoom.disable();
    } else {
      map.doubleClickZoom.enable();
    }

    if (props.tool === "freehand") {
      map.dragging.disable();
    } else {
      map.dragging.enable();
    }

    const el = map.getContainer();
    el.style.cursor =
      props.tool === "select" ? "" : props.tool === "freehand" ? "crosshair" : "crosshair";
  }, [props.tool]);

  // Sync basemap tiles
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (baseTileRef.current) {
      map.removeLayer(baseTileRef.current);
      baseTileRef.current = null;
    }
    if (overlayTileRef.current) {
      map.removeLayer(overlayTileRef.current);
      overlayTileRef.current = null;
    }

    const cfg = BASEMAPS[props.basemap];
    baseTileRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      maxNativeZoom: cfg.maxNativeZoom ?? cfg.maxZoom,
      className: cfg.tileClassName || "",
    }).addTo(map);

    if (cfg.overlayUrl) {
      overlayTileRef.current = L.tileLayer(cfg.overlayUrl, {
        maxZoom: cfg.maxZoom,
        maxNativeZoom: cfg.maxNativeZoom ?? cfg.maxZoom,
        opacity: 0.92,
      }).addTo(map);
    }
  }, [props.basemap]);

  // Sync flyToTarget
  React.useEffect(() => {
    if (!props.flyTarget || !mapRef.current) return;
    mapRef.current.flyTo(
      props.flyTarget.center,
      props.flyTarget.zoom ?? Math.max(mapRef.current.getZoom(), 11),
      { duration: 0.7 }
    );
  }, [props.flyTarget]);

  // Re-render draft whenever draftPoints or tool/unit/color changes
  React.useEffect(() => {
    renderDraft();
  }, [
    props.draftPoints,
    props.tool,
    props.unit,
    props.activeColor,
    props.activeLineStyle,
    props.activeCurvedArrow,
    renderDraft,
  ]);

  // Re-render all saved features
  React.useEffect(() => {
    const group = featuresGroupRef.current;
    if (!group) return;
    group.clearLayers();

    for (const f of props.features) {
      if (!f.visible || f.points.length === 0) continue;
      const isSelected = f.id === props.selectedId;
      const bindSelect = (layer: L.Layer) => {
        layer.on("click", (ev: L.LeafletMouseEvent) => {
          if (propsRef.current.tool === "select") {
            L.DomEvent.stopPropagation(ev);
            propsRef.current.onSelectFeature(f.id);
          }
        });
      };

      if (f.kind === "marker") {
        const marker = L.marker(f.points[0], {
          icon: L.divIcon({
            className: "rigby-tactical-icon",
            html: buildTacticalMarkerHtml(f.icon || "pin", f.color, f.label),
            iconSize: [0, 0],
            iconAnchor: [0, 0],
          }),
        }).addTo(group);
        bindSelect(marker);
        continue;
      }

      if (f.kind === "rings") {
        const center = f.points[0];
        const radii = f.radiiKm || [10];
        // Center dot
        const centerDot = L.circleMarker(center, {
          radius: 4,
          color: "#09090b",
          fillColor: f.color,
          fillOpacity: 1,
          weight: 1.5,
        }).addTo(group);
        bindSelect(centerDot);

        for (const rKm of radii) {
          const rMeters = rKm * 1000;
          const circle = L.circle(center, {
            radius: rMeters,
            color: f.color,
            weight: isSelected ? 3 : 2,
            dashArray: "6 5",
            fillColor: f.color,
            fillOpacity: 0.06,
          }).addTo(group);
          bindSelect(circle);

          const northPt = destinationPoint(center, 0, rMeters);
          const ringArea = circleAreaSqMeters(rMeters);
          L.tooltip({ permanent: true, direction: "center", className: "rigby-map-tooltip" })
            .setLatLng(northPt)
            .setContent(`${formatDistance(rMeters, props.unit)} (${formatArea(ringArea, props.unit)})`)
            .addTo(group);
        }
        continue;
      }

      if (f.kind === "ruler") {
        const poly = L.polyline(f.points, {
          color: f.color,
          weight: isSelected ? 4 : 3,
          dashArray: "7 5",
        }).addTo(group);
        bindSelect(poly);

        for (let i = 0; i < f.points.length; i++) {
          const pt = f.points[i];
          L.circleMarker(pt, {
            radius: i === f.points.length - 1 ? 5 : 3.5,
            color: "#09090b",
            fillColor: "#ffffff",
            fillOpacity: 1,
            weight: 2,
            interactive: false,
          }).addTo(group);

          if (i > 0) {
            const segD = distanceMeters(f.points[i - 1], pt);
            const segB = bearingDegrees(f.points[i - 1], pt);
            L.tooltip({ permanent: true, direction: "center", className: "rigby-map-tooltip" })
              .setLatLng(midpoint(f.points[i - 1], pt))
              .setContent(`${formatDistance(segD, props.unit)} · ${formatBearing(segB)}`)
              .addTo(group);
          }
        }

        if (f.points.length >= 2) {
          const total = totalDistanceMeters(f.points);
          L.tooltip({ permanent: true, direction: "right", offset: [8, 0], className: "rigby-map-tooltip" })
            .setLatLng(f.points[f.points.length - 1])
            .setContent(`${f.label ? `${f.label}: ` : ""}${formatDistance(total, props.unit)}`)
            .addTo(group);
        }
        continue;
      }

      if (f.kind === "area" || f.kind === "polygon") {
        const poly = L.polygon(f.points, {
          color: f.color,
          weight: isSelected ? 3.5 : 2,
          fillColor: f.color,
          fillOpacity: f.fillOpacity ?? 0.22,
        }).addTo(group);
        bindSelect(poly);

        if (f.points.length >= 3) {
          const area = polygonAreaSqMeters(f.points);
          const perim = totalDistanceMeters([...f.points, f.points[0]]);
          const centroid = polygonCentroid(f.points);
          const text =
            f.kind === "area"
              ? `${f.label ? `${f.label} · ` : ""}${formatArea(area, props.unit)} · P: ${formatDistance(perim, props.unit)}`
              : `${f.label ? `${f.label} · ` : ""}${formatArea(area, props.unit)}`;
          L.tooltip({ permanent: true, direction: "center", className: "rigby-map-tooltip" })
            .setLatLng(centroid)
            .setContent(text)
            .addTo(group);
        }
        continue;
      }

      if (f.kind === "arrow") {
        const linePts = f.curved ? smoothCurve(f.points) : f.points;
        // Dark casing for war-map pop
        L.polyline(linePts, {
          color: "#09090b",
          weight: (f.weight || 5) + 3,
          opacity: 0.55,
          interactive: false,
        }).addTo(group);

        const shaft = L.polyline(linePts, {
          color: f.color,
          weight: isSelected ? (f.weight || 5) + 1.5 : f.weight || 5,
          dashArray: f.lineStyle === "dashed" ? "10 8" : undefined,
        }).addTo(group);
        bindSelect(shaft);

        const head = buildArrowHeadPolygon(linePts);
        if (head.length >= 3) {
          const headPoly = L.polygon(head, {
            color: "#09090b",
            weight: 1.5,
            fillColor: f.color,
            fillOpacity: 0.98,
          }).addTo(group);
          bindSelect(headPoly);
        }

        if (f.label && linePts.length >= 2) {
          const mid = linePts[Math.floor(linePts.length / 2)];
          L.tooltip({ permanent: true, direction: "center", className: "rigby-map-tooltip" })
            .setLatLng(mid)
            .setContent(f.label)
            .addTo(group);
        }
        continue;
      }

      // Polyline / Frontline / Freehand
      const line = L.polyline(f.points, {
        color: f.color,
        weight: isSelected ? (f.weight || 3) + 1.5 : f.weight || 3,
        dashArray: f.lineStyle === "dashed" ? "8 6" : undefined,
      }).addTo(group);
      bindSelect(line);

      if (f.lineStyle === "frontline") {
        const ticks = buildFrontlineTicks(f.points);
        for (const tick of ticks) {
          L.polyline(tick, {
            color: f.color,
            weight: 2.5,
            interactive: false,
          }).addTo(group);
        }
      }

      if (f.label && f.points.length >= 2) {
        L.tooltip({ permanent: true, direction: "center", className: "rigby-map-tooltip" })
          .setLatLng(f.points[Math.floor(f.points.length / 2)])
          .setContent(f.label)
          .addTo(group);
      }
    }
  }, [props.features, props.selectedId, props.unit]);

  return <div ref={containerRef} className="w-full h-full" />;
}
