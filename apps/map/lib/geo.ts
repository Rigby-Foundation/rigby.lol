import type { CoordFormat, DistanceUnit, LatLngTuple, TacticalIconId } from "./types";

const EARTH_RADIUS_M = 6371008.8;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export function distanceMeters(a: LatLngTuple, b: LatLngTuple): number {
  const lat1 = a[0] * DEG2RAD;
  const lat2 = b[0] * DEG2RAD;
  const dLat = (b[0] - a[0]) * DEG2RAD;
  const dLng = (b[1] - a[1]) * DEG2RAD;

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function totalDistanceMeters(points: LatLngTuple[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    sum += distanceMeters(points[i - 1], points[i]);
  }
  return sum;
}

export function bearingDegrees(a: LatLngTuple, b: LatLngTuple): number {
  const lat1 = a[0] * DEG2RAD;
  const lat2 = b[0] * DEG2RAD;
  const dLng = (b[1] - a[1]) * DEG2RAD;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * RAD2DEG) + 360) % 360;
}

export function destinationPoint(
  origin: LatLngTuple,
  bearingDeg: number,
  distMeters: number
): LatLngTuple {
  const ang = distMeters / EARTH_RADIUS_M;
  const brng = bearingDeg * DEG2RAD;
  const lat1 = origin[0] * DEG2RAD;
  const lng1 = origin[1] * DEG2RAD;

  const sinLat1 = Math.sin(lat1);
  const cosLat1 = Math.cos(lat1);
  const sinAng = Math.sin(ang);
  const cosAng = Math.cos(ang);

  const lat2 = Math.asin(sinLat1 * cosAng + cosLat1 * sinAng * Math.cos(brng));
  const lng2 =
    lng1 + Math.atan2(Math.sin(brng) * sinAng * cosLat1, cosAng - sinLat1 * Math.sin(lat2));
  return [lat2 * RAD2DEG, ((lng2 * RAD2DEG + 540) % 360) - 180];
}

