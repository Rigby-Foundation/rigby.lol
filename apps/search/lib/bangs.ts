export interface BangDef {
  triggers: string[];
  name: string;
  url: string; // contains {q}
  baseUrl: string;
}

export const BANGS: BangDef[] = [
  // Developer & Tech
  { triggers: ["gh", "github"], name: "GitHub", url: "https://github.com/search?q={q}", baseUrl: "https://github.com/" },
  { triggers: ["gl", "gitlab"], name: "GitLab", url: "https://gitlab.com/search?search={q}", baseUrl: "https://gitlab.com/" },
  { triggers: ["so", "stackoverflow"], name: "Stack Overflow", url: "https://stackoverflow.com/search?q={q}", baseUrl: "https://stackoverflow.com/" },
  { triggers: ["mdn"], name: "MDN Web Docs", url: "https://developer.mozilla.org/en-US/search?q={q}", baseUrl: "https://developer.mozilla.org/" },
  { triggers: ["arch", "aw"], name: "Arch Wiki", url: "https://wiki.archlinux.org/index.php?search={q}", baseUrl: "https://wiki.archlinux.org/" },
  { triggers: ["aur"], name: "Arch AUR", url: "https://aur.archlinux.org/packages?K={q}", baseUrl: "https://aur.archlinux.org/" },
  { triggers: ["npm"], name: "npm", url: "https://www.npmjs.com/search?q={q}", baseUrl: "https://www.npmjs.com/" },
  { triggers: ["crate", "crates", "rs"], name: "crates.io", url: "https://crates.io/search?q={q}", baseUrl: "https://crates.io/" },
  { triggers: ["go", "pkg"], name: "pkg.go.dev", url: "https://pkg.go.dev/search?q={q}", baseUrl: "https://pkg.go.dev/" },
  { triggers: ["pypi"], name: "PyPI", url: "https://pypi.org/search/?q={q}", baseUrl: "https://pypi.org/" },
  { triggers: ["cve"], name: "NVD CVE", url: "https://nvd.nist.gov/vuln/search/results?query={q}", baseUrl: "https://nvd.nist.gov/" },
  { triggers: ["rfc"], name: "RFC Editor", url: "https://www.rfc-editor.org/search/rfc_search_detail.php?title={q}", baseUrl: "https://www.rfc-editor.org/" },
  { triggers: ["hn"], name: "Hacker News", url: "https://hn.algolia.com/?q={q}", baseUrl: "https://news.ycombinator.com/" },

  // Knowledge & Media
  { triggers: ["w", "wiki"], name: "Wikipedia (EN)", url: "https://en.wikipedia.org/w/index.php?search={q}", baseUrl: "https://en.wikipedia.org/" },
  { triggers: ["ruw", "wikiru"], name: "Wikipedia (RU)", url: "https://ru.wikipedia.org/w/index.php?search={q}", baseUrl: "https://ru.wikipedia.org/" },
  { triggers: ["ukw", "wikiuk"], name: "Wikipedia (UK)", url: "https://uk.wikipedia.org/w/index.php?search={q}", baseUrl: "https://uk.wikipedia.org/" },
  { triggers: ["yt", "youtube"], name: "YouTube", url: "https://www.youtube.com/results?search_query={q}", baseUrl: "https://www.youtube.com/" },
  { triggers: ["r", "reddit"], name: "Reddit", url: "https://www.reddit.com/search/?q={q}", baseUrl: "https://www.reddit.com/" },
  { triggers: ["steam"], name: "Steam", url: "https://store.steampowered.com/search/?term={q}", baseUrl: "https://store.steampowered.com/" },
  { triggers: ["tr", "translate"], name: "DeepL Translate", url: "https://www.deepl.com/translator#auto/en/{q}", baseUrl: "https://www.deepl.com/translator" },
  { triggers: ["g", "google"], name: "Google", url: "https://www.google.com/search?q={q}", baseUrl: "https://www.google.com/" },
  { triggers: ["ddg"], name: "DuckDuckGo", url: "https://duckduckgo.com/?q={q}", baseUrl: "https://duckduckgo.com/" },

  // Rigby Ecosystem
  { triggers: ["rigby"], name: "Rigby Portal", url: "https://rigby.lol/", baseUrl: "https://rigby.lol/" },
  { triggers: ["chess"], name: "Rigby Chess", url: "https://chess.rigby.lol/", baseUrl: "https://chess.rigby.lol/" },
  { triggers: ["maps"], name: "Rigby Maps", url: "https://maps.rigby.lol/", baseUrl: "https://maps.rigby.lol/" },
  { triggers: ["drop"], name: "Rigby Drop", url: "https://drop.rigby.lol/", baseUrl: "https://drop.rigby.lol/" },
  { triggers: ["mail"], name: "Rigby Mail", url: "https://mail.rigby.lol/", baseUrl: "https://mail.rigby.lol/" },
  { triggers: ["meet"], name: "Rigby Meet", url: "https://meet.rigby.lol/", baseUrl: "https://meet.rigby.lol/" },
  { triggers: ["notes"], name: "Rigby Notes", url: "https://notes.rigby.lol/", baseUrl: "https://notes.rigby.lol/" },
  { triggers: ["id"], name: "RigbyID", url: "https://id.rigby.lol/", baseUrl: "https://id.rigby.lol/" },
];

const BANG_MAP = new Map<string, BangDef>();
for (const b of BANGS) {
  for (const t of b.triggers) {
    BANG_MAP.set(t, b);
  }
}

export interface BangMatch {
  bang: BangDef;
  trigger: string;
  query: string;
  targetUrl: string;
}

export function resolveBang(rawInput: string): BangMatch | null {
  const parts = rawInput.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;

  let matchIdx = -1;
  let trigger = "";
  let def: BangDef | undefined;

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.startsWith("!") && p.length > 1) {
      const key = p.slice(1).toLowerCase();
      const found = BANG_MAP.get(key);
      if (found) {
        matchIdx = i;
        trigger = key;
        def = found;
        break;
      }
    }
  }
  if (!def || matchIdx === -1) return null;

  const rest = parts.filter((_, idx) => idx !== matchIdx).join(" ").trim();
  const targetUrl = rest
    ? def.url.replace("{q}", encodeURIComponent(rest))
    : def.baseUrl;

  return {
    bang: def,
    trigger,
    query: rest,
    targetUrl,
  };
}
