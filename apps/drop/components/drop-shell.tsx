"use client";

import * as React from "react";
import { LogOut, ShieldCheck } from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { RigbyHeader, RigbyMiniFooter } from "@rigby/ui/components/site-shell";

export type DropLang = "en" | "ru";

export function useDropLang(): [DropLang, () => void] {
  const [lang, setLang] = React.useState<DropLang>("en");

  React.useEffect(() => {
    const saved = window.localStorage.getItem("rigby_lang");
    if (saved === "ru" || saved === "en") {
      setLang(saved);
      document.documentElement.lang = saved;
    }
  }, []);

  const toggle = React.useCallback(() => {
    setLang((prev) => {
      const next: DropLang = prev === "en" ? "ru" : "en";
      document.documentElement.lang = next;
      window.localStorage.setItem("rigby_lang", next);
      return next;
    });
  }, []);

  return [lang, toggle];
}

export function DropShell({
  lang,
  onToggleLang,
  children,
}: {
  lang: DropLang;
  onToggleLang: () => void;
  children: React.ReactNode;
}) {
  const [user, setUser] = React.useState<{ username: string; name: string } | null>(null);

  React.useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.authenticated && d.user) setUser(d.user);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-svh flex flex-col bg-[#09090b] text-white">
      <RigbyHeader
        productName="Drop"
        rightSlot={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onToggleLang}
              aria-label="Switch language"
              className="font-mono text-xs px-2.5 h-8"
            >
              {lang === "en" ? "RU" : "EN"}
            </Button>
            {user ? (
              <div className="inline-flex items-center gap-1">
                <Button asChild variant="outline" size="sm" className="h-8 text-xs font-mono">
                  <a href="https://id.rigby.lol">@{user.username}</a>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-zinc-400 hover:text-white"
                  title="Sign out"
                  onClick={async () => {
                    await fetch("/api/auth/logout", { method: "POST" });
                    setUser(null);
                  }}
                >
                  <LogOut className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <Button asChild variant="outline" size="sm" className="h-8 text-xs">
                <a href="/api/auth/rigby/start">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#FF5A1F]" />
                  <span>RigbyID</span>
                </a>
              </Button>
            )}
            <Button asChild variant="ghost" size="sm" className="h-8 text-xs">
              <a href="https://rigby.lol">rigby.lol</a>
            </Button>
          </>
        }
      />
      <main className="flex-1 mx-auto w-full max-w-4xl px-5 sm:px-6 py-10 sm:py-14">
        {children}
      </main>
      <RigbyMiniFooter
        service="Rigby Drop"
        techNote="AES-256-GCM · WebRTC P2P · Zero-knowledge"
      />
    </div>
  );
}
