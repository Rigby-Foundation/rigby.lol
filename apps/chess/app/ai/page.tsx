import { LlmClient } from "@/components/llm-client";

export const metadata = {
  title: "Play vs AI (LLM) — Rigby Chess",
  description:
    "Play chess against any LLM (OpenAI, Gemini, Claude, OpenRouter, or local Ollama) with live commentary, legal-move retry tracking, and Stockfish 19 Game Review.",
};

export default function AiChessPage() {
  return <LlmClient />;
}
