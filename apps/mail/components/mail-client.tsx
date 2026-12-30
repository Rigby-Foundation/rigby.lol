"use client";

import * as React from "react";
import { Check, Copy, LogOut, Mail, Pause, Play, Shield, Shuffle, Trash2 } from "lucide-react";
import { Badge } from "@rigby/ui/components/badge";
import { Button } from "@rigby/ui/components/button";
import { Card, CardContent } from "@rigby/ui/components/card";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";
import { RigbyHeader, RigbyMiniFooter } from "@rigby/ui/components/site-shell";

type Lang = "en" | "ru";

const DICT: Record<Lang, Record<string, string>> = {
  en: {
    logout: "Sign out",
    hero_title: "Private @rigby.lol email aliases.",
    hero_sub:
      "Generate forwarding aliases that route straight to your real inbox. Pause or burn any alias in one click if a site leaks your address.",
    label_email: "Your real inbox email",
    btn_send_code: "Send login code",
    label_code: "6-digit code",
    btn_back: "Change email",
    btn_verify: "Verify & Sign In",
    g1_title: "Zero mail storage",
    g1_desc:
      "Incoming messages are forwarded straight through Postfix with DKIM and Rspamd filtering. Nothing is archived.",
    g2_title: "Burned aliases stay retired",
    g2_desc:
      "Deleted aliases can never be claimed by someone else, preventing account takeover via recycled addresses.",
    g3_title: "One-click kill switch",
    g3_desc:
      "Pause forwarding instantly when an alias starts getting spam without changing your real email.",
    dash_title: "Your aliases",
    forwarding_to: "Forwarding to:",
    label_custom: "Custom prefix (optional)",
    ph_custom: "random if blank",
    label_note: "Note (optional)",
    ph_note: "e.g. Steam, Shopping, Newsletter",
    btn_random: "Random alias",
    btn_create: "Create alias",
    empty: "No aliases yet. Create your first @rigby.lol alias above.",
    active: "Active",
    paused: "Paused",
    copy: "Copy",
    copied: "Copied",
    pause: "Pause",
    resume: "Resume",
    del: "Delete",
  },
  ru: {
    logout: "Выйти",
    hero_title: "Приватные алиасы @rigby.lol.",
    hero_sub:
      "Создавайте адреса-пересыльщики на вашу основную почту. Отключайте или удаляйте любой алиас в один клик, если сайт слил адрес.",
    label_email: "Ваша основная почта",
    btn_send_code: "Отправить код",
    label_code: "6-значный код",
    btn_back: "Изменить почту",
    btn_verify: "Подтвердить и войти",
    g1_title: "Без хранения писем",
    g1_desc:
      "Входящие письма пересылаются напрямую через Postfix с DKIM и Rspamd. Почта нигде не архивируется.",
    g2_title: "Удалённые алиасы не переиспользуются",
    g2_desc:
      "Удалённый адрес навсегда закрепляется за архивом и не может быть занят кем-то другим.",
    g3_title: "Мгновенная пауза",
    g3_desc:
      "Приостановите пересылку одним кликом, если на алиас пошёл спам, не меняя основную почту.",
    dash_title: "Ваши алиасы",
    forwarding_to: "Пересылка на:",
    label_custom: "Свой префикс (необязательно)",
    ph_custom: "случайный, если пусто",
    label_note: "Заметка (необязательно)",
    ph_note: "например, Steam, Магазины, Рассылки",
    btn_random: "Случайный алиас",
    btn_create: "Создать алиас",
    empty: "У вас пока нет алиасов. Создайте первый выше.",
    active: "Активен",
    paused: "На паузе",
    copy: "Копировать",
    copied: "Скопировано",
    pause: "Пауза",
    resume: "Включить",
    del: "Удалить",
  },
};

interface AliasItem {
  id: number;
  local_part: string;
  address: string;
  note: string;
  enabled: number;
  created_at: number;
}

