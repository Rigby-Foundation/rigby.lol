"use client";

import * as React from "react";
import { ArrowUpRight, Check, Copy, Mail, MessageCircle, Send } from "lucide-react";
import { Button } from "./button";

export interface ContactItem {
  id: string;
  titleEn: string;
  titleRu: string;
  descEn: string;
  descRu: string;
  valueLabel: string;
  copyValue: string;
  href: string;
  external: boolean;
  ctaEn: string;
  ctaRu: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const RIGBY_CONTACTS: ContactItem[] = [
  {
    id: "discord",
    titleEn: "Main Dev Discord",
    titleRu: "Discord главного разработчика",
    descEn: "Direct Discord profile for development questions, partnerships, and urgent issues.",
    descRu: "Профиль Discord для вопросов по разработке, сотрудничества и срочных обращений.",
    valueLabel: "discord.com/users/1448104230836502633",
    copyValue: "https://discord.com/users/1448104230836502633",
    href: "https://discord.com/users/1448104230836502633",
    external: true,
    ctaEn: "Open Discord",
    ctaRu: "Открыть Discord",
    icon: MessageCircle,
  },
  {
    id: "telegram",
    titleEn: "Main Dev Telegram",
    titleRu: "Telegram главного разработчика",
    descEn: "Fastest way to reach the lead developer directly on Telegram.",
    descRu: "Самый быстрый способ связаться с главным разработчиком в Telegram.",
    valueLabel: "@turborigby",
    copyValue: "https://t.me/turborigby",
    href: "https://t.me/turborigby",
    external: true,
    ctaEn: "Message on Telegram",
    ctaRu: "Написать в Telegram",
    icon: Send,
  },
  {
    id: "support",
    titleEn: "Support",
    titleRu: "Поддержка",
    descEn: "Email support for accounts, hosting, abuse reports, and general inquiries.",
    descRu: "Почта поддержки по аккаунтам, хостингу, жалобам и общим вопросам.",
    valueLabel: "support@rigbyhost.com",
    copyValue: "support@rigbyhost.com",
    href: "mailto:support@rigbyhost.com",
    external: false,
    ctaEn: "Send Email",
    ctaRu: "Написать на почту",
    icon: Mail,
  },
];

export function RigbyContactsCards({ lang = "en" }: { lang?: "en" | "ru" }) {
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-white/[0.08] border border-white/[0.08] rounded-xl overflow-hidden">
      {RIGBY_CONTACTS.map((item) => {
        const Icon = item.icon;
        const copied = copiedId === item.id;
        return (
          <div
            key={item.id}
            className="flex flex-col justify-between bg-[#0c0c0f] p-6 sm:p-7 gap-6"
          >
            <div>
              <div className="flex items-center justify-between gap-3 mb-5">
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-[#09090b] text-zinc-300">
                  <Icon className="h-4 w-4" />
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(item.id, item.copyValue)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#09090b] px-2.5 py-1 text-[11px] font-mono text-zinc-400 hover:border-white/20 hover:text-white transition-colors cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      <span className="text-emerald-400">{lang === "ru" ? "Скопировано" : "Copied"}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>{lang === "ru" ? "Копировать" : "Copy"}</span>
                    </>
                  )}
                </button>
              </div>

              <h2 className="text-lg font-semibold tracking-tight text-white">
                {lang === "ru" ? item.titleRu : item.titleEn}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                {lang === "ru" ? item.descRu : item.descEn}
              </p>
              <div className="mt-4 rounded-lg border border-white/[0.06] bg-[#09090b] px-3 py-2 font-mono text-xs text-zinc-300 break-all">
                {item.valueLabel}
              </div>
            </div>

            <Button asChild variant="outline" size="sm" className="w-full justify-between">
              <a
                href={item.href}
                target={item.external ? "_blank" : undefined}
                rel={item.external ? "noopener noreferrer" : undefined}
              >
                <span>{lang === "ru" ? item.ctaRu : item.ctaEn}</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </Button>
          </div>
        );
      })}
    </div>
  );
}
