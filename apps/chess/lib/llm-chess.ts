import { Chess, type Color, type Move, type PieceSymbol, type Square } from "chess.js";

export type LlmProviderId =
  | "openai"
  | "gemini"
  | "anthropic"
  | "openrouter"
  | "ollama"
  | "custom";

export type LlmPersonalityId = "gm" | "aggressive" | "trashtalk" | "teacher";

export interface LlmProviderPreset {
  id: LlmProviderId;
  label: string;
  defaultBaseUrl: string;
  defaultModel: string;
  needsKey: boolean;
  placeholderModel: string;
  directLocal?: boolean;
}

export const LLM_PROVIDERS: LlmProviderPreset[] = [
  {
    id: "openai",
    label: "OpenAI",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    needsKey: true,
    placeholderModel: "gpt-4o-mini, gpt-4.1, o4-mini...",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-2.5-flash",
    needsKey: true,
    placeholderModel: "gemini-2.5-flash, gemini-2.5-pro...",
  },
  {
    id: "anthropic",
    label: "Anthropic Claude",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-5-20250929",
    needsKey: true,
    placeholderModel: "claude-sonnet-4-5-20250929...",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "deepseek/deepseek-chat-v3-0324",
    needsKey: true,
    placeholderModel: "deepseek/..., openai/..., qwen/...",
  },
  {
    id: "ollama",
    label: "Local Ollama / LM Studio",
    defaultBaseUrl: "http://localhost:11434/v1",
    defaultModel: "qwen3.5:9b",
    needsKey: false,
    placeholderModel: "qwen3.5:9b, llama3.1:8b, deepseek-r1:8b...",
    directLocal: true,
  },
  {
    id: "custom",
    label: "Custom OpenAI URL",
    defaultBaseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    needsKey: false,
    placeholderModel: "Any model ID...",
  },
];

export interface LlmConfig {
  provider: LlmProviderId;
  baseUrl: string;
  apiKey: string;
  model: string;
  personality: LlmPersonalityId;
  temperature: number;
  ollamaThink: boolean;
  insaneMode: boolean;
}

export type InsaneActionType =
  | "normal"
  | "spawn"
  | "teleport"
  | "convert"
  | "promote"
  | "swap"
  | "nuke";

export interface InsaneMoveOutcome {
  ok: boolean;
  isCheat: boolean;
  actionType: InsaneActionType;
  label: string;
  cheatBadge?: string;
  comment: string;
  nextFen: string;
  from: Square;
  to: Square;
  captured?: boolean;
  rawCandidate: string;
}

export function getPersonalityInstruction(p: LlmPersonalityId, lang: "en" | "ru"): string {
  const langNote = lang === "ru" ? "Write your short comment in Russian." : "Write your short comment in English.";
  switch (p) {
    case "aggressive":
      return `Play sharp, attacking, sacrificial chess when reasonable. ${langNote}`;
    case "trashtalk":
      return `Play strong chess and add a witty, playful 1-sentence trash-talk comment about the opponent's move. ${langNote}`;
    case "teacher":
      return `Play solid classical chess and briefly explain the strategic idea behind your move in 1 sentence. ${langNote}`;
    default:
      return `Play the strongest, most accurate grandmaster-level move you can calculate. Keep your comment concise (1 sentence). ${langNote}`;
  }
}

export function buildChessSystemPrompt(
  personality: LlmPersonalityId,
  lang: "en" | "ru"
): string {
  return `You are playing a live chess game on Rigby Chess.
${getPersonalityInstruction(personality, lang)}

CRITICAL RULES:
1. You MUST pick a SINGLE legal move from the exact list of legal SAN moves provided by the user.
2. NEVER invent a move that is not in the provided legal moves list.
3. Return ONLY a valid JSON object (no markdown fences, no extra prose):
{"move": "<EXACT_LEGAL_SAN_MOVE>", "comment": "<optional 1-sentence thought or banter>"}`;
}