export function midpoint(a: LatLngTuple, b: LatLngTuple): LatLngTuple {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

// Geodesic polygon area (m^2) using spherical excess
export function polygonAreaSqMeters(points: LatLngTuple[]): number {
  if (points.length < 3) return 0;
  let total = 0;
  const len = points.length;
  for (let i = 0; i < len; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % len];
    total += (p2[1] - p1[1]) * DEG2RAD * (2 + Math.sin(p1[0] * DEG2RAD) + Math.sin(p2[0] * DEG2RAD));
  }
  return Math.abs((total * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

export function polygonCentroid(points: LatLngTuple[]): LatLngTuple {
  if (points.length === 0) return [0, 0];
  let lat = 0;
  let lng = 0;
  for (const p of points) {
    lat += p[0];
    lng += p[1];
  }
  return [lat / points.length, lng / points.length];
}

export function formatDistance(meters: number, unit: DistanceUnit): string {
  if (!Number.isFinite(meters) || meters < 0) return "0 m";
  if (unit === "mi") {
    const mi = meters / 1609.344;
    if (mi < 0.2) return `${Math.round(meters * 3.28084)} ft`;
    return `${mi < 10 ? mi.toFixed(2) : mi.toFixed(1)} mi`;
  }
  if (unit === "nm") {
    const nm = meters / 1852;
    return `${nm < 10 ? nm.toFixed(2) : nm.toFixed(1)} nm`;
  }
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(2) : km < 100 ? km.toFixed(1) : Math.round(km)} km`;
}

export function formatArea(sqMeters: number, unit: DistanceUnit): string {
  if (!Number.isFinite(sqMeters) || sqMeters <= 0) return "0 km²";
  if (unit === "mi") {
    const sqMi = sqMeters / 2589988.11;
    if (sqMi < 0.01) return `${(sqMeters / 4046.856).toFixed(2)} ac`;
    return `${sqMi < 10 ? sqMi.toFixed(2) : sqMi.toFixed(1)} mi²`;
  }
  if (unit === "nm") {
    const sqNm = sqMeters / (1852 * 1852);
    return `${sqNm < 10 ? sqNm.toFixed(2) : sqNm.toFixed(1)} nm²`;
  }
  if (sqMeters < 50_000) {
    return `${(sqMeters / 1_000_000).toFixed(4)} km² (${Math.round(sqMeters)} m²)`;
  }
  const km2 = sqMeters / 1_000_000;
  return `${km2 < 10 ? km2.toFixed(2) : km2 < 1000 ? km2.toFixed(1) : Math.round(km2).toLocaleString("en-US")} km²`;
}

export function circleAreaSqMeters(radiusMeters: number): number {
  return Math.PI * radiusMeters * radiusMeters;
}

export function formatBearing(deg: number): string {
  return `${String(Math.round(deg) % 360).padStart(3, "0")}°`;
}

// Smooth Catmull-Rom curve for multi-point tactical arrows
export function smoothCurve(points: LatLngTuple[], stepsPerSeg = 12): LatLngTuple[] {
  if (points.length < 3) return points;
  const out: LatLngTuple[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    for (let s = 0; s < stepsPerSeg; s++) {
      const t = s / stepsPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const lat =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const lng =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([lat, lng]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

// Geodesic arrowhead triangle polygon at the tip of a tactical arrow
export function buildArrowHeadPolygon(points: LatLngTuple[]): LatLngTuple[] {
  if (points.length < 2) return [];
  const tip = points[points.length - 1];
  const prev = points[points.length - 2];
  const totalLen = totalDistanceMeters(points);
  const segLen = distanceMeters(prev, tip);
  if (segLen < 1) return [];

  const brng = bearingDegrees(prev, tip);
  const headLen = Math.max(120, Math.min(totalLen * 0.16, segLen * 0.55));
  const left = destinationPoint(tip, (brng + 150) % 360, headLen);
  const right = destinationPoint(tip, (brng + 210) % 360, headLen);
  const notch = destinationPoint(tip, (brng + 180) % 360, headLen * 0.62);
  return [tip, left, notch, right];
}

// Frontline tactical tooth ticks along a polyline
export function buildFrontlineTicks(points: LatLngTuple[]): LatLngTuple[][] {
  if (points.length < 2) return [];
  const total = totalDistanceMeters(points);
  if (total < 50) return [];
  const spacing = Math.max(150, Math.min(total / 14, 12000));
  const tickLen = spacing * 0.34;
  const ticks: LatLngTuple[][] = [];

  let carry = spacing * 0.5;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const segLen = distanceMeters(a, b);
    if (segLen < 1) continue;
    const brng = bearingDegrees(a, b);
    let pos = carry;
    while (pos < segLen) {
      const base = destinationPoint(a, brng, pos);
      const tip = destinationPoint(base, (brng + 90) % 360, tickLen);
      ticks.push([base, tip]);
      pos += spacing;
    }
    carry = pos - segLen;
  }
  return ticks;
}

// Coordinate formatters (DD, DMS, MGRS)
function toDmsPart(val: number, posHem: string, negHem: string): string {
  const hem = val >= 0 ? posHem : negHem;
  const abs = Math.abs(val);
  const d = Math.floor(abs);
  const mFull = (abs - d) * 60;
  const m = Math.floor(mFull);
  const s = ((mFull - m) * 60).toFixed(1).padStart(4, "0");
  return `${d}°${String(m).padStart(2, "0")}'${s}"${hem}`;
}

export function latLngToMgrs(lat: number, lng: number): string {
  if (lat < -80 || lat > 84) return "POLAR";
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const e2 = 2 * f - f * f;
  const ep2 = e2 / (1 - e2);
  const k0 = 0.9996;

  let zone = Math.floor((lng + 180) / 6) + 1;
  if (lat >= 56 && lat < 64 && lng >= 3 && lng < 12) zone = 32;
  if (lat >= 72 && lat < 84) {
    if (lng >= 0 && lng < 9) zone = 31;
    else if (lng >= 9 && lng < 21) zone = 33;
    else if (lng >= 21 && lng < 33) zone = 35;
    else if (lng >= 33 && lng < 42) zone = 37;
  }

  const latRad = lat * DEG2RAD;
  const lngRad = lng * DEG2RAD;
  const lng0 = ((zone - 1) * 6 - 180 + 3) * DEG2RAD;

  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const tanLat = Math.tan(latRad);

  const N = a / Math.sqrt(1 - e2 * sinLat * sinLat);
  const T = tanLat * tanLat;
  const C = ep2 * cosLat * cosLat;
  const A = cosLat * (lngRad - lng0);

  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256) * latRad -
      ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 * e2 * e2) / 1024) * Math.sin(2 * latRad) +
      ((15 * e2 * e2) / 256 + (45 * e2 * e2 * e2) / 1024) * Math.sin(4 * latRad) -
      ((35 * e2 * e2 * e2) / 3072) * Math.sin(6 * latRad));

  const easting =
    k0 *
      N *
      (A +
        ((1 - T + C) * Math.pow(A, 3)) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * Math.pow(A, 5)) / 120) +
    500000;

  let northing =
    k0 *
    (M +
      N *
        tanLat *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4)) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * Math.pow(A, 6)) / 720));
  if (lat < 0) northing += 10000000;

  const bands = "CDEFGHJKLMNPQRSTUVWX";
  const bandIdx = Math.min(bands.length - 1, Math.max(0, Math.floor((lat + 80) / 8)));
  const band = bands[bandIdx];

  const set = ((zone - 1) % 6) + 1;
  const colSets = ["ABCDEFGH", "JKLMNPQR", "STUVWXYZ"];
  const colLetters = colSets[(set - 1) % 3];
  const colIdx = Math.max(0, Math.min(7, Math.floor(easting / 100000) - 1));
  const rowLetters = set % 2 === 1 ? "ABCDEFGHJKLMNPQRSTUV" : "FGHJKLMNPQRSTUVABCDE";
  const rowIdx = Math.floor(northing / 100000) % 20;

  const e4 = String(Math.floor((easting % 100000) / 10)).padStart(4, "0");
  const n4 = String(Math.floor((northing % 100000) / 10)).padStart(4, "0");

  return `${zone}${band} ${colLetters[colIdx]}${rowLetters[rowIdx]} ${e4} ${n4}`;
}

