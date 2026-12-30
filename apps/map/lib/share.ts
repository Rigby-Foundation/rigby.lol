import type { BasemapId, LatLngTuple, MapFeature } from "./types";

export interface SharePayload {
  v: 1;
  center: LatLngTuple;
  zoom: number;
  basemap: BasemapId;
  features: MapFeature[];
}

function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function encodeStateToHash(payload: SharePayload): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(payload));
  if (typeof CompressionStream !== "undefined") {
    const cs = new CompressionStream("deflate-raw");
    const writer = cs.writable.getWriter();
    writer.write(raw);
    writer.close();
    const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());
    return `z:${b64urlEncode(compressed)}`;
  }
  return `u:${b64urlEncode(raw)}`;
}

export async function decodeStateFromHash(hash: string): Promise<SharePayload | null> {
  const clean = hash.replace(/^#/, "").replace(/^s=/, "").trim();
  if (!clean) return null;
  try {
    if (clean.startsWith("z:") && typeof DecompressionStream !== "undefined") {
      const bytes = b64urlDecode(clean.slice(2));
      const ds = new DecompressionStream("deflate-raw");
      const writer = ds.writable.getWriter();
      writer.write(bytes);
      writer.close();
      const plain = await new Response(ds.readable).text();
      return JSON.parse(plain) as SharePayload;
    }
    const rawStr = clean.startsWith("u:") ? clean.slice(2) : clean;
    const bytes = b64urlDecode(rawStr);
    return JSON.parse(new TextDecoder().decode(bytes)) as SharePayload;
  } catch {
    return null;
  }
}

export function exportFeaturesToGeoJson(features: MapFeature[]): string {
  const geoFeatures = features.map((f) => {
    const coordsLngLat = f.points.map(([lat, lng]) => [lng, lat]);
    let geometry: Record<string, unknown>;
    if (f.kind === "marker" || f.kind === "rings") {
      geometry = { type: "Point", coordinates: coordsLngLat[0] || [0, 0] };
    } else if (f.kind === "polygon" || f.kind === "area") {
      const ring =
        coordsLngLat.length >= 3 ? [...coordsLngLat, coordsLngLat[0]] : coordsLngLat;
      geometry = { type: "Polygon", coordinates: [ring] };
    } else {
      geometry = { type: "LineString", coordinates: coordsLngLat };
    }
    return {
      type: "Feature",
      properties: {
        id: f.id,
        kind: f.kind,
        label: f.label,
        color: f.color,
        lineStyle: f.lineStyle,
        weight: f.weight,
        fillOpacity: f.fillOpacity,
        radiiKm: f.radiiKm,
        icon: f.icon,
        curved: f.curved,
      },
      geometry,
    };
  });

  return JSON.stringify(
    {
      type: "FeatureCollection",
      features: geoFeatures,
    },
    null,
    2
  );
}

export function importFeaturesFromGeoJson(text: string): MapFeature[] {
  const parsed = JSON.parse(text);
  const list = Array.isArray(parsed?.features) ? parsed.features : [];
  const out: MapFeature[] = [];

  for (const item of list) {
    const geom = item?.geometry;
    const props = item?.properties || {};
    if (!geom || !geom.type) continue;

    const id =
      typeof props.id === "string" && props.id
        ? props.id
        : `imp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const color = typeof props.color === "string" ? props.color : "#FF5A1F";
    const label = typeof props.label === "string" ? props.label : props.name || "";

    if (geom.type === "Point" && Array.isArray(geom.coordinates)) {
      const [lng, lat] = geom.coordinates;
      const isRings = props.kind === "rings" && Array.isArray(props.radiiKm);
      out.push({
        id,
        kind: isRings ? "rings" : "marker",
        label,
        color,
        points: [[Number(lat), Number(lng)]],
        visible: true,
        radiiKm: isRings ? props.radiiKm : undefined,
        icon: props.icon || "pin",
      });
    } else if (geom.type === "LineString" && Array.isArray(geom.coordinates)) {
      const pts: LatLngTuple[] = geom.coordinates.map((c: number[]) => [Number(c[1]), Number(c[0])]);
      const kind =
        props.kind === "ruler" ||
        props.kind === "arrow" ||
        props.kind === "freehand" ||
        props.kind === "line"
          ? props.kind
          : "line";
      out.push({
        id,
        kind,
        label,
        color,
        points: pts,
        visible: true,
        lineStyle: props.lineStyle || "solid",
        weight: props.weight || 3,
        curved: props.curved ?? true,
      });
    } else if (geom.type === "Polygon" && Array.isArray(geom.coordinates?.[0])) {
      const ring: LatLngTuple[] = geom.coordinates[0].map((c: number[]) => [
        Number(c[1]),
        Number(c[0]),
      ]);
      if (
        ring.length > 3 &&
        ring[0][0] === ring[ring.length - 1][0] &&
        ring[0][1] === ring[ring.length - 1][1]
      ) {
        ring.pop();
      }
      out.push({
        id,
        kind: props.kind === "area" ? "area" : "polygon",
        label,
        color,
        points: ring,
        visible: true,
        fillOpacity: props.fillOpacity ?? 0.22,
      });
    }
  }
  return out;
}
