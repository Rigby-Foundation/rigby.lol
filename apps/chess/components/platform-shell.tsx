"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import {
  Bot,
  Cpu,
  Fingerprint,
  KeyRound,
  LogOut,
  Puzzle,
  SearchCheck,
  Settings,
  ShieldCheck,
  Swords,
  User,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { Input } from "@rigby/ui/components/input";
import { Label } from "@rigby/ui/components/label";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";
import { RigbyMiniFooter } from "@rigby/ui/components/site-shell";
import {
  ACCENT_PRESETS,
  type ChessSettings,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
} from "@/lib/settings";

export type ChessLang = "en" | "ru";

export interface ClientUser {
  id: string;
  username: string;
  email: string | null;
  role: string;
  fairplay_status: string;
  fairplay_score: number;
  bullet_rating: number;
  blitz_rating: number;
  rapid_rating: number;
  classical_rating: number;
  puzzle_rating: number;
  puzzle_rush_best: number;
}

export interface PasskeyItem {
  id: string;
  device_name: string;
  created_at: string;
  last_used_at: string | null;
}

export interface ChessAuthContextValue {
  user: ClientUser | null;
  passkeys: PasskeyItem[];
  loading: boolean;
  lang: ChessLang;
  muted: boolean;
  settings: ChessSettings;
  updateSettings: (patch: Partial<ChessSettings>) => void;
  resetSettings: () => void;
  toggleLang: () => void;
  toggleMuted: () => void;
  refreshAuth: () => Promise<void>;
  openAuthModal: () => void;
  registerPasskeyOnDevice: (deviceName?: string) => Promise<{ ok: boolean; error?: string }>;
}

const ChessAuthContext = React.createContext<ChessAuthContextValue>({
  user: null,
  passkeys: [],
  loading: true,
  lang: "en",
  muted: false,
  settings: DEFAULT_SETTINGS,
  updateSettings: () => {},
  resetSettings: () => {},
  toggleLang: () => {},
  toggleMuted: () => {},
  refreshAuth: async () => {},
  openAuthModal: () => {},
  registerPasskeyOnDevice: async () => ({ ok: false }),
});

export function useChessPlatform() {
  return React.useContext(ChessAuthContext);
}

