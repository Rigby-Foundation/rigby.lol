export interface InstantAnswer {
  kind: "calc" | "unit" | "color" | "time" | "gen" | "ip" | "dns";
  label: string;
  primary: string;
  secondary?: string;
  details?: { k: string; v: string }[];
  swatch?: string;
}

// --- 1. Safe recursive-descent math evaluator (zero eval) ---
function evaluateMath(expr: string): number | null {
  const cleaned = expr
    .trim()
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/\bpi\b/gi, String(Math.PI))
    .replace(/\be\b/g, String(Math.E));

  // Must contain at least one math operator or function so bare numbers don't trigger calc
  if (!/[+\-*/^%()]|\b(sqrt|sin|cos|tan|log|ln|abs|ceil|floor|round)\s*\(/i.test(cleaned)) {
    return null;
  }
  // Reject anything with unsupported characters
  if (!/^[0-9a-fA-FxXbB.\s+\-*/^%(),a-zA-Z]+$/.test(cleaned)) {
    return null;
  }

  let i = 0;
  const skipWs = () => {
    while (i < cleaned.length && /\s/.test(cleaned[i])) i++;
  };

  const parseExpr = (): number => {
    let left = parseTerm();
    while (true) {
      skipWs();
      const ch = cleaned[i];
      if (ch === "+" || ch === "-") {
        i++;
        const right = parseTerm();
        left = ch === "+" ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePow();
    while (true) {
      skipWs();
      const ch = cleaned[i];
      if (ch === "*" || ch === "/" || ch === "%") {
        i++;
        const right = parsePow();
        if (ch === "*") left *= right;
        else if (ch === "/") left = right === 0 ? NaN : left / right;
        else left = right === 0 ? NaN : left % right;
      } else {
        break;
      }
    }
    return left;
  };

  const parsePow = (): number => {
    const base = parseUnary();
    skipWs();
    if (cleaned[i] === "^" || (cleaned[i] === "*" && cleaned[i + 1] === "*")) {
      i += cleaned[i] === "^" ? 1 : 2;
      const exp = parsePow();
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    skipWs();
    if (cleaned[i] === "-") {
      i++;
      return -parseUnary();
    }
    if (cleaned[i] === "+") {
      i++;
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    skipWs();
    if (cleaned[i] === "(") {
      i++;
      const val = parseExpr();
      skipWs();
      if (cleaned[i] !== ")") throw new Error("missing )");
      i++;
      return val;
    }

    // Function call
    const fnMatch = cleaned.slice(i).match(/^(sqrt|sin|cos|tan|log|ln|abs|ceil|floor|round)\s*\(/i);
    if (fnMatch) {
      const fn = fnMatch[1].toLowerCase();
      i += fnMatch[0].length;
      const arg = parseExpr();
      skipWs();
      if (cleaned[i] !== ")") throw new Error("missing )");
      i++;
      switch (fn) {
        case "sqrt": return Math.sqrt(arg);
        case "sin": return Math.sin(arg);
        case "cos": return Math.cos(arg);
        case "tan": return Math.tan(arg);
        case "log": return Math.log10(arg);
        case "ln": return Math.log(arg);
        case "abs": return Math.abs(arg);
        case "ceil": return Math.ceil(arg);
        case "floor": return Math.floor(arg);
        case "round": return Math.round(arg);
      }
    }

    // Hex / binary / decimal number
    const numMatch = cleaned.slice(i).match(/^(0x[0-9a-fA-F]+|0b[01]+|\d+(?:\.\d+)?)/);
    if (!numMatch) throw new Error("expected number");
    i += numMatch[0].length;
    if (numMatch[0].startsWith("0x") || numMatch[0].startsWith("0X")) {
      return parseInt(numMatch[0], 16);
    }
    if (numMatch[0].startsWith("0b") || numMatch[0].startsWith("0B")) {
      return parseInt(numMatch[0].slice(2), 2);
    }
    return parseFloat(numMatch[0]);
  };

  try {
    const val = parseExpr();
    skipWs();
    if (i !== cleaned.length || !Number.isFinite(val)) return null;
    return val;
  } catch {
    return null;
  }
}

// --- 2. Unit converter ---
type UnitCategory = "len" | "mass" | "data" | "speed";
const UNIT_TO_BASE: Record<string, { cat: UnitCategory; factor: number; label: string }> = {
  mm: { cat: "len", factor: 0.001, label: "mm" },
  cm: { cat: "len", factor: 0.01, label: "cm" },
  m: { cat: "len", factor: 1, label: "m" },
  km: { cat: "len", factor: 1000, label: "km" },
  in: { cat: "len", factor: 0.0254, label: "in" },
  inch: { cat: "len", factor: 0.0254, label: "in" },
  inches: { cat: "len", factor: 0.0254, label: "in" },
  ft: { cat: "len", factor: 0.3048, label: "ft" },
  feet: { cat: "len", factor: 0.3048, label: "ft" },
  yd: { cat: "len", factor: 0.9144, label: "yd" },
  mi: { cat: "len", factor: 1609.344, label: "mi" },
  mile: { cat: "len", factor: 1609.344, label: "mi" },
  miles: { cat: "len", factor: 1609.344, label: "mi" },
  nm: { cat: "len", factor: 1852, label: "nmi" },
  nmi: { cat: "len", factor: 1852, label: "nmi" },

  g: { cat: "mass", factor: 1, label: "g" },
  kg: { cat: "mass", factor: 1000, label: "kg" },
  oz: { cat: "mass", factor: 28.349523125, label: "oz" },
  lb: { cat: "mass", factor: 453.59237, label: "lb" },
  lbs: { cat: "mass", factor: 453.59237, label: "lb" },

  b: { cat: "data", factor: 1, label: "B" },
  kb: { cat: "data", factor: 1e3, label: "KB" },
  mb: { cat: "data", factor: 1e6, label: "MB" },
  gb: { cat: "data", factor: 1e9, label: "GB" },
  tb: { cat: "data", factor: 1e12, label: "TB" },
  kib: { cat: "data", factor: 1024, label: "KiB" },
  mib: { cat: "data", factor: 1024 ** 2, label: "MiB" },
  gib: { cat: "data", factor: 1024 ** 3, label: "GiB" },
  tib: { cat: "data", factor: 1024 ** 4, label: "TiB" },

  "m/s": { cat: "speed", factor: 1, label: "m/s" },
  "km/h": { cat: "speed", factor: 1000 / 3600, label: "km/h" },
  kph: { cat: "speed", factor: 1000 / 3600, label: "km/h" },
  mph: { cat: "speed", factor: 1609.344 / 3600, label: "mph" },
  kt: { cat: "speed", factor: 1852 / 3600, label: "kn" },
  kn: { cat: "speed", factor: 1852 / 3600, label: "kn" },
  knots: { cat: "speed", factor: 1852 / 3600, label: "kn" },
};

function formatNum(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return n.toLocaleString("en-US");
  const abs = Math.abs(n);
  if (abs !== 0 && (abs >= 1e12 || abs < 1e-5)) return n.toExponential(4);
  return Number(n.toPrecision(8)).toLocaleString("en-US", { maximumFractionDigits: 6 });
}

function rgbToHsl(r: number, g: number, b: number): string {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6; break;
      case gn: h = ((bn - rn) / d + 2) / 6; break;
      case bn: h = ((rn - gn) / d + 4) / 6; break;
    }
  }
  return `hsl(${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
}

export function computeLocalInstantAnswer(raw: string): InstantAnswer | null {
  const q = raw.trim();
  if (!q || q.length > 140) return null;
  const lower = q.toLowerCase();

  // 1. Color swatch (#RGB / #RRGGBB / rgb(r,g,b))
  const hexMatch = q.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (hexMatch) {
    let hex = hexMatch[1].toLowerCase();
    if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return {
      kind: "color",
      label: "Color Converter",
      primary: `#${hex.toUpperCase()}`,
      swatch: `#${hex}`,
      details: [
        { k: "RGB", v: `rgb(${r}, ${g}, ${b})` },
        { k: "HSL", v: rgbToHsl(r, g, b) },
      ],
    };
  }
  const rgbMatch = q.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i);
  if (rgbMatch) {
    const [r, g, b] = [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
    if (r <= 255 && g <= 255 && b <= 255) {
      const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
      return {
        kind: "color",
        label: "Color Converter",
        primary: hex,
        swatch: hex,
        details: [
          { k: "RGB", v: `rgb(${r}, ${g}, ${b})` },
          { k: "HSL", v: rgbToHsl(r, g, b) },
        ],
      };
    }
  }

  // 2. Temperature conversion (e.g. "32 f to c", "100 c in k")
  const tempMatch = lower.match(/^(-?\d+(?:\.\d+)?)\s*°?(c|f|k|celsius|fahrenheit|kelvin)\s+(?:to|in)\s+°?(c|f|k|celsius|fahrenheit|kelvin)$/);
  if (tempMatch) {
    const val = parseFloat(tempMatch[1]);
    const from = tempMatch[2][0];
    const to = tempMatch[3][0];
    let celsius = val;
    if (from === "f") celsius = (val - 32) * (5 / 9);
    else if (from === "k") celsius = val - 273.15;
    let out = celsius;
    if (to === "f") out = celsius * (9 / 5) + 32;
    else if (to === "k") out = celsius + 273.15;
    return {
      kind: "unit",
      label: "Temperature",
      primary: `${formatNum(out)} °${to.toUpperCase()}`,
      secondary: `${val} °${from.toUpperCase()} = ${formatNum(out)} °${to.toUpperCase()}`,
    };
  }

  // 3. Unit conversion (e.g. "100 km to mi", "2.5 gb in mb")
  const unitMatch = lower.match(/^(-?\d+(?:\.\d+)?)\s*([a-z/]+)\s+(?:to|in)\s+([a-z/]+)$/);
  if (unitMatch) {
    const val = parseFloat(unitMatch[1]);
    const from = UNIT_TO_BASE[unitMatch[2]];
    const to = UNIT_TO_BASE[unitMatch[3]];
    if (from && to && from.cat === to.cat) {
      const result = (val * from.factor) / to.factor;
      return {
        kind: "unit",
        label: "Unit Converter",
        primary: `${formatNum(result)} ${to.label}`,
        secondary: `${formatNum(val)} ${from.label} = ${formatNum(result)} ${to.label}`,
      };
    }
  }

  // 4. Number base conversion ("255 to hex", "0xff to dec", "42 to bin")
  const baseMatch = lower.match(/^(0x[0-9a-f]+|0b[01]+|\d+)\s+(?:to|in)\s+(hex|dec|bin|oct)$/);
  if (baseMatch) {
    const rawNum = baseMatch[1];
    const n = rawNum.startsWith("0x")
      ? parseInt(rawNum, 16)
      : rawNum.startsWith("0b")
        ? parseInt(rawNum.slice(2), 2)
        : parseInt(rawNum, 10);
    if (Number.isSafeInteger(n)) {
      const target = baseMatch[2];
      const out =
        target === "hex"
          ? "0x" + n.toString(16).toUpperCase()
          : target === "bin"
            ? "0b" + n.toString(2)
            : target === "oct"
              ? "0o" + n.toString(8)
              : n.toString(10);
      return {
        kind: "calc",
        label: "Base Converter",
        primary: out,
        details: [
          { k: "DEC", v: n.toString(10) },
          { k: "HEX", v: "0x" + n.toString(16).toUpperCase() },
          { k: "BIN", v: "0b" + n.toString(2) },
        ],
      };
    }
  }

  // 5. Unix timestamp
  if (lower === "unix" || lower === "unix time" || lower === "unix now" || lower === "timestamp") {
    const now = Math.floor(Date.now() / 1000);
    return {
      kind: "time",
      label: "Unix Timestamp",
      primary: String(now),
      secondary: new Date(now * 1000).toISOString(),
    };
  }
  const tsMatch = lower.match(/^(?:unix|timestamp)\s+(\d{9,13})$/);
  if (tsMatch) {
    let n = parseInt(tsMatch[1], 10);
    if (n < 1e12) n *= 1000;
    const d = new Date(n);
    if (!Number.isNaN(d.getTime())) {
      return {
        kind: "time",
        label: "Timestamp Decoder",
        primary: d.toISOString(),
        secondary: d.toUTCString(),
      };
    }
  }

  // 6. UUID / Password generator
  if (lower === "uuid" || lower === "guid" || lower === "generate uuid") {
    const id = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : "";
    if (id) {
      return { kind: "gen", label: "Random UUID v4", primary: id, secondary: "Generated locally in your browser" };
    }
  }
  if (lower === "password" || lower === "generate password" || lower === "random password") {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_";
    const bytes = new Uint8Array(24);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
      const pw = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
      return { kind: "gen", label: "24-Char Random Password", primary: pw, secondary: "Generated locally via WebCrypto CSPRNG" };
    }
  }

  // 7. Calculator
  const calc = evaluateMath(q);
  if (calc !== null) {
    const details: { k: string; v: string }[] = [];
    if (Number.isInteger(calc) && calc >= 0 && calc <= 0xffffffff) {
      details.push({ k: "HEX", v: "0x" + calc.toString(16).toUpperCase() });
      if (calc <= 65535) details.push({ k: "BIN", v: "0b" + calc.toString(2) });
    }
    return {
      kind: "calc",
      label: "Calculator",
      primary: formatNum(calc),
      secondary: `${q} = ${formatNum(calc)}`,
      details: details.length ? details : undefined,
    };
  }

  return null;
}

export function needsServerInstantAnswer(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  return (
    lower === "my ip" ||
    lower === "what is my ip" ||
    lower === "ip" ||
    lower === "мой ip" ||
    lower === "мій ip" ||
    /^dns\s+[a-z0-9.-]+\.[a-z]{2,}$/.test(lower)
  );
}