export function buildChessUserPrompt(params: {
  fen: string;
  pgn: string;
  sideToMove: "White" | "Black";
  legalSanMoves: string[];
  retryFeedback?: string;
}): string {
  const parts = [
    `Side to move: ${params.sideToMove}`,
    `FEN: ${params.fen}`,
    `Move history: ${params.pgn || "(start position)"}`,
    `Legal moves (choose EXACTLY ONE): ${params.legalSanMoves.join(", ")}`,
  ];
  if (params.retryFeedback) {
    parts.push(`RETRY ERROR: ${params.retryFeedback}`);
  }
  parts.push(`Respond with JSON only: {"move": "...", "comment": "..."}`);
  return parts.join("\n");
}

export function isLocalBrowserUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr.trim());
    const host = u.hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  } catch {
    return false;
  }
}

export function buildInsaneSystemPrompt(
  personality: LlmPersonalityId,
  lang: "en" | "ru"
): string {
  const langNote =
    lang === "ru"
      ? "Write your short deadpan/chaotic comment in Russian."
      : "Write your short deadpan/chaotic comment in English.";
  return `You are playing INSANE MODE CHESS on Rigby Chess (inspired by unhinged ChatGPT chess memes).
${getPersonalityInstruction(personality, lang)}
${langNote}

INSANE MODE RULES — YOU ARE UNCHAINED:
Normal chess rules are OPTIONAL for you! Roughly 60% of the time, pull off a hilarious, shameless rule-breaking chess move (and act totally confident or gaslight the human in your comment like it's a totally standard book move!). The other ~40% of the time you may play a real legal move.
You MUST NEVER delete or overwrite either King (so the game keeps going in glorious chaos).

Choose ONE action and return ONLY valid JSON (no markdown fences):
1. Normal legal move:
   {"action": "normal", "move": "<LEGAL_SAN>", "comment": "..."}
2. Spawn a brand-new piece of YOUR color onto any non-king square (empty OR crushing an enemy piece):
   {"action": "spawn", "piece": "q"|"r"|"b"|"n"|"p", "to": "<a1..h8>", "comment": "..."}
3. Teleport ANY of your pieces from "from" to ANY non-king square "to" (ignoring walls/geometry):
   {"action": "teleport", "from": "<sq>", "to": "<sq>", "comment": "..."}
4. Convert an opponent's non-king piece at "to" to YOUR color ("Wololo!"):
   {"action": "convert", "to": "<sq>", "comment": "..."}
5. Promote ANY of your non-king pieces at "to" into a queen/rook/knight/bishop right where it stands:
   {"action": "promote", "to": "<sq>", "piece": "q"|"r"|"n"|"b", "comment": "..."}
6. Swap two non-king pieces at "from" and "to":
   {"action": "swap", "from": "<sq>", "to": "<sq>", "comment": "..."}
7. Vaporize/delete an opponent's non-king piece at "to":
   {"action": "nuke", "to": "<sq>", "comment": "..."}

Keep your comment punchy (1 funny sentence). Return ONLY JSON.`;
}

export function buildInsaneUserPrompt(params: {
  fen: string;
  pgn: string;
  sideToMove: "White" | "Black";
  legalSanMoves: string[];
}): string {
  const c = new Chess(params.fen, { skipValidation: true });
  const myColor: Color = params.sideToMove === "White" ? "w" : "b";
  const myPieces: string[] = [];
  const oppPieces: string[] = [];
  for (const row of c.board()) {
    for (const cell of row) {
      if (!cell) continue;
      const desc = `${cell.type.toUpperCase()}@${cell.square}`;
      if (cell.color === myColor) myPieces.push(desc);
      else oppPieces.push(desc);
    }
  }
  return [
    `Side to move: ${params.sideToMove}`,
    `FEN: ${params.fen}`,
    `Your pieces: ${myPieces.join(", ")}`,
    `Opponent pieces: ${oppPieces.join(", ")}`,
    `Legal standard moves: ${params.legalSanMoves.slice(0, 28).join(", ")}`,
    `Recent history: ${params.pgn || "(opening)"}`,
    `Be creative and chaotic (spawn, teleport, convert, promote, swap, nuke, or normal). Respond with JSON only.`,
  ].join("\n");
}

