"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  Flame,
  GitCompare,
  History,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  Shield,
  ShieldCheck,
  Trash2,
  Upload,
  WrapText,
} from "lucide-react";
import { Checkbox } from "@rigby/ui/components/checkbox";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";
import {
  decryptPaste,
  encryptPaste,
  type PasteMode,
  type PastePayload,
} from "@/lib/crypto";
import {
  detectLanguage,
  LANGUAGES,
  TOKEN_CLASSES,
  tokenizeLine,
} from "@/lib/highlight";
import { computeLineDiff } from "@/lib/diff";

type Lang = "en" | "ru";

interface RigbyUser {
  sub: string;
  username: string;
  name: string;
  email: string | null;
}

interface RecentPaste {
  id: string;
  url: string;
  title: string;
  language: string;
  mode: PasteMode;
  burnAfterRead: boolean;
  hasPassphrase: boolean;
  expiresAt: number | null;
  deleteToken: string;
  createdAt: number;
}

interface PasteMeta {
  id: string;
  needsConfirm?: boolean;
  iv?: string;
  ct?: string;
  salt?: string | null;
  hasPassphrase: boolean;
  burnAfterRead: boolean;
  views: number;
  maxViews: number;
  expiresAt: number | null;
  sizeBytes: number;
  createdAt: number;
  burnedNow?: boolean;
}

const RECENT_KEY = "rigby_paste_recent_v1";

const DICT: Record<Lang, Record<string, string>> = {
  en: {
    new_paste: "New Paste",
    recent: "Recent",
    code_mode: "Code / Text",
    diff_mode: "Diff",
    title_ph: "Untitled snippet (e.g. main.rs, nginx.conf)...",
    code_ph: "Paste code, logs, or text here — or drop a file...",
    before_ph: "Original text (before)...",
    after_ph: "Modified text (after)...",
    language: "Language",
    expiry: "Expires",
    views: "Views",
    passphrase_ph: "Optional extra passphrase",
    burn_label: "Burn after reading",
    encrypt_create: "Encrypt & Create Paste",
    encrypting: "Encrypting in browser...",
    zk_note: "AES-256-GCM in your browser. Key stays in the #hash and never leaves your device.",
    copy_link: "Copy Link",
    copied: "Copied",
    copy_raw: "Copy Raw",
    download: "Download",
    fork: "Fork",
    raw: "Raw",
    wrap: "Wrap",
    delete: "Delete",
    confirm_burn_title: "This paste will self-destruct",
    confirm_burn_desc:
      "Once revealed, the encrypted ciphertext is permanently deleted from the server.",
    confirm_limit_title: "View-limited encrypted paste",
    confirm_limit_desc: "Opening this paste consumes one of its remaining views.",
    reveal_btn: "Reveal & Decrypt",
    passphrase_title: "Passphrase required",
    passphrase_desc: "Enter the passphrase to derive the decryption key locally.",
    unlock_btn: "Decrypt Paste",
    wrong_key: "Failed to decrypt. Check the URL key or passphrase.",
    not_found: "This paste does not exist, has expired, or was already burned.",
    missing_key: "Missing decryption key in URL fragment (#...).",
    burned_banner: "Burned — this paste has now been permanently deleted from the server.",
    sign_in: "Sign in",
    sign_out: "Sign out",
    no_recent: "No local pastes yet.",
    drop_file: "Load file",
    lines: "lines",
    chars: "chars",
    compare_btn: "Diff with...",
  },
  ru: {
    new_paste: "Новая паста",
    recent: "Недавние",
    code_mode: "Код / Текст",
    diff_mode: "Diff",
    title_ph: "Без названия (напр. main.rs, nginx.conf)...",
    code_ph: "Вставьте код, логи или текст — или перетащите файл...",
    before_ph: "Исходный текст (до)...",
    after_ph: "Изменённый текст (после)...",
    language: "Язык",
    expiry: "Срок",
    views: "Просмотры",
    passphrase_ph: "Доп. пароль (необязательно)",
    burn_label: "Сжечь после прочтения",
    encrypt_create: "Зашифровать и создать",
    encrypting: "Шифруем в браузере...",
    zk_note: "AES-256-GCM в браузере. Ключ остаётся в #хеше URL и не попадает на сервер.",
    copy_link: "Ссылка",
    copied: "Скопировано",
    copy_raw: "Копировать",
    download: "Скачать",
    fork: "Форк",
    raw: "Raw",
    wrap: "Перенос",
    delete: "Удалить",
    confirm_burn_title: "Паста самоуничтожится",
    confirm_burn_desc:
      "После открытия зашифрованные данные будут навсегда удалены с сервера.",
    confirm_limit_title: "Паста с лимитом просмотров",
    confirm_limit_desc: "Открытие этой пасты использует один из оставшихся просмотров.",
    reveal_btn: "Открыть и расшифровать",
    passphrase_title: "Требуется пароль",
    passphrase_desc: "Введите пароль для локального расчёта ключа расшифровки.",
    unlock_btn: "Расшифровать",
    wrong_key: "Не удалось расшифровать. Проверьте ключ в URL или пароль.",
    not_found: "Паста не найдена, истекла или уже была сожжена.",
    missing_key: "В URL отсутствует ключ расшифровки (#...).",
    burned_banner: "Сожжено — эта паста навсегда удалена с сервера.",
    sign_in: "Войти",
    sign_out: "Выйти",
    no_recent: "Пока нет сохранённых паст.",
    drop_file: "Из файла",
    lines: "строк",
    chars: "симв.",
    compare_btn: "Сравнить...",
  },
};

