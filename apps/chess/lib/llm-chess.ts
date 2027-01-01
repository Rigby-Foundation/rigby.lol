import { Chess, type Move } from "chess.js";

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