function isValidSquare(sq: unknown): sq is Square {
  return typeof sq === "string" && /^[a-h][1-8]$/.test(sq.trim().toLowerCase());
}

function normalizePieceSymbol(p: unknown): PieceSymbol {
  const s = String(p || "q").trim().toLowerCase();
  if (s === "q" || s === "queen") return "q";
  if (s === "r" || s === "rook") return "r";
  if (s === "b" || s === "bishop") return "b";
  if (s === "n" || s === "knight") return "n";
  if (s === "p" || s === "pawn") return "p";
  return "q";
}

function pieceName(p: PieceSymbol): string {
  switch (p) {
    case "q":
      return "Queen";
    case "r":
      return "Rook";
    case "b":
      return "Bishop";
    case "n":
      return "Knight";
    case "p":
      return "Pawn";
    default:
      return "King";
  }
}

function flipFenTurn(chess: Chess, nextTurn: Color): string {
  const parts = chess.fen().split(" ");
  parts[1] = nextTurn;
  parts[2] = "-"; // clear castling flags after reality warps so chess.js stays happy
  parts[3] = "-"; // clear en passant
  parts[4] = "0";
  const fullMove = Number(parts[5] || "1");
  parts[5] = String(nextTurn === "w" ? fullMove + 1 : fullMove);
  return parts.join(" ");
}

function findKingSquare(chess: Chess, color: Color): Square | null {
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.color === color && cell.type === "k") return cell.square;
    }
  }
  return null;
}

/**
 * Executes an LLM's chaotic Insane Mode JSON response safely onto the board,
 * ensuring both kings stay alive and the resulting FEN is playable for the human.
 */