const EXPIRY_OPTIONS = [
  { value: "10m", en: "10 minutes", ru: "10 минут" },
  { value: "1h", en: "1 hour", ru: "1 час" },
  { value: "24h", en: "24 hours", ru: "24 часа" },
  { value: "7d", en: "7 days", ru: "7 дней" },
  { value: "30d", en: "30 days", ru: "30 дней" },
  { value: "never", en: "Never", ru: "Бессрочно" },
];

const MAX_VIEW_OPTIONS = [
  { value: 0, en: "Unlimited", ru: "Без лимита" },
  { value: 1, en: "1 (Burn)", ru: "1 (Сжечь)" },
  { value: 5, en: "5 views", ru: "5 просм." },
  { value: 25, en: "25 views", ru: "25 просм." },
];

function loadRecent(): RecentPaste[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RecentPaste[];
    return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
  } catch {
    return [];
  }
}

function saveRecent(items: RecentPaste[]): void {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(items.slice(0, 40)));
  } catch {
    // ignore quota errors
  }
}

function formatExpiry(ts: number | null, lang: Lang): string {
  if (!ts) return lang === "ru" ? "Бессрочно" : "Never";
  const diff = ts - Date.now();
  if (diff <= 0) return lang === "ru" ? "Истекла" : "Expired";
  const mins = Math.round(diff / 60000);
  if (mins < 60) return lang === "ru" ? `${mins} мин` : `${mins}m left`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return lang === "ru" ? `${hrs} ч` : `${hrs}h left`;
  const days = Math.round(hrs / 24);
  return lang === "ru" ? `${days} дн` : `${days}d left`;
}