export function MailClient() {
  const [lang, setLang] = React.useState<Lang>("en");
  const [loading, setLoading] = React.useState(true);
  const [authedEmail, setAuthedEmail] = React.useState<string | null>(null);
  const [domain, setDomain] = React.useState("rigby.lol");

  // Login state
  const [emailInput, setEmailInput] = React.useState("");
  const [pendingEmail, setPendingEmail] = React.useState("");
  const [codeInput, setCodeInput] = React.useState("");
  const [step, setStep] = React.useState<"email" | "code">("email");
  const [authMsg, setAuthMsg] = React.useState("");
  const [codeError, setCodeError] = React.useState("");
  const [authBusy, setAuthBusy] = React.useState(false);

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get("rigby_err");
    if (err === "no_email") {
      setCodeError(
        "Your RigbyID doesn't have an external inbox email set yet. Add one at id.rigby.lol or sign in with a 6-digit code below."
      );
    } else if (err && err !== "canceled") {
      setCodeError(`RigbyID sign-in error: ${err}`);
    }
  }, []);

  // Dashboard state
  const [aliases, setAliases] = React.useState<AliasItem[]>([]);
  const [limit, setLimit] = React.useState(25);
  const [customLocal, setCustomLocal] = React.useState("");
  const [note, setNote] = React.useState("");
  const [createError, setCreateError] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [copiedId, setCopiedId] = React.useState<number | null>(null);

  React.useEffect(() => {
    const saved = window.localStorage.getItem("rigby_lang");
    if (saved === "ru" || saved === "en") {
      setLang(saved);
      document.documentElement.lang = saved;
    }
  }, []);

  const toggleLang = () => {
    const next: Lang = lang === "en" ? "ru" : "en";
    setLang(next);
    document.documentElement.lang = next;
    window.localStorage.setItem("rigby_lang", next);
  };

  const t = DICT[lang];

  const loadAliases = React.useCallback(async () => {
    const res = await fetch("/api/aliases");
    if (!res.ok) return;
    const data = await res.json();
    setAliases(data.aliases || []);
    setLimit(data.limit || 25);
  }, []);

  const refreshSession = React.useCallback(async () => {
    try {
      const res = await fetch("/api/me");
      const data = await res.json();
      if (data.domain) setDomain(data.domain);
      if (data.authenticated && data.email) {
        setAuthedEmail(data.email);
        await loadAliases();
      } else {
        setAuthedEmail(null);
        setAliases([]);
      }
    } finally {
      setLoading(false);
    }
  }, [loadAliases]);

  React.useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = emailInput.trim();
    if (!email) return;
    setAuthBusy(true);
    setAuthMsg(lang === "ru" ? "Отправляем код..." : "Sending code...");
    try {
      const res = await fetch("/api/auth/request-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send code");
      setPendingEmail(email);
      setStep("code");
      setCodeInput("");
      setCodeError("");
      setAuthMsg("");
    } catch (err) {
      setAuthMsg(err instanceof Error ? err.message : "Failed to send code");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setCodeError("");
    setAuthBusy(true);
    try {
      const res = await fetch("/api/auth/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: pendingEmail, code: codeInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Verification failed");
      await refreshSession();
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setStep("email");
    setPendingEmail("");
    setCodeInput("");
    await refreshSession();
  };

  const handleCreateAlias = async (forceRandom: boolean) => {
    setCreateError("");
    setCreating(true);
    try {
      const res = await fetch("/api/aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customLocal: forceRandom ? "" : customLocal.trim(),
          note: note.trim(),
          style: "words",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create alias");
      setCustomLocal("");
      setNote("");
      await loadAliases();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Failed to create alias");
    } finally {
      setCreating(false);
    }
  };

  const handleToggleAlias = async (alias: AliasItem) => {
    await fetch(`/api/aliases/${alias.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !alias.enabled }),
    });
    await loadAliases();
  };

  const handleDeleteAlias = async (alias: AliasItem) => {
    const ok = window.confirm(
      lang === "ru"
        ? `Удалить ${alias.address}? Этот адрес больше нельзя будет восстановить.`
        : `Delete ${alias.address}? This alias will be permanently retired.`
    );
    if (!ok) return;
    await fetch(`/api/aliases/${alias.id}`, { method: "DELETE" });
    await loadAliases();
  };

  const handleCopyAlias = async (alias: AliasItem) => {
    try {
      await navigator.clipboard.writeText(alias.address);
      setCopiedId(alias.id);
      window.setTimeout(() => setCopiedId((c) => (c === alias.id ? null : c)), 1200);
    } catch {
      // ignore
    }
  };

  return (
    <div className="min-h-svh flex flex-col bg-[#09090b] text-white">
      <RigbyHeader
        productName="Mail"
        rightSlot={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={toggleLang}
              aria-label="Switch language"
              className="font-mono text-xs px-2.5 h-8"
            >
              {lang === "en" ? "RU" : "EN"}
            </Button>
            {authedEmail && (
              <Button type="button" variant="outline" size="sm" onClick={handleLogout} className="h-8 text-xs">
                <LogOut className="h-3.5 w-3.5" />
                <span>{t.logout}</span>
              </Button>
            )}
            <Button asChild variant="ghost" size="sm" className="h-8 text-xs">
              <a href="https://rigby.lol">rigby.lol</a>
            </Button>
          </>
        }
      />

      <main className="flex-1 mx-auto w-full max-w-4xl px-5 sm:px-6 py-10 sm:py-14">
        {loading ? (
          <div className="font-mono text-sm text-zinc-500">Loading...</div>
        ) : !authedEmail ? (
          <>
            <div className="mb-8">
              <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-white">
                {t.hero_title}
              </h1>
              <p className="mt-2.5 max-w-2xl text-sm sm:text-base text-zinc-400 leading-relaxed">
                {t.hero_sub}
              </p>
            </div>

            <Card className="max-w-lg">
              <CardContent className="space-y-4">
                {step === "email" && (
                  <>
                    <Button asChild variant="brand" className="w-full">
                      <a href="/api/auth/rigby/start">
                        <Shield className="h-4 w-4" />
                        <span>
                          {lang === "ru" ? "Войти через RigbyID" : "Continue with RigbyID"}
                        </span>
                      </a>
                    </Button>
                    <div className="relative flex items-center justify-center">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-white/[0.08]" />
                      </div>
                      <span className="relative bg-[#0c0c0f] px-2.5 text-[11px] uppercase text-zinc-500">
                        {lang === "ru" ? "или код на почту" : "or 6-digit email code"}
                      </span>
                    </div>
                  </>
                )}
                {step === "email" ? (
                  <form onSubmit={handleSendCode} className="space-y-4">
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="mail-email">{t.label_email}</Label>
                      <Input
                        id="mail-email"
                        type="email"
                        required
                        value={emailInput}
                        onChange={(e) => setEmailInput(e.target.value)}
                        placeholder="you@example.com"
                        autoComplete="email"
                      />
                    </div>
                    {authMsg && <p className="text-xs text-zinc-400">{authMsg}</p>}
                    <Button type="submit" variant="brand" disabled={authBusy}>
                      <Mail className="h-4 w-4" />
                      <span>{t.btn_send_code}</span>
                    </Button>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyCode} className="space-y-4">
                    <p className="text-sm text-zinc-300">
                      {lang === "ru"
                        ? `6-значный код отправлен на ${pendingEmail}.`
                        : `A 6-digit login code was sent to ${pendingEmail}.`}
                    </p>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="mail-code">{t.label_code}</Label>
                      <Input
                        id="mail-code"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={codeInput}
                        onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        placeholder="123456"
                        className="font-mono tracking-[0.25em] text-base"
                      />
                    </div>
                    {codeError && <p className="text-xs text-red-400">{codeError}</p>}
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Button type="submit" variant="brand" disabled={authBusy}>
                        {t.btn_verify}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setStep("email");
                          setCodeError("");
                        }}
                      >
                        {t.btn_back}
                      </Button>
                    </div>
                  </form>
                )}
              </CardContent>
            </Card>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-px bg-white/[0.08] border border-white/[0.08] rounded-xl overflow-hidden">
              {[
                { icon: Mail, title: t.g1_title, desc: t.g1_desc },
                { icon: Shield, title: t.g2_title, desc: t.g2_desc },
                { icon: Pause, title: t.g3_title, desc: t.g3_desc },
              ].map((g) => {
                const Icon = g.icon;
                return (
                  <div key={g.title} className="bg-[#0c0c0f] p-5 sm:p-6">
                    <Icon className="h-4 w-4 text-zinc-400 mb-3" />
                    <h2 className="text-sm font-semibold text-white">{g.title}</h2>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{g.desc}</p>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                  {t.dash_title}
                </h1>
                <p className="mt-1 text-sm text-zinc-400">
                  {t.forwarding_to}{" "}
                  <span className="font-mono text-zinc-200">{authedEmail}</span>
                </p>
              </div>
              <Badge variant="default" className="font-mono">
                {aliases.length} / {limit}
              </Badge>
            </div>

            <Card>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="alias-custom">{t.label_custom}</Label>
                    <div className="flex items-center">
                      <Input
                        id="alias-custom"
                        value={customLocal}
                        onChange={(e) => setCustomLocal(e.target.value)}
                        placeholder={t.ph_custom}
                        className="rounded-r-none border-r-0 font-mono"
                      />
                      <span className="inline-flex h-10 items-center rounded-r-lg border border-white/[0.12] bg-[#111115] px-3 font-mono text-xs text-zinc-400 shrink-0">
                        @{domain}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <Label htmlFor="alias-note">{t.label_note}</Label>
                    <Input
                      id="alias-note"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder={t.ph_note}
                      maxLength={120}
                    />
                  </div>
                </div>

                {createError && <p className="text-xs text-red-400">{createError}</p>}

                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    type="button"
                    variant="brand"
                    disabled={creating}
                    onClick={() => handleCreateAlias(false)}
                  >
                    {t.btn_create}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={creating}
                    onClick={() => handleCreateAlias(true)}
                  >
                    <Shuffle className="h-4 w-4" />
                    <span>{t.btn_random}</span>
                  </Button>
                </div>
              </CardContent>
            </Card>

            {aliases.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0c0c0f] p-10 text-center text-sm text-zinc-500">
                {t.empty}
              </div>
            ) : (
              <div className="divide-y divide-white/[0.08] rounded-xl border border-white/[0.08] bg-[#0c0c0f] overflow-hidden">
                {aliases.map((a) => (
                  <div
                    key={a.id}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 sm:px-5 ${
                      a.enabled ? "" : "opacity-65"
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-sm font-medium text-white truncate">
                          {a.address}
                        </span>
                        <Badge variant={a.enabled ? "success" : "muted"}>
                          {a.enabled ? t.active : t.paused}
                        </Badge>
                      </div>
                      <div className="text-xs text-zinc-500">
                        {a.note ? `${a.note} · ` : ""}
                        {new Date(a.created_at * 1000).toLocaleDateString()}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleCopyAlias(a)}
                      >
                        {copiedId === a.id ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedId === a.id ? t.copied : t.copy}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleToggleAlias(a)}
                      >
                        {a.enabled ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        <span>{a.enabled ? t.pause : t.resume}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={() => handleDeleteAlias(a)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{t.del}</span>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      <RigbyMiniFooter
        service="Rigby Mail"
        techNote="Postfix · OpenDKIM · Zero mail storage"
      />
    </div>
  );
}