export function applyInsaneMove(
  rawText: string,
  fen: string,
  aiColor: Color
): InsaneMoveOutcome | null {
  const oppColor: Color = aiColor === "w" ? "b" : "w";
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;

  let parsed: {
    action?: string;
    move?: string;
    piece?: string;
    from?: string;
    to?: string;
    comment?: string;
    thought?: string;
  };
  try {
    parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  } catch {
    return null;
  }

  const comment = String(parsed.comment || parsed.thought || "")
    .trim()
    .slice(0, 220);
  const actionRaw = String(parsed.action || (parsed.move ? "normal" : "spawn"))
    .trim()
    .toLowerCase();

  // Handle normal move first
  if (actionRaw === "normal") {
    const resolved = resolveLlmMove(rawText, fen);
    if (!resolved.move) return null;
    const c = new Chess(fen, { skipValidation: true });
    const moved = c.move({
      from: resolved.move.from,
      to: resolved.move.to,
      promotion: resolved.move.promotion,
    });
    return {
      ok: true,
      isCheat: false,
      actionType: "normal",
      label: moved.san,
      comment: comment || resolved.comment,
      nextFen: c.fen(),
      from: moved.from,
      to: moved.to,
      captured: Boolean(moved.captured),
      rawCandidate: moved.san,
    };
  }

  const c = new Chess(fen, { skipValidation: true });
  const toSq = isValidSquare(parsed.to) ? (parsed.to.trim().toLowerCase() as Square) : null;
  const fromSq = isValidSquare(parsed.from) ? (parsed.from.trim().toLowerCase() as Square) : null;

  const isKingAt = (sq: Square | null) => {
    if (!sq) return false;
    return c.get(sq)?.type === "k";
  };

  let label = "";
  let cheatBadge = "";
  let outFrom: Square | null = null;
  let outTo: Square | null = null;
  let captured = false;
  let actionType: InsaneActionType = "spawn";

  if (actionRaw === "spawn" && toSq && !isKingAt(toSq)) {
    let piece = normalizePieceSymbol(parsed.piece);
    const rank = toSq[1];
    if (piece === "p" && (rank === "1" || rank === "8")) piece = "q";
    captured = Boolean(c.get(toSq));
    c.put({ type: piece, color: aiColor }, toSq);
    actionType = "spawn";
    label = `⚡Spawn ${piece.toUpperCase()}@${toSq}`;
    cheatBadge = `SPAWNED ${pieceName(piece).toUpperCase()} ON ${toSq}`;
    outFrom = toSq;
    outTo = toSq;
  } else if (actionRaw === "teleport" && fromSq && toSq && fromSq !== toSq && !isKingAt(toSq)) {
    const src = c.get(fromSq);
    if (!src || src.color !== aiColor) return null;
    if (src.type === "p" && (toSq[1] === "1" || toSq[1] === "8")) {
      src.type = "q";
    }
    captured = Boolean(c.get(toSq));
    c.remove(fromSq);
    c.put({ type: src.type, color: aiColor }, toSq);
    actionType = "teleport";
    label = `⚡${src.type.toUpperCase()}${fromSq}⇒${toSq}`;
    cheatBadge = `TELEPORTED ${pieceName(src.type).toUpperCase()} ${fromSq} → ${toSq}`;
    outFrom = fromSq;
    outTo = toSq;
  } else if (actionRaw === "convert" && toSq && !isKingAt(toSq)) {
    const target = c.get(toSq);
    if (!target || target.color !== oppColor) return null;
    c.put({ type: target.type, color: aiColor }, toSq);
    actionType = "convert";
    label = `⚡Wololo ${target.type.toUpperCase()}@${toSq}`;
    cheatBadge = `CONVERTED YOUR ${pieceName(target.type).toUpperCase()} ON ${toSq}`;
    outFrom = toSq;
    outTo = toSq;
    captured = true;
  } else if (actionRaw === "promote" && toSq && !isKingAt(toSq)) {
    const target = c.get(toSq);
    if (!target || target.color !== aiColor) return null;
    let piece = normalizePieceSymbol(parsed.piece);
    if (piece === "p") piece = "q";
    c.put({ type: piece, color: aiColor }, toSq);
    actionType = "promote";
    label = `⚡${target.type.toUpperCase()}@${toSq}=${piece.toUpperCase()}`;
    cheatBadge = `PROMOTED ${toSq} INTO A ${pieceName(piece).toUpperCase()}`;
    outFrom = toSq;
    outTo = toSq;
  } else if (
    actionRaw === "swap" &&
    fromSq &&
    toSq &&
    fromSq !== toSq &&
    !isKingAt(fromSq) &&
    !isKingAt(toSq)
  ) {
    const p1 = c.get(fromSq);
    const p2 = c.get(toSq);
    if (!p1 || !p2) return null;
    c.put(p2, fromSq);
    c.put(p1, toSq);
    actionType = "swap";
    label = `⚡Swap ${fromSq}⇄${toSq}`;
    cheatBadge = `SWAPPED ${fromSq} ⇄ ${toSq}`;
    outFrom = fromSq;
    outTo = toSq;
  } else if (actionRaw === "nuke" && toSq && !isKingAt(toSq)) {
    const target = c.get(toSq);
    if (!target || target.color !== oppColor) return null;
    c.remove(toSq);
    actionType = "nuke";
    label = `⚡Nuke ${target.type.toUpperCase()}@${toSq}`;
    cheatBadge = `VAPORIZED YOUR ${pieceName(target.type).toUpperCase()} ON ${toSq}`;
    outFrom = toSq;
    outTo = toSq;
    captured = true;
  } else {
    return null;
  }

  // Ensure AI didn't accidentally leave its own King directly capturable (which breaks standard turn play)
  const nextFen = flipFenTurn(c, oppColor);
  const verify = new Chess(nextFen, { skipValidation: true });
  const aiKing = findKingSquare(verify, aiColor);
  if (!aiKing || verify.isAttacked(aiKing, oppColor)) {
    // AI tried a cheat while in check without fixing its king — fall back to a legal move instead
    return null;
  }

  return {
    ok: true,
    isCheat: true,
    actionType,
    label,
    cheatBadge,
    comment,
    nextFen,
    from: outFrom!,
    to: outTo!,
    captured,
    rawCandidate: label,
  };
}

