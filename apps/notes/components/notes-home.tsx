"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FileText,
  Lock,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  Zap,
} from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";
import { generateDocId, generateKeyString } from "@/lib/crypto";

export interface RecentNoteEntry {
  id: string;
  key: string;
  title: string;
  updatedAt: number;
}

const RECENT_KEY = "rigby_notes_recent_v1";

export function loadRecentNotes(): RecentNoteEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRecentNote(entry: RecentNoteEntry) {
  if (typeof window === "undefined") return;
  const list = loadRecentNotes().filter((x) => x.id !== entry.id);
  list.unshift(entry);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 30)));
}

export function removeRecentNote(id: string) {
  if (typeof window === "undefined") return;
  const list = loadRecentNotes().filter((x) => x.id !== id);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}

interface AuthUser {
  username: string;
  name: string;
}

export function NotesHome() {
  const router = useRouter();
  const [recent, setRecent] = React.useState<RecentNoteEntry[]>([]);
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [creating, setCreating] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setRecent(loadRecentNotes());
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.authenticated && d.user) setUser(d.user);
      })
      .catch(() => {});
  }, []);

  const createNote = async (initialTitle?: string, initialContent?: string) => {
    setCreating(true);
    try {
      const id = generateDocId();
      const key = await generateKeyString();
      if (initialTitle || initialContent) {
        sessionStorage.setItem(
          `rigby_note_seed_${id}`,
          JSON.stringify({
            title: initialTitle || "Untitled note",
            content: initialContent || "",
          })
        );
      }
      saveRecentNote({
        id,
        key,
        title: initialTitle || "Untitled note",
        updatedAt: Date.now(),
      });
      router.push(`/d/${id}#k=${key}`);
    } finally {
      setCreating(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const title = file.name.replace(/\.(md|markdown|txt)$/i, "") || "Imported note";
    await createNote(title, text);
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-white/[0.08] bg-[#09090b]/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <RigbyLogo className="h-5 w-auto" />
            <span className="text-zinc-600">/</span>
            <span className="text-sm font-semibold text-white">Notes</span>
          </Link>

          <div className="flex items-center gap-2">
            <a
              href="https://rigby.lol"
              className="text-xs text-zinc-400 hover:text-white px-2.5 py-1.5 transition-colors hidden sm:inline"
            >
              rigby.lol
            </a>
            {user ? (
              <div className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#0c0c0f] px-2.5 py-1 text-xs">
                <span className="text-zinc-200 font-medium">{user.name}</span>
                <button
                  type="button"
                  onClick={logout}
                  className="text-zinc-500 hover:text-white cursor-pointer"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <Button asChild variant="outline" size="sm">
                <a href="/api/auth/rigby/start">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#FF5A1F]" />
                  <span>RigbyID</span>
                </a>
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-12 space-y-12">
        <section className="max-w-2xl space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#FF5A1F]/30 bg-[#FF5A1F]/10 px-3 py-1 font-mono text-[11px] text-[#FF5A1F]">
            <Lock className="h-3 w-3" />
            <span>AES-256-GCM · Zero-Knowledge URL-Fragment Keys</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight text-white leading-[1.08]">
            Encrypted collaborative Markdown docs.
          </h1>
          <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
            Write together in real time without trusting the server. Every note is encrypted in your
            browser with a 256-bit key stored only in the URL <code className="text-zinc-200">#fragment</code> — our
            server only relays and persists opaque ciphertext.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button
              type="button"
              variant="brand"
              size="lg"
              disabled={creating}
              onClick={() => createNote()}
            >
              <Plus className="h-4 w-4" />
              <span>{creating ? "Generating 256-bit key..." : "New Encrypted Note"}</span>
            </Button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,.txt"
              onChange={handleImportFile}
              className="hidden"
            />
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-4 w-4" />
              <span>Import Markdown</span>
            </Button>
          </div>
        </section>

        <section className="grid sm:grid-cols-3 gap-4">
          <Card>
            <CardContent className="p-5 space-y-2">
              <Lock className="h-4 w-4 text-[#FF5A1F]" />
              <h2 className="text-sm font-semibold text-white">True End-to-End Encryption</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                WebCrypto AES-256-GCM encrypts both the title and Markdown body locally before anything touches the network.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5 space-y-2">
              <Users className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-white">Live Multi-User Sync</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Share the encrypted URL and edit together over WebSockets with live presence indicators — no signup required.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5 space-y-2">
              <Zap className="h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-white">Clean Markdown &amp; Export</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Split live preview, tables, checklists, fenced code blocks, and one-click `.md` export with zero lock-in.
              </p>
            </CardContent>
          </Card>
        </section>

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Your Recent Notes (Local Browser)</h2>
            <span className="font-mono text-xs text-zinc-500">{recent.length} saved locally</span>
          </div>

          {recent.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-[#0c0c0f]/50 p-8 text-center space-y-2">
              <FileText className="h-6 w-6 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-400">No encrypted notes opened in this browser yet.</p>
              <p className="text-xs text-zinc-500">
                Click <strong className="text-zinc-300">New Encrypted Note</strong> above to create your first document.
              </p>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {recent.map((item) => (
                <div
                  key={item.id}
                  className="group rounded-xl border border-white/[0.08] bg-[#0c0c0f] hover:border-white/20 p-4 flex flex-col justify-between gap-3 transition-colors"
                >
                  <a
                    href={`/d/${item.id}#k=${item.key}`}
                    className="space-y-1 block min-w-0"
                  >
                    <div className="flex items-center gap-2">
                      <Lock className="h-3.5 w-3.5 text-[#FF5A1F] shrink-0" />
                      <h3 className="text-sm font-medium text-white truncate group-hover:text-[#FF5A1F] transition-colors">
                        {item.title || "Untitled note"}
                      </h3>
                    </div>
                    <p className="font-mono text-[11px] text-zinc-500 truncate">
                      /d/{item.id}
                    </p>
                  </a>

                  <div className="flex items-center justify-between pt-2 border-t border-white/[0.05] text-[11px] text-zinc-500">
                    <span>{new Date(item.updatedAt).toLocaleString()}</span>
                    <button
                      type="button"
                      onClick={() => {
                        removeRecentNote(item.id);
                        setRecent(loadRecentNotes());
                      }}
                      className="text-zinc-600 hover:text-red-400 transition-colors cursor-pointer"
                      title="Remove from local list"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
