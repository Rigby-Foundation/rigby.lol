"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { RigbyContactsCards } from "@rigby/ui/components/contacts-cards";
import { RigbyHeader, RigbyMiniFooter } from "@rigby/ui/components/site-shell";

type Lang = "en" | "ru";

export function ContactsClient() {
  const [lang, setLang] = React.useState<Lang>("en");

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

  return (
    <div className="min-h-svh flex flex-col bg-[#09090b] text-white">
      <RigbyHeader
        navItems={[
          { label: lang === "ru" ? "Приватность и системы" : "Privacy & Systems", href: "/#privacy" },
          { label: lang === "ru" ? "Игровая инфра" : "Game Infra", href: "/#hosting" },
          { label: lang === "ru" ? "Бренд" : "Brand", href: "/#brand" },
          { label: lang === "ru" ? "Контакты" : "Contacts", href: "/contacts" },
        ]}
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
            <Button asChild variant="default" size="sm" className="h-8 px-3">
              <a
                href="https://github.com/Rigby-Foundation"
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>GitHub</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </Button>
          </>
        }
      />

      <main className="flex-1 mx-auto w-full max-w-6xl px-5 sm:px-6 py-16 sm:py-24 space-y-10">
        <div className="space-y-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{lang === "ru" ? "На главную rigby.lol" : "Back to rigby.lol"}</span>
          </Link>
          <div className="max-w-2xl">
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-white">
              {lang === "ru" ? "Контакты." : "Contacts."}
            </h1>
            <p className="mt-3 text-sm sm:text-base text-zinc-400 leading-relaxed">
              {lang === "ru"
                ? "Прямые контакты главного разработчика и поддержки проектов Rigby."
                : "Direct contacts for the main developer and Rigby support."}
            </p>
          </div>
        </div>

        <RigbyContactsCards lang={lang} />
      </main>

      <RigbyMiniFooter
        service="Contacts"
        techNote="rigby.lol"
        contactsHref="/contacts"
      />
    </div>
  );
}