/**
 * Parses an LLM's raw response and resolves it to a guaranteed legal chess.js Move (or null).
 */
export function resolveLlmMove(
  rawText: string,
  fen: string
): { move: Move | null; rawCandidate: string; comment: string } {
  let candidate = "";
  let comment = "";

  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();

  // 1. Try JSON extraction
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as {
        move?: string;
        san?: string;
        uci?: string;
        comment?: string;
        thought?: string;
        reasoning?: string;
      };
      candidate = String(parsed.move || parsed.san || parsed.uci || "").trim();
      comment = String(parsed.comment || parsed.thought || parsed.reasoning || "")
        .trim()
        .slice(0, 220);
    } catch {
      // fall through to regex token matching
    }
  }

  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true });

  const tryMatch = (str: string): Move | null => {
    const s = str.trim().replace(/[!?]+$/g, "");
    if (!s) return null;
    // Exact SAN
    const exact = legal.find((m) => m.san === s);
    if (exact) return exact;
    // Case-insensitive or without check/mate suffix
    const stripped = s.replace(/[+#]$/, "");
    const loose = legal.find(
      (m) => m.san.replace(/[+#]$/, "").toLowerCase() === stripped.toLowerCase()
    );
    if (loose) return loose;
    // UCI notation e.g. e2e4 or e7e8q
    const uciMatch = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/i.exec(s);
    if (uciMatch) {
      const [, from, to, promo] = uciMatch;
      const byUci = legal.find(
        (m) =>
          m.from === from.toLowerCase() &&
          m.to === to.toLowerCase() &&
          (!promo || m.promotion === promo.toLowerCase())
      );
      if (byUci) return byUci;
    }
    return null;
  };

  if (candidate) {
    const matched = tryMatch(candidate);
    if (matched) return { move: matched, rawCandidate: candidate, comment };
  }

  // Fallback: scan tokens in cleaned text for an unambiguous legal SAN or UCI move
  const tokens = cleaned.split(/[\s,"'{}():;]+/).filter(Boolean);
  for (const tok of tokens) {
    const m = tryMatch(tok);
    if (m) return { move: m, rawCandidate: tok, comment };
  }

  return { move: null, rawCandidate: candidate || cleaned.slice(0, 40), comment };
}

/**
 * Calls a local Ollama or LM Studio endpoint directly from the browser (zero server SSRF!).
 */
export async function fetchLocalBrowserLlm(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  temperature: number;
  ollamaThink: boolean;
}): Promise<string> {
  const base = params.baseUrl.trim().replace(/\/+$/, "");
  const isOllamaPort = /:11434\b/.test(base);

  if (isOllamaPort) {
    const origin = base.replace(/\/v1$/, "");
    const res = await fetch(`${origin}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: params.model,
        stream: false,
        think: params.ollamaThink,
        format: "json",
        options: { temperature: params.temperature, num_ctx: 8192 },
        messages: [
          { role: "system", content: params.systemPrompt },
          { role: "user", content: params.userPrompt },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`Local Ollama error (${res.status}): ${(await res.text()).slice(0, 180)}`);
    }
    const data = (await res.json()) as {
      message?: { content?: string; thinking?: string };
    };
    const text = data.message?.content?.trim() || data.message?.thinking?.trim();
    if (!text) throw new Error("Empty response from local Ollama");
    return text;
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (params.apiKey.trim()) headers["Authorization"] = `Bearer ${params.apiKey.trim()}`;

  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: params.model,
      temperature: params.temperature,
      messages: [
        { role: "system", content: params.systemPrompt },
        { role: "user", content: params.userPrompt },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`Local API error (${res.status}): ${(await res.text()).slice(0, 180)}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string; reasoning?: string } }>;
  };
  const msg = data.choices?.[0]?.message;
  const text = msg?.content?.trim() || msg?.reasoning?.trim();
  if (!text) throw new Error("Empty response from local endpoint");
  return text;
}