export function formatCoordinates(lat: number, lng: number, fmt: CoordFormat): string {
  if (fmt === "dms") {
    return `${toDmsPart(lat, "N", "S")} ${toDmsPart(lng, "E", "W")}`;
  }
  if (fmt === "mgrs") {
    return latLngToMgrs(lat, lng);
  }
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

// Parse pasted coordinates like "50.4501, 30.5234"
export function parseDirectLatLng(input: string): LatLngTuple | null {
  const m = input.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return [lat, lng];
}

// Clean SVG HTML for tactical markers
export function buildTacticalMarkerHtml(icon: TacticalIconId, color: string, label?: string): string {
  const safeLabel = label
    ? label.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    : "";

  let svgInner = "";
  switch (icon) {
    case "target":
      svgInner = `<circle cx="12" cy="12" r="8" fill="none" stroke="white" stroke-width="2"/><circle cx="12" cy="12" r="2.5" fill="white"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4" stroke="white" stroke-width="2" stroke-linecap="round"/>`;
      break;
    case "explosion":
      svgInner = `<path d="M12 2l2.4 5.2L20 5l-2.6 5.4L22 14l-5.8 1.2L17 21l-5-3.2L7 21l.8-5.8L2 14l4.6-3.6L4 5l5.6 2.2z" fill="white"/>`;
      break;
    case "infantry":
      svgInner = `<rect x="3.5" y="6" width="17" height="12" rx="1" fill="none" stroke="white" stroke-width="2"/><path d="M4 6.5l16 11M20 6.5l-16 11" stroke="white" stroke-width="1.8"/>`;
      break;
    case "armor":
      svgInner = `<rect x="3.5" y="6" width="17" height="12" rx="1" fill="none" stroke="white" stroke-width="2"/><rect x="6.5" y="9" width="11" height="6" rx="3" fill="none" stroke="white" stroke-width="1.8"/>`;
      break;
    case "shield":
      svgInner = `<path d="M12 3l7 3v5c0 5-3.2 8.8-7 10-3.8-1.2-7-5-7-10V6l7-3z" fill="none" stroke="white" stroke-width="2" stroke-linejoin="round"/>`;
      break;
    case "radar":
      svgInner = `<circle cx="12" cy="12" r="8" fill="none" stroke="white" stroke-width="1.8"/><circle cx="12" cy="12" r="4" fill="none" stroke="white" stroke-width="1.6"/><path d="M12 12l5.5-5.5" stroke="white" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="1.5" fill="white"/>`;
      break;
    case "airfield":
      svgInner = `<path d="M12 3l2 6 6 2v2l-6-1.5V17l2.5 1.8V20L12 19l-4.5 1v-1.2L10 17v-5.5L4 13v-2l6-2 2-6z" fill="white"/>`;
      break;
    case "fort":
      svgInner = `<path d="M4 19h16v-2l-2-2V9h2V6h-3v2h-2V6h-2v2h-2V6H9v2H7V6H4v3h2v6l-2 2v2z" fill="white"/>`;
      break;
    case "flag":
      svgInner = `<path d="M6 21V4h11l-2.5 4.5L17 13H6" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    case "supply":
      svgInner = `<rect x="4" y="6" width="16" height="12" rx="1.5" fill="none" stroke="white" stroke-width="2"/><path d="M4 11h16M10 6v12" stroke="white" stroke-width="1.8"/>`;
      break;
    case "warning":
      svgInner = `<path d="M12 3L2.8 19h18.4L12 3z" fill="none" stroke="white" stroke-width="2" stroke-linejoin="round"/><path d="M12 9.5v4.5" stroke="white" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="16.5" r="1" fill="white"/>`;
      break;
    default:
      svgInner = `<path d="M12 21s-6-5.3-6-10a6 6 0 1112 0c0 4.7-6 10-6 10z" fill="none" stroke="white" stroke-width="2"/><circle cx="12" cy="11" r="2.2" fill="white"/>`;
      break;
  }

  return `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);pointer-events:auto;">
    <div style="width:30px;height:30px;border-radius:9999px;background:${color};border:2px solid #09090b;box-shadow:0 3px 12px rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;">
      <svg width="16" height="16" viewBox="0 0 24 24">${svgInner}</svg>
    </div>
    ${
      safeLabel
        ? `<div style="margin-top:3px;padding:1px 6px;border-radius:4px;background:rgba(9,9,11,0.9);border:1px solid rgba(255,255,255,0.16);color:#fff;font-size:11px;font-weight:600;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.5);">${safeLabel}</div>`
        : ""
    }
  </div>`;
}
