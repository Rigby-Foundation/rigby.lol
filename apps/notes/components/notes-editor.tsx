"use client";

import * as React from "react";
import Link from "next/link";
import {
  Bold,
  Check,
  CheckSquare,
  Code,
  Columns2,
  Copy,
  Download,
  Eye,
  Heading1,
  Heading2,
  Italic,
  Link2,
  Lock,
  PenLine,
  Quote,
  Share2,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";
import {
  decryptNote,
  encryptNote,
  generateKeyString,
  importAesKey,
  type EncryptedBlob,
} from "@/lib/crypto";
import { renderMarkdown } from "@/lib/markdown";
import { saveRecentNote } from "./notes-home";

interface PeerPresence {
  id: string;
  name: string;
  color: string;
}

const PEER_COLORS = ["#FF5A1F", "#38BDF8", "#34D399", "#A78BFA", "#FBBF24", "#FB7185"];

function pickColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return PEER_COLORS[Math.abs(h) % PEER_COLORS.length];
}

export function NotesEditor({ docId }: { docId: string }) {
  const [title, setTitle] = React.useState("Untitled note");
  const [content, setContent] = React.useState("");
  const [mode, setMode] = React.useState<"split" | "write" | "preview">("split");
  const [wsState, setWsState] = React.useState<"connecting" | "connected" | "offline">("connecting");
  const [syncStatus, setSyncStatus] = React.useState("Encrypting locally...");
  const [peers, setPeers] = React.useState<PeerPresence[]>([]);
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [keyError, setKeyError] = React.useState("");
  const [displayName, setDisplayName] = React.useState("Anonymous");

  const aesKeyRef = React.useRef<CryptoKey | null>(null);
  const keyStrRef = React.useRef<string>("");
  const wsRef = React.useRef<WebSocket | null>(null);
  const saveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const titleRef = React.useRef(title);
  const contentRef = React.useRef(content);
  titleRef.current = title;
  contentRef.current = content;

  // Fetch RigbyID name if signed in
  React.useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.authenticated && d.user?.name) {
          setDisplayName(d.user.name);
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: "rename", name: d.user.name }));
          }
        }
      })
      .catch(() => {});
  }, []);

  const pushEncryptedUpdate = React.useCallback(
    async (nextTitle: string, nextContent: string) => {
      const key = aesKeyRef.current;
      if (!key) return;
      setSyncStatus("Encrypting...");
      try {
        const blob = await encryptNote(key, {
          title: nextTitle,
          content: nextContent,
          updatedAt: Date.now(),
          author: displayName,
        });
        saveRecentNote({
          id: docId,
          key: keyStrRef.current,
          title: nextTitle || "Untitled note",
          updatedAt: Date.now(),
        });
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "update", iv: blob.iv, ct: blob.ct }));
          setSyncStatus("Synced (E2E)");
        } else {
          await fetch(`/api/notes/${docId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(blob),
          });
          setSyncStatus("Saved via HTTPS (E2E)");
        }
      } catch {
        setSyncStatus("Sync failed");
      }
    },
    [docId, displayName]
  );

  const scheduleSync = React.useCallback(
    (nextTitle: string, nextContent: string) => {
      setSyncStatus("Editing...");
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        void pushEncryptedUpdate(nextTitle, nextContent);
      }, 220);
    },
    [pushEncryptedUpdate]
  );

  // Initialize AES-256-GCM key from URL #k=... and connect to live WebSocket sync
  React.useEffect(() => {
    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const init = async () => {
      try {
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
        let k = hashParams.get("k") || "";
        if (!k) {
          k = await generateKeyString();
          window.history.replaceState(null, "", `/d/${docId}#k=${k}`);
        }
        keyStrRef.current = k;
        const imported = await importAesKey(k);
        aesKeyRef.current = imported;

        // Check if we have an imported seed from home page
        const seedKey = `rigby_note_seed_${docId}`;
        const seedRaw = sessionStorage.getItem(seedKey);
        if (seedRaw) {
          sessionStorage.removeItem(seedKey);
          try {
            const seed = JSON.parse(seedRaw) as { title?: string; content?: string };
            const t = seed.title || "Untitled note";
            const c = seed.content || "";
            setTitle(t);
            setContent(c);
            await pushEncryptedUpdate(t, c);
          } catch {
            // ignore
          }
        }

        const applySnapshot = async (snap: EncryptedBlob | null | undefined) => {
          if (!snap?.iv || !snap?.ct || !aesKeyRef.current) {
            setSyncStatus("Ready (E2E)");
            return;
          }
          try {
            const plain = await decryptNote(aesKeyRef.current, snap);
            setTitle(plain.title || "Untitled note");
            setContent(plain.content || "");
            setSyncStatus("Synced (E2E)");
            saveRecentNote({
              id: docId,
              key: keyStrRef.current,
              title: plain.title || "Untitled note",
              updatedAt: plain.updatedAt || Date.now(),
            });
          } catch {
            setKeyError(
              "Could not decrypt this document with the current URL #key. Ask the owner for the full link including #k=..."
            );
          }
        };

        const connectWs = () => {
          if (closed) return;
          const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
          const wsHost =
            window.location.port === "3007"
              ? `${window.location.hostname}:8095`
              : window.location.host;
          const color = pickColor(docId + displayName);
          const wsUrl = `${proto}//${wsHost}/ws/notes?doc=${encodeURIComponent(docId)}&name=${encodeURIComponent(displayName)}&color=${encodeURIComponent(color)}`;
          setWsState("connecting");

          const ws = new WebSocket(wsUrl);
          wsRef.current = ws;

          ws.onopen = () => {
            setWsState("connected");
          };

          ws.onmessage = async (ev) => {
            try {
              const msg = JSON.parse(ev.data as string);
              if (msg.type === "init") {
                if (msg.snapshot) {
                  await applySnapshot(msg.snapshot);
                } else {
                  setSyncStatus("Ready (E2E)");
                }
              } else if (msg.type === "update" && msg.snapshot) {
                await applySnapshot(msg.snapshot);
              } else if (msg.type === "presence" && Array.isArray(msg.peers)) {
                setPeers(msg.peers);
              } else if (msg.type === "ack") {
                setSyncStatus("Synced (E2E)");
              }
            } catch {
              // ignore malformed frame
            }
          };

          ws.onclose = () => {
            if (closed) return;
            setWsState("offline");
            reconnectTimer = setTimeout(connectWs, 2500);
          };

          ws.onerror = () => {
            ws.close();
          };
        };

        connectWs();
      } catch {
        setKeyError("Invalid encryption key in URL fragment.");
      }
    };

    void init();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      wsRef.current?.close();
    };
  }, [docId]);

  const insertSnippet = (before: string, after = "", placeholder = "text") => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = content.slice(start, end) || placeholder;
    const next = content.slice(0, start) + before + selected + after + content.slice(end);
    setContent(next);
    scheduleSync(title, next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  const copyShareLink = () => {
    navigator.clipboard
      ?.writeText(window.location.href)
      .then(() => {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      })
      .catch(() => {});
  };

  const exportMarkdown = () => {
    const blob = new Blob([`# ${title}\n\n${content}`], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(title || "note").toLowerCase().replace(/[^a-z0-9-_]+/gi, "-")}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const htmlPreview = React.useMemo(() => renderMarkdown(content), [content]);
  const words = React.useMemo(
    () => (content.trim() ? content.trim().split(/\s+/).length : 0),
    [content]
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#09090b]">
      {/* Top Bar */}
      <header className="border-b border-white/[0.08] bg-[#09090b]/95 backdrop-blur sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <Link href="/" className="inline-flex items-center gap-2 shrink-0" title="All Notes">
              <RigbyLogo className="h-5 w-auto" />
            </Link>
            <span className="text-zinc-700">/</span>
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                scheduleSync(e.target.value, content);
              }}
              aria-label="Document title"
              placeholder="Untitled note"
              className="bg-transparent text-sm sm:text-base font-semibold text-white outline-none min-w-0 flex-1 truncate placeholder:text-zinc-600"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Live Presence */}
            <div className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#0c0c0f] px-2.5 py-1 text-xs text-zinc-400">
              {wsState === "connected" ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-amber-400" />
              )}
              <Users className="h-3 w-3 text-zinc-500" />
              <span className="font-mono">{Math.max(1, peers.length)}</span>
              <span className="text-zinc-600">·</span>
              <span className="font-mono text-[11px] text-zinc-500">{syncStatus}</span>
            </div>

            {/* View mode switcher */}
            <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#0c0c0f] p-0.5">
              {(
                [
                  { id: "write", icon: PenLine, label: "Write" },
                  { id: "split", icon: Columns2, label: "Split" },
                  { id: "preview", icon: Eye, label: "Preview" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors cursor-pointer ${
                    mode === m.id
                      ? "bg-white/10 text-white"
                      : "text-zinc-500 hover:text-zinc-200"
                  }`}
                  title={m.label}
                >
                  <m.icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{m.label}</span>
                </button>
              ))}
            </div>

            <Button type="button" variant="outline" size="sm" onClick={exportMarkdown} title="Export .md">
              <Download className="h-3.5 w-3.5" />
            </Button>

            <Button type="button" variant="brand" size="sm" onClick={copyShareLink}>
              {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{copiedLink ? "Link Copied!" : "Share E2E Link"}</span>
            </Button>
          </div>
        </div>

        {/* Formatting Toolbar */}
        {mode !== "preview" && (
          <div className="border-t border-white/[0.05] bg-[#0b0b0e]">
            <div className="max-w-7xl mx-auto px-3 sm:px-5 h-9 flex items-center justify-between gap-2 overflow-x-auto">
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => insertSnippet("# ", "", "Heading")} className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer" title="Heading 1"><Heading1 className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => insertSnippet("## ", "", "Section")} className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer" title="Heading 2"><Heading2 className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => insertSnippet("**", "**", "bold")} className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer" title="Bold"><Bold className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => insertSnippet("*", "*", "italic")} className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer" title="Italic"><Italic className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => insertSnippet("`", "`", "code")} className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer" title="Inline code"><Code className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => insertSnippet("> ", "", "Quote")} className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer" title="Blockquote"><Quote className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => insertSnippet("- [ ] ", "", "Task")} className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer" title="Checklist"><CheckSquare className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => insertSnippet("[", "](https://)", "link")} className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer" title="Link"><Link2 className="h-3.5 w-3.5" /></button>
              </div>
              <div className="flex items-center gap-3 font-mono text-[11px] text-zinc-500 shrink-0">
                <span className="inline-flex items-center gap-1 text-emerald-400/90">
                  <Lock className="h-3 w-3" />
                  AES-256-GCM
                </span>
                <span>{words} words</span>
                <span>{content.length} chars</span>
              </div>
            </div>
          </div>
        )}
      </header>

      {keyError && (
        <div className="max-w-3xl mx-auto mt-6 px-4 w-full">
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-300">
            {keyError}
          </div>
        </div>
      )}

      {/* Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto grid grid-cols-1 lg:grid-cols-2 min-h-[calc(100vh-6rem)]">
        {mode !== "preview" && (
          <div
            className={`flex flex-col border-white/[0.06] ${
              mode === "split" ? "lg:border-r" : "lg:col-span-2 max-w-4xl mx-auto w-full"
            }`}
          >
            <textarea
              ref={textareaRef}
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                scheduleSync(title, e.target.value);
              }}
              placeholder="# Start writing in Markdown...&#10;&#10;Everything you type is encrypted with AES-256-GCM in your browser before syncing."
              spellCheck
              className="flex-1 w-full min-h-[72vh] resize-none bg-transparent p-5 sm:p-8 font-mono text-sm text-zinc-200 leading-relaxed outline-none placeholder:text-zinc-600"
            />
          </div>
        )}

        {mode !== "write" && (
          <div
            className={`p-5 sm:p-8 overflow-y-auto ${
              mode === "preview" ? "lg:col-span-2 max-w-4xl mx-auto w-full" : ""
            }`}
          >
            {content.trim() ? (
              <article
                className="max-w-none"
                dangerouslySetInnerHTML={{ __html: htmlPreview }}
              />
            ) : (
              <p className="text-sm text-zinc-600 italic">
                Live Markdown preview appears here as you type...
              </p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
