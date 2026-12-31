export interface LanguageOption {
  id: string;
  label: string;
  ext: string;
}

export const LANGUAGES: LanguageOption[] = [
  { id: "auto", label: "Auto-detect", ext: "txt" },
  { id: "plaintext", label: "Plain text", ext: "txt" },
  { id: "typescript", label: "TypeScript / JS", ext: "ts" },
  { id: "rust", label: "Rust", ext: "rs" },
  { id: "go", label: "Go", ext: "go" },
  { id: "c", label: "C / C++", ext: "c" },
  { id: "zig", label: "Zig", ext: "zig" },
  { id: "python", label: "Python", ext: "py" },
  { id: "bash", label: "Bash / Shell", ext: "sh" },
  { id: "sql", label: "SQL", ext: "sql" },
  { id: "json", label: "JSON", ext: "json" },
  { id: "yaml", label: "YAML / TOML", ext: "yaml" },
  { id: "html", label: "HTML / XML", ext: "html" },
  { id: "css", label: "CSS", ext: "css" },
  { id: "markdown", label: "Markdown", ext: "md" },
  { id: "diff", label: "Diff / Patch", ext: "diff" },
];

export function detectLanguage(code: string, title = ""): string {
  const lower = title.toLowerCase();
  if (lower.endsWith(".ts") || lower.endsWith(".tsx") || lower.endsWith(".js") || lower.endsWith(".mjs")) return "typescript";
  if (lower.endsWith(".rs")) return "rust";
  if (lower.endsWith(".go")) return "go";
  if (lower.endsWith(".c") || lower.endsWith(".h") || lower.endsWith(".cpp") || lower.endsWith(".hpp")) return "c";
  if (lower.endsWith(".zig")) return "zig";
  if (lower.endsWith(".py")) return "python";
  if (lower.endsWith(".sh") || lower.endsWith(".bash") || lower.endsWith(".zsh")) return "bash";
  if (lower.endsWith(".sql")) return "sql";
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".yml") || lower.endsWith(".yaml") || lower.endsWith(".toml")) return "yaml";
  if (lower.endsWith(".html") || lower.endsWith(".xml") || lower.endsWith(".svg")) return "html";
  if (lower.endsWith(".css")) return "css";
  if (lower.endsWith(".md")) return "markdown";
  if (lower.endsWith(".diff") || lower.endsWith(".patch")) return "diff";

  const trimmed = code.trim();
  if (!trimmed) return "plaintext";
  if (/^(diff --git|---\s|\+\+\+\s|@@\s-\d+)/m.test(trimmed)) return "diff";
  if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch {
      // not JSON
    }
  }
  if (/^#!\/.*(ba|z|a)?sh/m.test(trimmed)) return "bash";
  if (/^#!\/.*python/m.test(trimmed) || /\bdef\s+\w+\s*\(.*\)\s*:/m.test(trimmed)) return "python";
  if (/\bfn\s+\w+\s*\(.*\)\s*(->|\{)/m.test(trimmed) && /\b(let mut|impl |pub fn|use std::|match )\b/.test(trimmed)) return "rust";
  if (/\bpackage\s+\w+\b/.test(trimmed) && /\bfunc\s+(\([^)]+\)\s*)?\w+\s*\(/.test(trimmed)) return "go";
  if (/\bconst\s+\w+\s*=\s*@import\("/.test(trimmed) || /\bpub fn\s+\w+\(.*\)\s*![\w]+/.test(trimmed)) return "zig";
  if (/#include\s*[<"]/.test(trimmed)) return "c";
  if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE TABLE|ALTER TABLE|WITH)\b/im.test(trimmed)) return "sql";
  if (/^\s*<!DOCTYPE html|<html\b|<div\b|<svg\b/i.test(trimmed)) return "html";
  if (/\b(import\s+.*from\s+["']|export\s+(default\s+)?(function|const|interface|type)|interface\s+\w+\s*\{)/m.test(trimmed)) return "typescript";
  if (/^#{1,3}\s+\S/m.test(trimmed) && /```/.test(trimmed)) return "markdown";
  return "plaintext";
}

export type TokenType =
  | "plain"
  | "comment"
  | "string"
  | "keyword"
  | "type"
  | "number"
  | "fn"
  | "tag"
  | "attr"
  | "add"
  | "del"
  | "hunk";

export interface Token {
  type: TokenType;
  text: string;
}

const KEYWORDS: Record<string, Set<string>> = {
  typescript: new Set([
    "import", "export", "from", "default", "const", "let", "var", "function", "return",
    "if", "else", "for", "while", "do", "switch", "case", "break", "continue", "try",
    "catch", "finally", "throw", "new", "async", "await", "class", "extends", "implements",
    "interface", "type", "enum", "as", "typeof", "keyof", "in", "of", "true", "false",
    "null", "undefined", "void", "readonly", "public", "private", "protected", "static",
  ]),
  rust: new Set([
    "fn", "let", "mut", "const", "static", "pub", "mod", "use", "crate", "super", "self",
    "Self", "struct", "enum", "trait", "impl", "for", "in", "while", "loop", "if", "else",
    "match", "return", "break", "continue", "async", "await", "move", "ref", "where",
    "type", "unsafe", "extern", "as", "dyn", "true", "false",
  ]),
  go: new Set([
    "package", "import", "func", "return", "var", "const", "type", "struct", "interface",
    "map", "chan", "go", "defer", "select", "case", "default", "switch", "if", "else",
    "for", "range", "break", "continue", "fallthrough", "nil", "true", "false", "iota",
  ]),
  c: new Set([
    "include", "define", "ifdef", "ifndef", "endif", "pragma", "if", "else", "for", "while",
    "do", "switch", "case", "default", "break", "continue", "return", "struct", "union",
    "enum", "typedef", "sizeof", "static", "extern", "const", "volatile", "inline", "void",
    "class", "namespace", "template", "typename", "public", "private", "protected", "virtual",
    "new", "delete", "nullptr", "true", "false", "auto", "using",
  ]),
  zig: new Set([
    "const", "var", "fn", "pub", "return", "if", "else", "while", "for", "switch", "break",
    "continue", "defer", "errdefer", "try", "catch", "orelse", "struct", "enum", "union",
    "error", "comptime", "inline", "extern", "export", "packed", "align", "test", "and",
    "or", "unreachable", "undefined", "null", "true", "false",
  ]),
  python: new Set([
    "def", "class", "return", "if", "elif", "else", "for", "while", "break", "continue",
    "pass", "import", "from", "as", "try", "except", "finally", "raise", "with", "yield",
    "lambda", "async", "await", "and", "or", "not", "in", "is", "None", "True", "False",
    "global", "nonlocal", "del", "assert",
  ]),
  bash: new Set([
    "if", "then", "else", "elif", "fi", "for", "in", "do", "done", "while", "until", "case",
    "esac", "function", "return", "exit", "export", "local", "readonly", "set", "unset",
    "echo", "printf", "cd", "sudo", "curl", "grep", "awk", "sed", "docker", "git",
  ]),
  sql: new Set([
    "SELECT", "FROM", "WHERE", "INSERT", "INTO", "VALUES", "UPDATE", "SET", "DELETE",
    "CREATE", "TABLE", "INDEX", "IF", "NOT", "EXISTS", "ALTER", "DROP", "JOIN", "LEFT",
    "RIGHT", "INNER", "OUTER", "ON", "AS", "AND", "OR", "IN", "IS", "NULL", "ORDER", "BY",
    "GROUP", "HAVING", "LIMIT", "OFFSET", "DISTINCT", "PRIMARY", "KEY", "REFERENCES",
    "DEFAULT", "UNIQUE", "CONSTRAINT", "WITH", "UNION", "ALL", "CASE", "WHEN", "THEN", "END",
  ]),
};

const TYPES = new Set([
  "string", "number", "boolean", "bigint", "symbol", "unknown", "never", "any", "Promise",
  "Record", "Array", "Map", "Set", "Error", "Date", "Buffer", "Uint8Array",
  "u8", "u16", "u32", "u64", "u128", "usize", "i8", "i16", "i32", "i64", "i128", "isize",
  "f32", "f64", "bool", "str", "String", "Vec", "Option", "Result", "Box", "Arc", "Rc",
  "int", "int8", "int16", "int32", "int64", "uint", "uint8", "uint16", "uint32", "uint64",
  "float32", "float64", "byte", "rune", "error", "char", "short", "long", "float", "double",
  "size_t", "uint8_t", "uint32_t", "uint64_t", "int32_t", "int64_t", "TEXT", "INTEGER",
  "BIGINT", "BOOLEAN", "TIMESTAMP", "JSONB", "UUID", "VARCHAR",
]);

export function tokenizeLine(line: string, lang: string): Token[] {
  if (lang === "plaintext" || !line) {
    return [{ type: "plain", text: line }];
  }

  if (lang === "diff") {
    if (line.startsWith("+++") || line.startsWith("---") || line.startsWith("diff ")) {
      return [{ type: "keyword", text: line }];
    }
    if (line.startsWith("@@")) {
      return [{ type: "hunk", text: line }];
    }
    if (line.startsWith("+")) {
      return [{ type: "add", text: line }];
    }
    if (line.startsWith("-")) {
      return [{ type: "del", text: line }];
    }
    return [{ type: "plain", text: line }];
  }

  if (lang === "markdown") {
    if (/^#{1,6}\s/.test(line)) return [{ type: "keyword", text: line }];
    if (/^\s*```/.test(line)) return [{ type: "comment", text: line }];
    if (/^\s*>\s/.test(line)) return [{ type: "string", text: line }];
  }

  const tokens: Token[] = [];
  const kwSet = KEYWORDS[lang];
  const hashComment = lang === "python" || lang === "bash" || lang === "yaml";
  const dashComment = lang === "sql";
  const slashComment = !hashComment && !dashComment && lang !== "html" && lang !== "json";
  const isSql = lang === "sql";

  let i = 0;
  const n = line.length;

  while (i < n) {
    // Comments
    if (slashComment && line[i] === "/" && line[i + 1] === "/") {
      tokens.push({ type: "comment", text: line.slice(i) });
      break;
    }
    if (dashComment && line[i] === "-" && line[i + 1] === "-") {
      tokens.push({ type: "comment", text: line.slice(i) });
      break;
    }
    if (hashComment && line[i] === "#") {
      tokens.push({ type: "comment", text: line.slice(i) });
      break;
    }
    if (slashComment && line[i] === "/" && line[i + 1] === "*") {
      const end = line.indexOf("*/", i + 2);
      const slice = end === -1 ? line.slice(i) : line.slice(i, end + 2);
      tokens.push({ type: "comment", text: slice });
      i += slice.length;
      continue;
    }

    // Strings
    if (line[i] === '"' || line[i] === "'" || (line[i] === "`" && lang === "typescript")) {
      const q = line[i];
      let j = i + 1;
      while (j < n && line[j] !== q) {
        if (line[j] === "\\") j++;
        j++;
      }
      if (j < n) j++;
      const strText = line.slice(i, j);
      // JSON keys vs values
      if (lang === "json" && /^\s*:/.test(line.slice(j))) {
        tokens.push({ type: "attr", text: strText });
      } else {
        tokens.push({ type: "string", text: strText });
      }
      i = j;
      continue;
    }

    // HTML tags
    if (lang === "html" && line[i] === "<") {
      const match = /^<\/?[a-zA-Z0-9:-]+/.exec(line.slice(i));
      if (match) {
        tokens.push({ type: "tag", text: match[0] });
        i += match[0].length;
        continue;
      }
    }

    // Preprocessor / decorators / @builtins
    if ((line[i] === "@" || (line[i] === "#" && lang === "c")) && /[a-zA-Z_]/.test(line[i + 1] || "")) {
      let j = i + 1;
      while (j < n && /[a-zA-Z0-9_]/.test(line[j])) j++;
      tokens.push({ type: "keyword", text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(line[i]) && (i === 0 || !/[a-zA-Z0-9_$]/.test(line[i - 1]))) {
      const match = /^(0x[0-9a-fA-F_]+|0b[01_]+|\d[\d_]*(\.\d[\d_]*)?)/.exec(line.slice(i));
      if (match) {
        tokens.push({ type: "number", text: match[0] });
        i += match[0].length;
        continue;
      }
    }

    // Identifiers / keywords / types / function calls
    if (/[a-zA-Z_$]/.test(line[i])) {
      let j = i + 1;
      while (j < n && /[a-zA-Z0-9_$-]/.test(line[j])) {
        if (line[j] === "-" && lang !== "css" && lang !== "yaml" && lang !== "html") break;
        j++;
      }
      const word = line.slice(i, j);
      if (lang === "yaml" && /^\s*:/.test(line.slice(j))) {
        tokens.push({ type: "attr", text: word });
      } else if (lang === "json" && (word === "true" || word === "false" || word === "null")) {
        tokens.push({ type: "keyword", text: word });
      } else if (kwSet && (kwSet.has(word) || (isSql && kwSet.has(word.toUpperCase())))) {
        tokens.push({ type: "keyword", text: word });
      } else if (TYPES.has(word) || (isSql && TYPES.has(word.toUpperCase()))) {
        tokens.push({ type: "type", text: word });
      } else if (line[j] === "(") {
        tokens.push({ type: "fn", text: word });
      } else {
        tokens.push({ type: "plain", text: word });
      }
      i = j;
      continue;
    }

    // Merge consecutive plain chars
    const prev = tokens[tokens.length - 1];
    if (prev && prev.type === "plain") {
      prev.text += line[i];
    } else {
      tokens.push({ type: "plain", text: line[i] });
    }
    i++;
  }

  return tokens;
}

export const TOKEN_CLASSES: Record<TokenType, string> = {
  plain: "text-zinc-200",
  comment: "text-zinc-500 italic",
  string: "text-emerald-300",
  keyword: "text-[#FF7A45] font-medium",
  type: "text-sky-300",
  number: "text-amber-300",
  fn: "text-violet-300",
  tag: "text-[#FF7A45]",
  attr: "text-sky-300",
  add: "text-emerald-300",
  del: "text-rose-300",
  hunk: "text-sky-400 font-medium",
};
