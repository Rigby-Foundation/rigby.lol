"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Bot, LogOut, PlusCircle, Search, Shield, ShieldCheck } from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";
import { RigbyMiniFooter } from "@rigby/ui/components/site-shell";

export type SearchLang = "en" | "ru";

export interface SearchUser {
  sub: string;
  username: string;
  name: string;
  email: string | null;
  role: string;
}

interface SearchContextValue {
  user: SearchUser | null;
  lang: SearchLang;
  toggleLang: () => void;
}

const SearchContext = React.createContext<SearchContextValue>({
  user: null,
  lang: "en",
  toggleLang: () => {},
});

export function useRigbySearch() {
  return React.useContext(SearchContext);
}

export function SearchShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [lang, setLang] = React.useState<SearchLang>("en");
  const [user, setUser] = React.useState<SearchUser | null>(null);

  React.useEffect(() => {
    const saved = window.localStorage.getItem("rigby_lang");
    if (saved === "ru" || saved === "en") {
      setLang(saved);
      document.documentElement.lang = saved;
    }
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.authenticated && d.user) setUser(d.user);
      })
      .catch(() => {});
  }, []);

  const toggleLang = React.useCallback(() => {
    setLang((prev) => {
      const next: SearchLang = prev === "en" ? "ru" : "en";
      document.documentElement.lang = next;
      window.localStorage.setItem("rigby_lang", next);
      return next;
    });
  }, []);

  const navItems = [
    { href: "/", label: lang === "ru" ? "Поиск" : "Search", icon: Search },
    { href: "/stats", label: lang === "ru" ? "Индекс" : "Index", icon: Activity },
    { href: "/submit", label: lang === "ru" ? "Добавить URL" : "Submit", icon: PlusCircle },
    { href: "/bot", label: "RigbyBot", icon: Bot },
    ...(user?.role === "admin" ? [{ href: "/admin", label: "Admin", icon: Shield }] : []),
  ];

  return (
    <SearchContext.Provider value={{ user, lang, toggleLang }}>
      <div className="min-h-svh flex flex-col bg-[#09090b] text-white">
        <header className="sticky top-0 z-50 h-16 w-full border-b border-white/[0.08] bg-[#09090b]/85 backdrop-blur-xl">
          <nav className="mx-auto flex h-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-5 min-w-0">
              <Link href="/" className="inline-flex items-center gap-2 shrink-0 hover:opacity-90">
                <RigbyLogo className="h-5 w-auto" />
                <span className="text-zinc-600 font-light">/</span>
                <span className="text-sm font-semibold text-white">Search</span>
              </Link>

              <div className="hidden md:flex items-center gap-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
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
                  <a href={`/api/auth/rigby/start?next=${encodeURIComponent(pathname || "/")}`}>
                    <ShieldCheck className="h-3.5 w-3.5 text-[#FF5A1F]" />
                    <span>RigbyID</span>
                  </a>
                </Button>
              )}
            </div>
          </nav>
        </header>

        <main className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 py-8">
          <div key={pathname} className="rigby-page-transition">
            {children}
          </div>
        </main>

        <RigbyMiniFooter
          service="RigbySearch"
          techNote="Zero upstream search APIs · BM25F + PageRank · L1 RAM / L2 SSD / L3 HDD"
        />
      </div>
    </SearchContext.Provider>
  );
}