export function PlatformShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = React.useState<ClientUser | null>(null);
  const [passkeys, setPasskeys] = React.useState<PasskeyItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [lang, setLang] = React.useState<ChessLang>("en");
  const [muted, setMuted] = React.useState(false);
  const [settings, setSettings] = React.useState<ChessSettings>(DEFAULT_SETTINGS);

  // Auth modal state
  const [authOpen, setAuthOpen] = React.useState(false);
  const [authMode, setAuthMode] = React.useState<"login" | "register">("login");
  const [username, setUsername] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [authError, setAuthError] = React.useState("");
  const [authBusy, setAuthBusy] = React.useState(false);
  const [passkeyPrompt, setPasskeyPrompt] = React.useState(false);

  const refreshAuth = React.useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = await res.json();
      setUser(data.authenticated ? data.user : null);
      setPasskeys(data.passkeys || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const savedLang = window.localStorage.getItem("rigby_lang");
    if (savedLang === "ru" || savedLang === "en") {
      setLang(savedLang);
      document.documentElement.lang = savedLang;
    }
    const savedMuted = window.localStorage.getItem("rigby_chess_muted");
    if (savedMuted === "1") setMuted(true);
    setSettings(loadSettings());
    refreshAuth();
  }, [refreshAuth]);

  // Apply chosen accent color CSS tokens
  React.useEffect(() => {
    const preset = ACCENT_PRESETS[settings.accent] || ACCENT_PRESETS.orange;
    document.documentElement.style.setProperty("--brand", preset.hex);
    document.documentElement.style.setProperty("--brand-foreground", preset.fg);
  }, [settings.accent]);

  const updateSettings = React.useCallback((patch: Partial<ChessSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const resetSettings = React.useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    saveSettings(DEFAULT_SETTINGS);
  }, []);

  const toggleLang = React.useCallback(() => {
    setLang((prev) => {
      const next: ChessLang = prev === "en" ? "ru" : "en";
      document.documentElement.lang = next;
      window.localStorage.setItem("rigby_lang", next);
      return next;
    });
  }, []);

  const toggleMuted = React.useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      window.localStorage.setItem("rigby_chess_muted", next ? "1" : "0");
      return next;
    });
  }, []);

  const registerPasskeyOnDevice = React.useCallback(
    async (deviceName?: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const optRes = await fetch("/api/auth/passkey/register/options", { method: "POST" });
        const optData = await optRes.json();
        if (!optRes.ok) return { ok: false, error: optData.error || "Failed to start passkey registration" };

        const attResp = await startRegistration({ optionsJSON: optData.options });
        const verRes = await fetch("/api/auth/passkey/register/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            challengeId: optData.challengeId,
            response: attResp,
            deviceName: deviceName || navigator.platform || "Passkey",
          }),
        });
        const verData = await verRes.json();
        if (!verRes.ok) return { ok: false, error: verData.error || "Passkey verification failed" };
        await refreshAuth();
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : "Passkey canceled" };
      }
    },
    [refreshAuth]
  );

  const handlePasskeyLogin = async () => {
    setAuthError("");
    setAuthBusy(true);
    try {
      const optRes = await fetch("/api/auth/passkey/login/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim() || undefined }),
      });
      const optData = await optRes.json();
      if (!optRes.ok) throw new Error(optData.error || "Failed to initiate passkey sign-in");

      const assertion = await startAuthentication({ optionsJSON: optData.options });
      const verRes = await fetch("/api/auth/passkey/login/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: optData.challengeId, response: assertion }),
      });
      const verData = await verRes.json();
      if (!verRes.ok) throw new Error(verData.error || "Passkey login failed");

      await refreshAuth();
      setAuthOpen(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Passkey login canceled");
    } finally {
      setAuthBusy(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setAuthBusy(true);
    try {
      const endpoint = authMode === "register" ? "/api/auth/register" : "/api/auth/login";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, email: email || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Authentication failed");
      await refreshAuth();

      if (authMode === "register") {
        setPasskeyPrompt(true);
      } else {
        setAuthOpen(false);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    await refreshAuth();
  };

  const navItems = [
    { href: "/", labelEn: "Play", labelRu: "Играть", icon: Swords },
    { href: "/bots", labelEn: "Bots", labelRu: "Боты", icon: Bot },
    { href: "/ai", labelEn: "vs AI", labelRu: "ИИ (LLM)", icon: Cpu },
    { href: "/puzzles", labelEn: "Puzzles", labelRu: "Задачи", icon: Puzzle },
    { href: "/review", labelEn: "Review", labelRu: "Разбор", icon: SearchCheck },
    { href: "/fairplay", labelEn: "FairPlay", labelRu: "Античит", icon: ShieldCheck },
  ];

  const isActiveNav = (href: string) => {
    if (href === "/") return pathname === "/" || pathname.startsWith("/play/");
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <ChessAuthContext.Provider
      value={{
        user,
        passkeys,
        loading,
        lang,
        muted,
        settings,
        updateSettings,
        resetSettings,
        toggleLang,
        toggleMuted,
        refreshAuth,
        openAuthModal: () => {
          setPasskeyPrompt(false);
          setAuthError("");
          setAuthOpen(true);
        },
        registerPasskeyOnDevice,
      }}
    >
      <div className="min-h-svh flex flex-col bg-[#09090b] text-white">
        <header className="sticky top-0 z-50 h-16 w-full border-b border-white/[0.08] bg-[#09090b]/90 backdrop-blur-xl">
          <nav className="mx-auto flex h-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-5 min-w-0">
              <Link href="/" className="inline-flex items-center gap-2.5 shrink-0 hover:opacity-90">
                <RigbyLogo className="h-5 w-auto" />
                <span className="text-zinc-600 font-light">/</span>
                <span className="text-sm font-semibold text-white">Chess</span>
              </Link>

              <div className="hidden md:flex items-center gap-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = isActiveNav(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                        active
                          ? "bg-white/[0.1] text-white"
                          : "text-zinc-400 hover:bg-white/[0.04] hover:text-white"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{lang === "ru" ? item.labelRu : item.labelEn}</span>
                    </Link>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={toggleMuted}
                title={muted ? "Unmute sounds" : "Mute sounds"}
                className="h-8 w-8"
              >
                {muted ? <VolumeX className="h-4 w-4 text-zinc-500" /> : <Volume2 className="h-4 w-4" />}
              </Button>
              <Button
                asChild
                variant={pathname === "/settings" ? "secondary" : "ghost"}
                size="icon"
                title={lang === "ru" ? "Настройки" : "Settings"}
                className="h-8 w-8"
              >
                <Link href="/settings">
                  <Settings className="h-4 w-4" />
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={toggleLang}
                className="font-mono text-xs h-8 px-2"
              >
                {lang === "en" ? "RU" : "EN"}
              </Button>

              {user ? (
                <div className="flex items-center gap-1.5">
                  <Button asChild variant="outline" size="sm" className="h-8 text-xs">
                    <Link href={`/profile/${encodeURIComponent(user.username)}`}>
                      <User className="h-3.5 w-3.5" />
                      <span>{user.username}</span>
                      <span className="font-mono text-zinc-400">{Math.round(user.blitz_rating)}</span>
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={handleLogout}
                    title="Sign out"
                    className="h-8 w-8"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  onClick={() => {
                    setPasskeyPrompt(false);
                    setAuthError("");
                    setAuthOpen(true);
                  }}
                  className="h-8 text-xs"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>{lang === "ru" ? "Войти" : "Sign in"}</span>
                </Button>
              )}
            </div>
          </nav>
        </header>

        {/* Mobile bottom nav strip */}
        <div className="md:hidden border-b border-white/[0.08] bg-[#0c0c0f] px-2 py-1.5 flex items-center justify-around">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isActiveNav(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                  active ? "bg-white/[0.1] text-white" : "text-zinc-400"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{lang === "ru" ? item.labelRu : item.labelEn}</span>
              </Link>
            );
          })}
        </div>

        <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 sm:py-8">
          <div key={pathname} className="rigby-page-transition">
            {children}
          </div>
        </main>

        <RigbyMiniFooter
          service="Rigby Chess"
          techNote="Zero Paywalls · Stockfish 19 WASM · Passkeys · Rigby FairPlay"
          contactsHref="/contacts"
        />

        {/* Passkey + Password Auth Modal */}
        {authOpen && (
          <div className="fixed inset-0 z-[1000] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-sm rounded-2xl border border-white/[0.12] bg-[#0c0c0f] p-6 shadow-2xl space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-white">
                  {passkeyPrompt
                    ? lang === "ru"
                      ? "Добавить Passkey"
                      : "Add a Passkey"
                    : authMode === "login"
                    ? lang === "ru"
                      ? "Вход в Rigby Chess"
                      : "Sign in to Rigby Chess"
                    : lang === "ru"
                    ? "Создать аккаунт"
                    : "Create account"}
                </h2>
                <button
                  type="button"
                  onClick={() => setAuthOpen(false)}
                  className="text-zinc-500 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {passkeyPrompt ? (
                <div className="space-y-4">
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {lang === "ru"
                      ? "Аккаунт создан! Зарегистрируйте Passkey (Touch ID / Face ID / Windows Hello), чтобы входить в один клик без пароля."
                      : "Account created! Register a Passkey (Touch ID, Face ID, Windows Hello, or security key) for instant passwordless sign-in."}
                  </p>
                  {authError && <p className="text-xs text-red-400">{authError}</p>}
                  <div className="flex flex-col gap-2">
                    <Button
                      type="button"
                      variant="brand"
                      disabled={authBusy}
                      onClick={async () => {
                        setAuthBusy(true);
                        const r = await registerPasskeyOnDevice();
                        setAuthBusy(false);
                        if (r.ok) {
                          setAuthOpen(false);
                        } else {
                          setAuthError(r.error || "Passkey failed");
                        }
                      }}
                    >
                      <Fingerprint className="h-4 w-4" />
                      <span>{lang === "ru" ? "Добавить Passkey сейчас" : "Register Passkey now"}</span>
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setAuthOpen(false)}>
                      {lang === "ru" ? "Позже" : "Skip for now"}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <Button asChild variant="brand" className="w-full">
                    <a href={`/api/auth/rigby/start?next=${encodeURIComponent(pathname || "/")}`}>
                      <ShieldCheck className="h-4 w-4" />
                      <span>
                        {lang === "ru" ? "Продолжить с RigbyID" : "Continue with RigbyID"}
                      </span>
                    </a>
                  </Button>

                  {authMode === "login" && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={authBusy}
                      onClick={handlePasskeyLogin}
                      className="w-full"
                    >
                      <Fingerprint className="h-4 w-4" />
                      <span>
                        {lang === "ru" ? "Войти через Passkey" : "Sign in with Passkey"}
                      </span>
                    </Button>
                  )}

                  <div className="relative flex items-center justify-center">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-white/[0.08]" />
                    </div>
                    <span className="relative bg-[#0c0c0f] px-2.5 text-[11px] uppercase text-zinc-500">
                      {lang === "ru" ? "или локальный аккаунт" : "or local account"}
                    </span>
                  </div>

                  <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="auth-user">{lang === "ru" ? "Никнейм" : "Username"}</Label>
                      <Input
                        id="auth-user"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="turborigby"
                        autoComplete="username webauthn"
                      />
                    </div>

                    {authMode === "register" && (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="auth-email">
                          {lang === "ru" ? "Email (необязательно)" : "Email (optional)"}
                        </Label>
                        <Input
                          id="auth-email"
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@rigby.lol"
                        />
                      </div>
                    )}

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="auth-pass">{lang === "ru" ? "Пароль" : "Password"}</Label>
                      <Input
                        id="auth-pass"
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        autoComplete={authMode === "register" ? "new-password" : "current-password"}
                      />
                    </div>

                    {authError && <p className="text-xs text-red-400">{authError}</p>}

                    <Button type="submit" variant="brand" disabled={authBusy} className="w-full">
                      {authMode === "register"
                        ? lang === "ru"
                          ? "Создать аккаунт"
                          : "Create account"
                        : lang === "ru"
                        ? "Войти"
                        : "Sign in"}
                    </Button>
                  </form>

                  <div className="text-center text-xs text-zinc-400">
                    {authMode === "login" ? (
                      <>
                        {lang === "ru" ? "Нет аккаунта? " : "No account yet? "}
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode("register");
                            setAuthError("");
                          }}
                          className="text-white underline underline-offset-4 cursor-pointer"
                        >
                          {lang === "ru" ? "Регистрация" : "Register"}
                        </button>
                      </>
                    ) : (
                      <>
                        {lang === "ru" ? "Уже есть аккаунт? " : "Already have an account? "}
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode("login");
                            setAuthError("");
                          }}
                          className="text-white underline underline-offset-4 cursor-pointer"
                        >
                          {lang === "ru" ? "Войти" : "Sign in"}
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </ChessAuthContext.Provider>
  );
}
