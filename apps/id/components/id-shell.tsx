"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { startRegistration } from "@simplewebauthn/browser";
import { Code2, LogOut, ShieldCheck } from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";
import { RigbyMiniFooter } from "@rigby/ui/components/site-shell";

export type IdLang = "en" | "ru";

export interface ClientIdUser {
  id: string;
  username: string;
  display_name: string;
  email: string | null;
  email_verified: boolean;
  role: string;
  bio: string;
  totp_enabled: boolean;
  created_at: string;
}

export interface PasskeyItem {
  id: string;
  device_name: string;
  created_at: string;
  last_used_at: string | null;
}

interface IdContextValue {
  user: ClientIdUser | null;
  passkeys: PasskeyItem[];
  sessionId: string | null;
  loading: boolean;
  lang: IdLang;
  toggleLang: () => void;
  refreshAuth: () => Promise<void>;
  logout: () => Promise<void>;
  registerPasskeyOnDevice: (deviceName?: string) => Promise<{ ok: boolean; error?: string }>;
}

const IdContext = React.createContext<IdContextValue>({
  user: null,
  passkeys: [],
  sessionId: null,
  loading: true,
  lang: "en",
  toggleLang: () => {},
  refreshAuth: async () => {},
  logout: async () => {},
  registerPasskeyOnDevice: async () => ({ ok: false }),
});

export function useRigbyId() {
  return React.useContext(IdContext);
}

export function IdShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = React.useState<ClientIdUser | null>(null);
  const [passkeys, setPasskeys] = React.useState<PasskeyItem[]>([]);
  const [sessionId, setSessionId] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [lang, setLang] = React.useState<IdLang>("en");

  const refreshAuth = React.useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = await res.json();
      setUser(data.authenticated ? data.user : null);
      setPasskeys(data.passkeys || []);
      setSessionId(data.sessionId || null);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const saved = window.localStorage.getItem("rigby_lang");
    if (saved === "ru" || saved === "en") {
      setLang(saved);
      document.documentElement.lang = saved;
    }
    refreshAuth();
  }, [refreshAuth]);

  const toggleLang = React.useCallback(() => {
    setLang((prev) => {
      const next: IdLang = prev === "en" ? "ru" : "en";
      document.documentElement.lang = next;
      window.localStorage.setItem("rigby_lang", next);
      return next;
    });
  }, []);

  const logout = React.useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setPasskeys([]);
    setSessionId(null);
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

  const navItems = [
    { href: "/", label: lang === "ru" ? "Аккаунт" : "Account", icon: ShieldCheck },
    { href: "/developer", label: lang === "ru" ? "Разработчикам" : "Developer", icon: Code2 },
  ];

  return (
    <IdContext.Provider
      value={{
        user,
        passkeys,
        sessionId,
        loading,
        lang,
        toggleLang,
        refreshAuth,
        logout,
        registerPasskeyOnDevice,
      }}
    >
      <div className="min-h-svh flex flex-col bg-[#09090b] text-white">
        <header className="sticky top-0 z-50 h-16 w-full border-b border-white/[0.08] bg-[#09090b]/85 backdrop-blur-xl">
          <nav
            aria-label="RigbyID navigation"
            className="mx-auto flex h-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6"
          >
            <div className="flex items-center gap-5 min-w-0">
              <Link href="/" className="inline-flex items-center gap-2 shrink-0 hover:opacity-90">
                <RigbyLogo className="h-5 w-auto" />
                <span className="text-zinc-600 font-light">/</span>
                <span className="text-sm font-semibold text-white">ID</span>
              </Link>

              {user && (
                <div className="flex items-center gap-1">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const active =
                      item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                          active
                            ? "bg-white/[0.08] text-white"
                            : "text-zinc-400 hover:bg-white/[0.04] hover:text-white"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={toggleLang}
                className="font-mono text-xs px-2.5 h-8"
              >
                {lang === "en" ? "RU" : "EN"}
              </Button>
              {user && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={logout}
                  className="h-8 text-xs text-zinc-400 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{lang === "ru" ? "Выйти" : "Sign out"}</span>
                </Button>
              )}
            </div>
          </nav>
        </header>

        <main className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 py-8 sm:py-12">
          <div key={pathname} className="rigby-page-transition">
            {children}
          </div>
        </main>

        <RigbyMiniFooter
          service="RigbyID"
          techNote="OIDC · OAuth 2.0 + PKCE · RS256 · Passkeys"
        />
      </div>
    </IdContext.Provider>
  );
}