export function PasteClient({ pasteId }: { pasteId?: string }) {
  const router = useRouter();
  const [lang, setLang] = React.useState<Lang>("en");
  const [user, setUser] = React.useState<RigbyUser | null>(null);
  const [recent, setRecent] = React.useState<RecentPaste[]>([]);
  const [showRecent, setShowRecent] = React.useState(false);

  // Composer state
  const [mode, setMode] = React.useState<PasteMode>("code");
  const [title, setTitle] = React.useState("");
  const [language, setLanguage] = React.useState("auto");
  const [content, setContent] = React.useState("");
  const [beforeContent, setBeforeContent] = React.useState("");
  const [expiry, setExpiry] = React.useState("7d");
  const [maxViews, setMaxViews] = React.useState<number>(0);
  const [burnAfterRead, setBurnAfterRead] = React.useState(false);
  const [passphrase, setPassphrase] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [composerError, setComposerError] = React.useState<string | null>(null);

  // Viewer state
  const [meta, setMeta] = React.useState<PasteMeta | null>(null);
  const [payload, setPayload] = React.useState<PastePayload | null>(null);
  const [viewError, setViewError] = React.useState<string | null>(null);
  const [loadingView, setLoadingView] = React.useState(Boolean(pasteId));
  const [unlockPass, setUnlockPass] = React.useState("");
  const [unlockBusy, setUnlockBusy] = React.useState(false);
  const [wordWrap, setWordWrap] = React.useState(false);
  const [rawView, setRawView] = React.useState(false);
  const [selectedLine, setSelectedLine] = React.useState<number | null>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [burnedNow, setBurnedNow] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const t = DICT[lang];

  React.useEffect(() => {
    const saved = window.localStorage.getItem("rigby_lang");
    if (saved === "ru" || saved === "en") setLang(saved);
    setRecent(loadRecent());

    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "diff") setMode("diff");

    // Check fork payload from sessionStorage
    if (!pasteId) {
      const forkRaw = window.sessionStorage.getItem("rigby_paste_fork");
      if (forkRaw) {
        window.sessionStorage.removeItem("rigby_paste_fork");
        try {
          const forked = JSON.parse(forkRaw) as {
            title?: string;
            language?: string;
            mode?: PasteMode;
            content?: string;
            beforeContent?: string;
          };
          if (forked.title) setTitle(forked.title);
          if (forked.language) setLanguage(forked.language);
          if (forked.mode) setMode(forked.mode);
          if (forked.content) setContent(forked.content);
          if (forked.beforeContent) setBeforeContent(forked.beforeContent);
        } catch {
          // ignore
        }
      }
    }

    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d: { authenticated?: boolean; user?: RigbyUser | null }) => {
        if (d.authenticated && d.user) setUser(d.user);
      })
      .catch(() => {});
  }, [pasteId]);

  const toggleLang = () => {
    const next: Lang = lang === "en" ? "ru" : "en";
    setLang(next);
    window.localStorage.setItem("rigby_lang", next);
  };

  const getHashKey = (): string => {
    if (typeof window === "undefined") return "";
    const hash = window.location.hash.replace(/^#/, "");
    // Support #key or #key&L=12
    const [keyPart] = hash.split("&");
    return keyPart || "";
  };

  const tryDecryptBlob = React.useCallback(
    async (data: PasteMeta, pass: string) => {
      const keyStr = getHashKey();
      if (!keyStr) {
        setViewError(DICT[lang].missing_key);
        return;
      }
      if (!data.iv || !data.ct) return;
      try {
        const dec = await decryptPaste(
          { iv: data.iv, ct: data.ct, salt: data.salt ?? undefined },
          keyStr,
          pass
        );
        setPayload(dec);
        setViewError(null);
      } catch {
        setViewError(DICT[lang].wrong_key);
      }
    },
    [lang]
  );

  // Load paste when viewing /p/[id]
  React.useEffect(() => {
    if (!pasteId) {
      setLoadingView(false);
      return;
    }

    const hash = window.location.hash.replace(/^#/, "");
    const parts = hash.split("&");
    const linePart = parts.find((p) => p.startsWith("L="));
    if (linePart) {
      const num = parseInt(linePart.slice(2), 10);
      if (!Number.isNaN(num) && num > 0) setSelectedLine(num);
    }

    let cancelled = false;
    setLoadingView(true);
    setViewError(null);
    setPayload(null);

    fetch(`/api/pastes/${encodeURIComponent(pasteId)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error("NOT_FOUND");
        }
        return (await res.json()) as PasteMeta;
      })
      .then(async (data) => {
        if (cancelled) return;
        setMeta(data);
        if (!data.needsConfirm && data.iv && data.ct && !data.hasPassphrase) {
          await tryDecryptBlob(data, "");
        }
      })
      .catch(() => {
        if (!cancelled) setViewError(DICT[lang].not_found);
      })
      .finally(() => {
        if (!cancelled) setLoadingView(false);
      });

    return () => {
      cancelled = true;
    };
  }, [pasteId, lang, tryDecryptBlob]);

  const handleRevealConfirm = async () => {
    if (!pasteId) return;
    setUnlockBusy(true);
    setViewError(null);
    try {
      const res = await fetch(`/api/pastes/${encodeURIComponent(pasteId)}`, {
        method: "POST",
        cache: "no-store",
      });
      if (!res.ok) {
        setViewError(t.not_found);
        return;
      }
      const data = (await res.json()) as PasteMeta;
      setMeta(data);
      if (data.burnedNow) setBurnedNow(true);
      if (!data.hasPassphrase) {
        await tryDecryptBlob(data, "");
      }
    } catch {
      setViewError(t.not_found);
    } finally {
      setUnlockBusy(false);
    }
  };

  const handlePassphraseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meta) return;
    setUnlockBusy(true);
    setViewError(null);
    try {
      await tryDecryptBlob(meta, unlockPass);
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "code" && !content.trim()) return;
    if (mode === "diff" && !beforeContent.trim() && !content.trim()) return;

    setSubmitting(true);
    setComposerError(null);
    try {
      const resolvedLang =
        mode === "diff"
          ? "diff"
          : language === "auto"
            ? detectLanguage(content, title)
            : language;

      const data: PastePayload = {
        v: 1,
        title: title.trim() || (mode === "diff" ? "Untitled diff" : "Untitled paste"),
        language: resolvedLang,
        mode,
        content,
        beforeContent: mode === "diff" ? beforeContent : undefined,
        createdAt: Date.now(),
        author: user?.username,
      };

      const { keyStr, encrypted } = await encryptPaste(data, passphrase);

      const res = await fetch("/api/pastes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          iv: encrypted.iv,
          ct: encrypted.ct,
          salt: encrypted.salt,
          hasPassphrase: Boolean(passphrase),
          burnAfterRead,
          maxViews: burnAfterRead ? 1 : maxViews,
          expiry,
        }),
      });

      const out = (await res.json()) as {
        id?: string;
        deleteToken?: string;
        expiresAt?: number | null;
        error?: string;
      };
      if (!res.ok || !out.id || !out.deleteToken) {
        setComposerError(out.error || "Failed to save paste");
        return;
      }

      const pasteUrl = `${window.location.origin}/p/${out.id}#${keyStr}`;
      const entry: RecentPaste = {
        id: out.id,
        url: pasteUrl,
        title: data.title,
        language: resolvedLang,
        mode,
        burnAfterRead,
        hasPassphrase: Boolean(passphrase),
        expiresAt: out.expiresAt ?? null,
        deleteToken: out.deleteToken,
        createdAt: Date.now(),
      };
      const updated = [entry, ...recent.filter((r) => r.id !== out.id)];
      setRecent(updated);
      saveRecent(updated);

      // Auto-copy link for instant sharing
      try {
        await navigator.clipboard.writeText(pasteUrl);
      } catch {
        // ignore clipboard denial
      }

      router.push(`/p/${out.id}#${keyStr}`);
    } catch {
      setComposerError("Encryption or upload failed");
    } finally {
      setSubmitting(false);
    }
  };

  const copyText = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(tag);
      window.setTimeout(() => setCopiedId((c) => (c === tag ? null : c)), 1400);
    } catch {
      // ignore
    }
  };

  const handleDownload = () => {
    if (!payload) return;
    const langOpt = LANGUAGES.find((l) => l.id === payload.language);
    const ext = langOpt?.ext || "txt";
    const safeName = payload.title.replace(/[^a-zA-Z0-9._-]/g, "_");
    const filename = safeName.includes(".") ? safeName : `${safeName || "paste"}.${ext}`;
    const blob = new Blob([payload.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFork = (asDiff = false) => {
    if (!payload) return;
    window.sessionStorage.setItem(
      "rigby_paste_fork",
      JSON.stringify({
        title: asDiff ? `${payload.title} (diff)` : payload.title,
        language: payload.language,
        mode: asDiff ? "diff" : payload.mode,
        content: payload.content,
        beforeContent: asDiff ? payload.content : payload.beforeContent,
      })
    );
    router.push(asDiff ? "/?mode=diff" : "/");
  };

  const handleDeleteCurrent = async (id: string) => {
    const rec = recent.find((r) => r.id === id);
    await fetch(`/api/pastes/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: rec?.deleteToken ? { "x-delete-token": rec.deleteToken } : {},
    }).catch(() => {});
    const next = recent.filter((r) => r.id !== id);
    setRecent(next);
    saveRecent(next);
    if (pasteId === id) {
      router.push("/");
    }
  };

  const handleFilePick = async (file: File | null) => {
    if (!file) return;
    if (file.size > 900_000) {
      setComposerError("File exceeds 900 KB text limit");
      return;
    }
    const text = await file.text();
    setContent(text);
    if (!title.trim()) setTitle(file.name);
    if (language === "auto") {
      setLanguage(detectLanguage(text, file.name));
    }
  };

  const handleTextareaKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    val: string,
    setter: (v: string) => void
  ) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = val.slice(0, start) + "  " + val.slice(end);
      setter(next);
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 2;
      });
    }
  };

  const handleSignOut = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
  };

  const currentLocalRec = pasteId ? recent.find((r) => r.id === pasteId) : undefined;
  const effectiveLang =
    payload?.language || (language === "auto" ? detectLanguage(content, title) : language);

  const renderedLines = React.useMemo(() => {
    if (!payload || payload.mode !== "code") return [];
    return payload.content.replace(/\r\n/g, "\n").split("\n");
  }, [payload]);

  const diffResult = React.useMemo(() => {
    if (!payload || payload.mode !== "diff") return null;
    return computeLineDiff(payload.beforeContent || "", payload.content || "");
  }, [payload]);

  return (
    <div className="min-h-screen flex flex-col bg-[#09090b] text-zinc-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#09090b]/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <a
              href="https://rigby.lol"
              className="flex items-center gap-2 hover:opacity-90 transition-opacity shrink-0"
            >
              <RigbyLogo className="h-5 w-auto" />
            </a>
            <span className="text-zinc-600">/</span>
            <Link
              href="/"
              className="font-semibold text-sm tracking-tight text-zinc-100 hover:text-[#FF5A1F] transition-colors flex items-center gap-1.5"
            >
              <FileCode2 className="w-4 h-4 text-[#FF5A1F]" />
              <span>Paste</span>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            {pasteId && (
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#FF5A1F] text-white hover:bg-[#e84f17] transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.new_paste}</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setShowRecent((s) => !s)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                showRecent
                  ? "border-[#FF5A1F]/60 bg-[#FF5A1F]/10 text-[#FF7A45]"
                  : "border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.06]"
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.recent}</span>
              {recent.length > 0 && (
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-white/[0.08] text-zinc-300">
                  {recent.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={toggleLang}
              className="px-2 py-1.5 rounded-lg text-xs font-mono border border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.06]"
            >
              {lang.toUpperCase()}
            </button>

            {user ? (
              <div className="flex items-center gap-1.5 pl-1">
                <span className="hidden md:inline text-xs text-zinc-400 font-mono">
                  @{user.username}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  title={t.sign_out}
                  className="p-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <a
                href="/api/auth/rigby/start"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-white/[0.08] bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07]"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#FF5A1F]" />
                <span className="hidden sm:inline">RigbyID</span>
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Main */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 flex flex-col lg:flex-row gap-6">
        <div className="flex-1 min-w-0">
          {!pasteId ? (
            /* ================= COMPOSER ================= */
            <form onSubmit={handleCreate} className="space-y-4">
              {/* Top bar: Mode + Title + Load file */}
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="inline-flex rounded-lg border border-white/[0.08] bg-white/[0.02] p-0.5 shrink-0 self-start">
                  <button
                    type="button"
                    onClick={() => setMode("code")}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      mode === "code"
                        ? "bg-[#FF5A1F] text-white"
                        : "text-zinc-400 hover:text-zinc-100"
                    }`}
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    {t.code_mode}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("diff")}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      mode === "diff"
                        ? "bg-[#FF5A1F] text-white"
                        : "text-zinc-400 hover:text-zinc-100"
                    }`}
                  >
                    <GitCompare className="w-3.5 h-3.5" />
                    {t.diff_mode}
                  </button>
                </div>

                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t.title_ph}
                  maxLength={140}
                  className="flex-1 px-3 py-2 rounded-lg border border-white/[0.08] bg-[#111114] text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#FF5A1F]/60"
                />

                {mode === "code" && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="hidden"
                      onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-white/[0.08] bg-white/[0.03] text-xs font-medium text-zinc-300 hover:bg-white/[0.06] shrink-0"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {t.drop_file}
                    </button>
                  </>
                )}
              </div>

              {/* Editor */}
              {mode === "code" ? (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) handleFilePick(f);
                  }}
                  className="rounded-xl border border-white/[0.08] bg-[#0e0e11] overflow-hidden focus-within:border-[#FF5A1F]/50 transition-colors"
                >
                  <textarea
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    onKeyDown={(e) => handleTextareaKeyDown(e, content, setContent)}
                    placeholder={t.code_ph}
                    spellCheck={false}
                    rows={18}
                    className="w-full p-4 bg-transparent font-mono text-[13px] leading-6 text-zinc-100 placeholder:text-zinc-600 focus:outline-none resize-y min-h-[360px]"
                  />
                  <div className="px-4 py-2 border-t border-white/[0.06] bg-white/[0.015] flex items-center justify-between text-[11px] font-mono text-zinc-500">
                    <span>
                      {content ? content.split("\n").length : 0} {t.lines} · {content.length}{" "}
                      {t.chars}
                    </span>
                    <span>
                      {language === "auto"
                        ? `auto → ${detectLanguage(content, title)}`
                        : language}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-white/[0.08] bg-[#0e0e11] overflow-hidden focus-within:border-rose-500/40">
                    <div className="px-3 py-1.5 border-b border-white/[0.06] text-[11px] font-mono text-rose-300/90 bg-rose-500/[0.05]">
                      --- Before
                    </div>
                    <textarea
                      value={beforeContent}
                      onChange={(e) => setBeforeContent(e.target.value)}
                      onKeyDown={(e) => handleTextareaKeyDown(e, beforeContent, setBeforeContent)}
                      placeholder={t.before_ph}
                      spellCheck={false}
                      rows={16}
                      className="w-full p-3.5 bg-transparent font-mono text-[13px] leading-6 text-zinc-100 placeholder:text-zinc-600 focus:outline-none resize-y min-h-[320px]"
                    />
                  </div>
                  <div className="rounded-xl border border-white/[0.08] bg-[#0e0e11] overflow-hidden focus-within:border-emerald-500/40">
                    <div className="px-3 py-1.5 border-b border-white/[0.06] text-[11px] font-mono text-emerald-300/90 bg-emerald-500/[0.05]">
                      +++ After
                    </div>
                    <textarea
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      onKeyDown={(e) => handleTextareaKeyDown(e, content, setContent)}
                      placeholder={t.after_ph}
                      spellCheck={false}
                      rows={16}
                      className="w-full p-3.5 bg-transparent font-mono text-[13px] leading-6 text-zinc-100 placeholder:text-zinc-600 focus:outline-none resize-y min-h-[320px]"
                    />
                  </div>
                </div>
              )}

              {/* Controls Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 rounded-xl border border-white/[0.08] bg-[#111114]">
                {mode === "code" && (
                  <label className="space-y-1.5">
                    <span className="text-[11px] uppercase tracking-wider text-zinc-500 font-medium">
                      {t.language}
                    </span>
                    <select
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs text-zinc-100 focus:outline-none focus:border-[#FF5A1F]/60"
                    >
                      {LANGUAGES.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="space-y-1.5">
                  <span className="text-[11px] uppercase tracking-wider text-zinc-500 font-medium">
                    {t.expiry}
                  </span>
                  <select
                    value={expiry}
                    onChange={(e) => setExpiry(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs text-zinc-100 focus:outline-none focus:border-[#FF5A1F]/60"
                  >
                    {EXPIRY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o[lang]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="text-[11px] uppercase tracking-wider text-zinc-500 font-medium">
                    {t.views}
                  </span>
                  <select
                    value={burnAfterRead ? 1 : maxViews}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setMaxViews(v);
                      setBurnAfterRead(v === 1);
                    }}
                    className="w-full px-2.5 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs text-zinc-100 focus:outline-none focus:border-[#FF5A1F]/60"
                  >
                    {MAX_VIEW_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o[lang]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="text-[11px] uppercase tracking-wider text-zinc-500 font-medium flex items-center gap-1">
                    <KeyRound className="w-3 h-3" />
                    Passphrase
                  </span>
                  <input
                    type="password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder={t.passphrase_ph}
                    className="w-full px-2.5 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#FF5A1F]/60"
                  />
                </label>
              </div>

              {composerError && (
                <div className="px-4 py-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-300">
                  {composerError}
                </div>
              )}

              {/* Footer Submit */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <Shield className="w-4 h-4 text-[#FF5A1F] shrink-0" />
                  <span>{t.zk_note}</span>
                </div>

                <div className="flex items-center gap-3 self-end sm:self-auto">
                  <label
                    htmlFor="paste-burn-toggle"
                    className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none"
                  >
                    <Checkbox
                      id="paste-burn-toggle"
                      checked={burnAfterRead}
                      onCheckedChange={(v) => {
                        const on = v === true;
                        setBurnAfterRead(on);
                        if (on) setMaxViews(1);
                        else if (maxViews === 1) setMaxViews(0);
                      }}
                    />
                    <Flame className="w-3.5 h-3.5 text-amber-400" />
                    <span>{t.burn_label}</span>
                  </label>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#FF5A1F] hover:bg-[#e84f17] disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    {submitting ? t.encrypting : t.encrypt_create}
                  </button>
                </div>
              </div>
            </form>
          ) : loadingView ? (
            <div className="p-12 text-center text-sm text-zinc-400 font-mono">
              Decrypting...
            </div>
          ) : viewError && !meta?.hasPassphrase ? (
            <div className="max-w-lg mx-auto my-12 p-6 rounded-2xl border border-white/[0.08] bg-[#111114] text-center space-y-4">
              <div className="w-11 h-11 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center mx-auto">
                <Flame className="w-5 h-5 text-rose-400" />
              </div>
              <p className="text-sm text-zinc-300">{viewError}</p>
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FF5A1F] text-white text-xs font-semibold hover:bg-[#e84f17]"
              >
                <Plus className="w-3.5 h-3.5" />
                {t.new_paste}
              </Link>
            </div>
          ) : meta?.needsConfirm && !meta.ct ? (
            /* ================= BOT-SAFE BURN / VIEW-LIMIT CONFIRMATION ================= */
            <div className="max-w-lg mx-auto my-12 p-6 rounded-2xl border border-amber-500/25 bg-[#111114] text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center mx-auto">
                <Flame className="w-6 h-6 text-amber-400" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-lg font-semibold text-zinc-100">
                  {meta.burnAfterRead ? t.confirm_burn_title : t.confirm_limit_title}
                </h1>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  {meta.burnAfterRead ? t.confirm_burn_desc : t.confirm_limit_desc}
                </p>
              </div>
              <div className="text-[11px] font-mono text-zinc-500">
                {meta.maxViews > 0 && `Views: ${meta.views} / ${meta.maxViews} · `}
                {formatExpiry(meta.expiresAt, lang)}
              </div>
              <button
                type="button"
                onClick={handleRevealConfirm}
                disabled={unlockBusy}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#FF5A1F] hover:bg-[#e84f17] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                {t.reveal_btn}
              </button>
            </div>
          ) : meta?.hasPassphrase && !payload ? (
            /* ================= PASSPHRASE PROMPT ================= */
            <form
              onSubmit={handlePassphraseSubmit}
              className="max-w-md mx-auto my-12 p-6 rounded-2xl border border-white/[0.08] bg-[#111114] space-y-4"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#FF5A1F]/10 border border-[#FF5A1F]/25 flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5 text-[#FF5A1F]" />
                </div>
                <div>
                  <h1 className="text-base font-semibold text-zinc-100">{t.passphrase_title}</h1>
                  <p className="text-xs text-zinc-400">{t.passphrase_desc}</p>
                </div>
              </div>
              <input
                type="password"
                value={unlockPass}
                onChange={(e) => setUnlockPass(e.target.value)}
                placeholder="Passphrase..."
                autoFocus
                className="w-full px-3 py-2.5 rounded-lg border border-white/[0.1] bg-[#09090b] text-sm text-zinc-100 focus:outline-none focus:border-[#FF5A1F]/60"
              />
              {viewError && <p className="text-xs text-rose-400">{viewError}</p>}
              <button
                type="submit"
                disabled={unlockBusy}
                className="w-full py-2.5 rounded-lg bg-[#FF5A1F] hover:bg-[#e84f17] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {t.unlock_btn}
              </button>
            </form>
          ) : payload ? (
            /* ================= DECRYPTED PASTE VIEWER ================= */
            <div className="space-y-4">
              {burnedNow && (
                <div className="px-4 py-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200 flex items-center gap-2">
                  <Flame className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{t.burned_banner}</span>
                </div>
              )}

              {/* Metadata & Action Bar */}
              <div className="p-4 rounded-xl border border-white/[0.08] bg-[#111114] flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-base font-semibold text-zinc-100 truncate">
                      {payload.title}
                    </h1>
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-white/[0.06] text-zinc-300 border border-white/[0.08]">
                      {payload.mode === "diff" ? "diff" : effectiveLang}
                    </span>
                    {diffResult && (
                      <span className="text-[11px] font-mono flex items-center gap-1.5">
                        <span className="text-emerald-400">+{diffResult.additions}</span>
                        <span className="text-rose-400">-{diffResult.deletions}</span>
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-zinc-500 flex items-center gap-3 flex-wrap">
                    <span className="inline-flex items-center gap-1 text-emerald-400/90">
                      <Lock className="w-3 h-3" /> E2E AES-256-GCM
                    </span>
                    {meta && <span>{formatExpiry(meta.expiresAt, lang)}</span>}
                    {meta && (
                      <span>
                        {meta.views}
                        {meta.maxViews > 0 ? `/${meta.maxViews}` : ""} views
                      </span>
                    )}
                    {payload.author && <span>by @{payload.author}</span>}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => copyText(window.location.href, "link")}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#FF5A1F] text-white hover:bg-[#e84f17] cursor-pointer"
                  >
                    {copiedId === "link" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedId === "link" ? t.copied : t.copy_link}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(payload.content, "raw")}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-white/[0.08] bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07] cursor-pointer"
                  >
                    {copiedId === "raw" ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {t.copy_raw}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-white/[0.08] bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t.download}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFork(false)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-white/[0.08] bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07] cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t.fork}</span>
                  </button>
                  {payload.mode === "code" && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleFork(true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-white/[0.08] bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07] cursor-pointer"
                      >
                        <GitCompare className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{t.compare_btn}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setWordWrap((w) => !w)}
                        title={t.wrap}
                        className={`p-1.5 rounded-lg border text-xs cursor-pointer ${
                          wordWrap
                            ? "border-[#FF5A1F]/50 bg-[#FF5A1F]/10 text-[#FF7A45]"
                            : "border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.07]"
                        }`}
                      >
                        <WrapText className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRawView((r) => !r)}
                        className={`px-2 py-1.5 rounded-lg border text-xs font-mono cursor-pointer ${
                          rawView
                            ? "border-[#FF5A1F]/50 bg-[#FF5A1F]/10 text-[#FF7A45]"
                            : "border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.07]"
                        }`}
                      >
                        {t.raw}
                      </button>
                    </>
                  )}
                  {currentLocalRec && !burnedNow && (
                    <button
                      type="button"
                      onClick={() => handleDeleteCurrent(currentLocalRec.id)}
                      title={t.delete}
                      className="p-1.5 rounded-lg border border-rose-500/25 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Code or Diff Display */}
              {payload.mode === "diff" && diffResult ? (
                <div className="rounded-xl border border-white/[0.08] bg-[#0d0d10] overflow-x-auto font-mono text-[13px] leading-6">
                  <table className="w-full border-collapse">
                    <tbody>
                      {diffResult.lines.map((dl, idx) => (
                        <tr
                          key={idx}
                          className={
                            dl.type === "add"
                              ? "bg-emerald-500/[0.11]"
                              : dl.type === "del"
                                ? "bg-rose-500/[0.11]"
                                : ""
                          }
                        >
                          <td className="select-none text-right px-2.5 text-zinc-600 w-10 border-r border-white/[0.05] align-top text-[11px]">
                            {dl.oldLine ?? ""}
                          </td>
                          <td className="select-none text-right px-2.5 text-zinc-600 w-10 border-r border-white/[0.05] align-top text-[11px]">
                            {dl.newLine ?? ""}
                          </td>
                          <td
                            className={`select-none px-2 w-5 align-top font-bold ${
                              dl.type === "add"
                                ? "text-emerald-400"
                                : dl.type === "del"
                                  ? "text-rose-400"
                                  : "text-zinc-600"
                            }`}
                          >
                            {dl.type === "add" ? "+" : dl.type === "del" ? "-" : " "}
                          </td>
                          <td
                            className={`pr-4 whitespace-pre ${
                              dl.type === "add"
                                ? "text-emerald-200"
                                : dl.type === "del"
                                  ? "text-rose-200"
                                  : "text-zinc-300"
                            }`}
                          >
                            {dl.text || " "}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : rawView ? (
                <pre className="p-4 rounded-xl border border-white/[0.08] bg-[#0d0d10] font-mono text-[13px] leading-6 text-zinc-200 overflow-x-auto whitespace-pre-wrap break-words">
                  {payload.content}
                </pre>
              ) : (
                <div className="rounded-xl border border-white/[0.08] bg-[#0d0d10] overflow-x-auto font-mono text-[13px] leading-6">
                  <table className="w-full border-collapse">
                    <tbody>
                      {renderedLines.map((line, idx) => {
                        const lineNo = idx + 1;
                        const active = selectedLine === lineNo;
                        const toks = tokenizeLine(line, effectiveLang);
                        return (
                          <tr
                            key={lineNo}
                            id={`L${lineNo}`}
                            className={active ? "bg-[#FF5A1F]/15" : "hover:bg-white/[0.02]"}
                          >
                            <td
                              onClick={() => {
                                setSelectedLine(active ? null : lineNo);
                                const keyStr = getHashKey();
                                if (keyStr) {
                                  window.history.replaceState(
                                    null,
                                    "",
                                    active ? `#${keyStr}` : `#${keyStr}&L=${lineNo}`
                                  );
                                }
                              }}
                              className="select-none cursor-pointer text-right px-3 text-zinc-600 hover:text-zinc-300 w-12 border-r border-white/[0.05] align-top text-[11px]"
                            >
                              {lineNo}
                            </td>
                            <td
                              className={`px-4 ${
                                wordWrap ? "whitespace-pre-wrap break-all" : "whitespace-pre"
                              }`}
                            >
                              {toks.length === 0 || (toks.length === 1 && toks[0].text === "")
                                ? " "
                                : toks.map((tk, ti) => (
                                    <span key={ti} className={TOKEN_CLASSES[tk.type]}>
                                      {tk.text}
                                    </span>
                                  ))}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Recent Pastes Drawer / Panel */}
        {showRecent && (
          <aside className="w-full lg:w-72 shrink-0 rounded-xl border border-white/[0.08] bg-[#111114] p-4 h-fit space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                {t.recent}
              </h2>
              <span className="text-[11px] font-mono text-zinc-600">local</span>
            </div>
            {recent.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 text-center">{t.no_recent}</p>
            ) : (
              <div className="space-y-2 max-h-[65vh] overflow-y-auto pr-1">
                {recent.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-lg border border-white/[0.06] bg-[#09090b] hover:border-white/[0.14] transition-colors space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <a
                        href={item.url}
                        className="text-xs font-medium text-zinc-100 hover:text-[#FF5A1F] truncate"
                      >
                        {item.title}
                      </a>
                      <button
                        type="button"
                        onClick={() => handleDeleteCurrent(item.id)}
                        className="text-zinc-600 hover:text-rose-400 shrink-0 cursor-pointer"
                        title={t.delete}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                      <span className="flex items-center gap-1">
                        {item.mode === "diff" ? "diff" : item.language}
                        {item.burnAfterRead && <Flame className="w-3 h-3 text-amber-400" />}
                        {item.hasPassphrase && <KeyRound className="w-3 h-3 text-[#FF5A1F]" />}
                      </span>
                      <span>{formatExpiry(item.expiresAt, lang)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}
      </main>
    </div>
  );
}
