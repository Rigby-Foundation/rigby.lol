"use client";

import * as React from "react";
import {
  ArrowUpRight,
  Calendar,
  Cpu,
  Crown,
  FileCode2,
  FileText,
  Flag,
  Globe,
  Mail,
  Map as MapIcon,
  Search,
  Server,
  Shield,
  ShieldCheck,
  Upload,
  Video,
  Zap,
} from "lucide-react";
import { Button } from "@rigby/ui/components/button";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";
import { RigbyHeader } from "@rigby/ui/components/site-shell";

type Lang = "en" | "ru";

const DICT: Record<Lang, Record<string, string>> = {
  en: {
    nav_privacy: "Privacy & Systems",
    nav_hosting: "Game Infra",
    nav_principles: "Principles",
    nav_brand: "Brand",
    nav_contacts: "Contacts",
    hero_title: "Privacy tools, low-level systems, and fast game infrastructure.",
    hero_sub:
      "Rigby is an independent software collective building open privacy software, an x86_64 operating system, encrypted web tools, and Geometry Dash server infrastructure.",
    cta_primary: "Explore Projects",
    cta_secondary: "Open Rigby Host",
    stat_1: "Rigby Foundation",
    stat_2: "Go, C, Zig, Rust, TS",
    stat_3: "Privacy by default",
    stat_4: "GDPS servers hosted",
    privacy_title: "Privacy & Systems.",
    privacy_sub:
      "Open-source privacy software, encrypted web utilities, and OS engineering under Rigby Foundation.",
    kage_desc:
      "Cross-platform VPN and proxy client powered by Xray and TodayCore, focused on clean UX and zero telemetry.",
    id_desc:
      "Unified OpenID Connect (OIDC) & OAuth 2.0 identity provider for the Rigby ecosystem with Passkeys, TOTP 2FA, and a developer app portal.",
    open_id: "Open RigbyID ↗",
    search_desc:
      "Independent from-scratch web search engine with its own polite crawler, BM25F + PageRank index, and 3-tier RAM/SSD/HDD storage.",
    open_search: "Open Search ↗",
    meet_desc:
      "Peer-to-peer WebRTC voice, video, and screen-sharing rooms with DTLS-SRTP encryption, live chat, and zero server recording.",
    open_meet: "Open Meet ↗",
    notes_desc:
      "Zero-knowledge AES-256-GCM encrypted collaborative Markdown docs with live WebSocket sync and URL-fragment keys.",
    open_notes: "Open Notes ↗",
    paste_desc:
      "Zero-knowledge AES-256-GCM encrypted code & diff pastebin with syntax highlighting, passphrase locks, and bot-safe burn-after-read.",
    open_paste: "Open Paste ↗",
    cal_desc:
      "Zero-knowledge encrypted calendar with Month, Week, and Agenda views, recurring events, 1-click Rigby Meet rooms, and standard .ics import/export.",
    open_cal: "Open Calendar ↗",
    drop_desc:
      "Zero-knowledge encrypted text and temporary file drops (AES-256-GCM in browser) plus instant WebRTC P2P transfers.",
    chess_desc:
      "Local Stockfish 19 WASM chess game review with move classifications, accuracy scores, and tactical coach explanations for Lichess, ICC, and PGN.",
    open_chess: "Open Chess ↗",
    maps_desc:
      "Client-side tactical & measurement map with multi-point geodesic ruler, square km area counting, range rings, arrows, MGRS coordinates, and GeoJSON sharing.",
    open_maps: "Open Maps ↗",
    mail_desc:
      "Tuta-style zero-access encrypted @rigby.lol webmail (RSA-4096 + AES-256-GCM) with E2E internal mail, password-protected external links, spy-pixel blocking, and forwarding aliases.",
    open_mail: "Open Mail ↗",
    sic_desc:
      "Custom x86_64 kernel in C, Zig UEFI bootloader (zaeboot), musl libc port, userland, OpenGL 2.1, and desktop environment.",
    hosting_title: "Game Infra & Labs.",
    hosting_sub: "Hosted platforms, custom game engines, and security arenas operated by Rigby.",
    tag_engine: "Engine",
    p1_desc:
      "Free Geometry Dash 1.9 to 2.2 private server hosting with custom music, web panel, MasonLab pages, and instant setup.",
    p2_desc:
      "High-speed GDPS server core built from scratch plus a native desktop launcher for installing and switching servers.",
    today_desc:
      "Experimental sing-box networking core combining modern routing performance with selected Xray-core client features.",
    p4_desc:
      "Self-hosted security challenge arena covering web vulnerabilities, HTTP mechanics, cryptography, and logic puzzles.",
    view_github: "View on GitHub ↗",
    open_drop: "Open Drop ↗",
    visit: "Visit site ↗",
    learn_more: "Learn more ↗",
    open_arena: "Open arena ↗",
    principles_title: "How we build.",
    principles_sub: "A few simple rules behind every tool and service we ship.",
    pr1_title: "Privacy first",
    pr1_desc:
      "Client-side encryption where possible, zero ad trackers, and minimal data retention by default.",
    pr2_title: "Fast by architecture",
    pr2_desc:
      "We write lightweight cores, native binaries, and lean containers instead of patching bloated stacks.",
    pr3_title: "Minimal interfaces",
    pr3_desc:
      "Clean typography, direct navigation, and real tools over bloated dashboards and hype.",
    brand_title: "Brand & assets.",
    brand_sub: "Official marks and color palette for Rigby projects and community integrations.",
    brand_usage: "Primary wordmark on dark surfaces (#09090B).",
    download_svg: "Download logo.svg",
    copied: "Copied",
    footer_desc: "Independent privacy software, systems, and infrastructure collective.",
    footer_privacy_group: "Privacy & Tools",
    footer_projects: "Platforms",
    footer_contact: "Community & Contact",
  },
  ru: {
    nav_privacy: "Приватность и системы",
    nav_hosting: "Игровая инфра",
    nav_principles: "Принципы",
    nav_brand: "Бренд",
    nav_contacts: "Контакты",
    hero_title: "Инструменты приватности, системный софт и быстрая игровая инфраструктура.",
    hero_sub:
      "Rigby - независимая команда, развивающая открытый приватный софт, ОС под x86_64, шифрованные веб-утилиты и хостинг серверов Geometry Dash.",
    cta_primary: "Смотреть проекты",
    cta_secondary: "Открыть Rigby Host",
    stat_1: "Rigby Foundation",
    stat_2: "Go, C, Zig, Rust, TS",
    stat_3: "Приватность по умолчанию",
    stat_4: "GDPS на хостинге",
    privacy_title: "Приватность и системы.",
    privacy_sub:
      "Открытый софт для приватности, шифрованные веб-сервисы и системная разработка Rigby Foundation.",
    kage_desc:
      "Кроссплатформенный VPN/прокси-клиент на базе Xray и TodayCore с чистым интерфейсом и без телеметрии.",
    id_desc:
      "Единый OpenID Connect (OIDC) и OAuth 2.0 провайдер аккаунтов экосистемы Rigby с Passkeys, 2FA и порталом разработчиков.",
    open_id: "Открыть RigbyID ↗",
    search_desc:
      "Независимый веб-поисковик с нуля: собственный краулер, индекс BM25F + PageRank и 3-уровневое хранилище RAM / SSD / HDD.",
    open_search: "Открыть Поиск ↗",
    meet_desc:
      "P2P-комнаты голосовой, видеосвязи и демонстрации экрана на WebRTC с шифрованием DTLS-SRTP, чатом и без записи на сервере.",
    open_meet: "Открыть Meet ↗",
    notes_desc:
      "Шифрованные совместные Markdown-документы (AES-256-GCM в браузере) с живой синхронизацией по WebSocket и ключом в URL.",
    open_notes: "Открыть Notes ↗",
    paste_desc:
      "Шифрованный пастбин для кода и diff (AES-256-GCM в браузере) с подсветкой синтаксиса, паролем и сжиганием после прочтения.",
    open_paste: "Открыть Paste ↗",
    cal_desc:
      "Шифрованный календарь с видами Месяц/Неделя/Список, повторами, комнатами Rigby Meet в 1 клик и импортом/экспортом .ics.",
    open_cal: "Открыть Календарь ↗",
    drop_desc:
      "Шифрованный обмен текстом и временными файлами (AES-256-GCM в браузере) плюс мгновенная P2P-передача через WebRTC.",
    chess_desc:
      "Локальный разбор шахматных партий на Stockfish 19 WASM с иконками ходов, точностью и объяснениями тренера для Lichess, ICC и PGN.",
    open_chess: "Открыть Chess ↗",
    maps_desc:
      "Карта с геодезической линейкой, подсчётом км², кольцами радиуса, тактическими стрелками, зонами, координатами MGRS и экспортом в GeoJSON.",
    open_maps: "Открыть Maps ↗",
    mail_desc:
      "Шифрованная почта @rigby.lol в духе Tuta (RSA-4096 + AES-256-GCM): E2E-письма, парольная защита для внешних адресатов, блокировка пикселей и алиасы.",
    open_mail: "Открыть Почту ↗",
    sic_desc:
      "Собственное ядро x86_64 на C, UEFI-загрузчик на Zig (zaeboot), порт musl libc, userland, OpenGL 2.1 и оконный менеджер.",
    hosting_title: "Игровая инфра и лаборатория.",
    hosting_sub: "Хостинг, игровые движки и CTF-арена под управлением Rigby.",
    tag_engine: "Ядро",
    p1_desc:
      "Бесплатный хостинг приватных серверов Geometry Dash 1.9-2.2 с кастомной музыкой, веб-панелью и страницами MasonLab.",
    p2_desc:
      "Быстрое ядро GDPS, написанное с нуля, и нативный лаунчер для установки и переключения серверов.",
    today_desc:
      "Экспериментальное сетевое ядро на базе sing-box с выбранными возможностями клиента Xray-core.",
    p4_desc:
      "Собственная CTF-арена с задачами по веб-безопасности, HTTP, криптографии и логике.",
    view_github: "Открыть GitHub ↗",
    open_drop: "Открыть Drop ↗",
    visit: "Открыть сайт ↗",
    learn_more: "Подробнее ↗",
    open_arena: "Открыть арену ↗",
    principles_title: "Как мы делаем.",
    principles_sub: "Несколько простых правил, по которым мы строим каждый сервис.",
    pr1_title: "Приватность прежде всего",
    pr1_desc:
      "Шифрование на стороне клиента, никаких рекламных трекеров и минимум хранимых данных.",
    pr2_title: "Скорость в основе",
    pr2_desc:
      "Пишем лёгкие ядра, нативные бинарники и компактные контейнеры вместо перегруженных стеков.",
    pr3_title: "Минимализм",
    pr3_desc:
      "Чистая типографика, прямая навигация и полезные инструменты без лишнего визуального шума.",
    brand_title: "Бренд и ассеты.",
    brand_sub: "Официальный логотип и палитра для проектов Rigby и интеграций.",
    brand_usage: "Основной логотип для тёмных поверхностей (#09090B).",
    download_svg: "Скачать logo.svg",
    copied: "Скопировано",
    footer_desc: "Независимая команда разработки приватного софта, систем и инфраструктуры.",
    footer_privacy_group: "Приватность и утилиты",
    footer_projects: "Платформы",
    footer_contact: "Сообщество и контакты",
  },
};

const SWATCHES = [
  { name: "Obsidian", hex: "#09090B", border: true },
  { name: "Pure White", hex: "#FFFFFF", border: false },
  { name: "Rigby Orange", hex: "#FF5A1F", border: false },
];

export function HomeClient() {
  const [lang, setLang] = React.useState<Lang>("en");
  const [copiedHex, setCopiedHex] = React.useState<string | null>(null);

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

  const copySwatch = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex);
      setCopiedHex(hex);
      window.setTimeout(() => setCopiedHex((curr) => (curr === hex ? null : curr)), 1200);
    } catch {
      // ignore clipboard denial
    }
  };

  const privacyProjects = [
    {
      href: "https://id.rigby.lol",
      icon: ShieldCheck,
      tag: "id.rigby.lol",
      title: "RigbyID",
      desc: t.id_desc,
      cta: t.open_id,
    },
    {
      href: "https://search.rigby.lol",
      icon: Search,
      tag: "search.rigby.lol",
      title: "RigbySearch",
      desc: t.search_desc,
      cta: t.open_search,
    },
    {
      href: "https://github.com/Rigby-Foundation/Kage",
      icon: Shield,
      tag: "Go / Wails / Xray",
      title: "Kage (影)",
      desc: t.kage_desc,
      cta: t.view_github,
    },
    {
      href: "https://drop.rigby.lol",
      icon: Upload,
      tag: "drop.rigby.lol",
      title: "Rigby Drop",
      desc: t.drop_desc,
      cta: t.open_drop,
    },
    {
      href: "https://mail.rigby.lol",
      icon: Mail,
      tag: "mail.rigby.lol",
      title: "Rigby Mail",
      desc: t.mail_desc,
      cta: t.open_mail,
    },
    {
      href: "https://chess.rigby.lol",
      icon: Crown,
      tag: "chess.rigby.lol",
      title: "Rigby Chess",
      desc: t.chess_desc,
      cta: t.open_chess,
    },
    {
      href: "https://maps.rigby.lol",
      icon: MapIcon,
      tag: "maps.rigby.lol",
      title: "Rigby Maps",
      desc: t.maps_desc,
      cta: t.open_maps,
    },
    {
      href: "https://meet.rigby.lol",
      icon: Video,
      tag: "meet.rigby.lol",
      title: "Rigby Meet",
      desc: t.meet_desc,
      cta: t.open_meet,
    },
    {
      href: "https://notes.rigby.lol",
      icon: FileText,
      tag: "notes.rigby.lol",
      title: "Rigby Notes",
      desc: t.notes_desc,
      cta: t.open_notes,
    },
    {
      href: "https://paste.rigby.lol",
      icon: FileCode2,
      tag: "paste.rigby.lol",
      title: "Rigby Paste",
      desc: t.paste_desc,
      cta: t.open_paste,
    },
    {
      href: "https://cal.rigby.lol",
      icon: Calendar,
      tag: "cal.rigby.lol",
      title: "Rigby Calendar",
      desc: t.cal_desc,
      cta: t.open_cal,
    },
    {
      href: "https://github.com/Rigby-Foundation/sic",
      icon: Cpu,
      tag: "C / Zig / x86_64",
      title: "sic OS & ZAE",
      desc: t.sic_desc,
      cta: t.view_github,
    },
  ];

  const infraProjects = [
    {
      href: "https://rigbyhost.com",
      icon: Server,
      tag: "rigbyhost.com",
      title: "Rigby Host",
      desc: t.p1_desc,
      cta: t.visit,
    },
    {
      href: "https://rigbyhost.com/#about",
      icon: Zap,
      tag: t.tag_engine,
      title: "NitroCore & RigbyLauncher",
      desc: t.p2_desc,
      cta: t.learn_more,
    },
    {
      href: "https://github.com/Rigby-Foundation/TodayCore",
      icon: Globe,
      tag: "Go / sing-box",
      title: "TodayCore",
      desc: t.today_desc,
      cta: t.view_github,
    },
    {
      href: "https://ctf.rigbyhost.com",
      icon: Flag,
      tag: "ctf.rigbyhost.com",
      title: "Rigby CTF",
      desc: t.p4_desc,
      cta: t.open_arena,
    },
  ];

  return (
    <div id="top" className="min-h-svh flex flex-col bg-[#09090b] text-white">
      <RigbyHeader
        navItems={[
          { label: t.nav_privacy, href: "#privacy" },
          { label: t.nav_hosting, href: "#hosting" },
          { label: t.nav_principles, href: "#principles" },
          { label: t.nav_brand, href: "#brand" },
          { label: t.nav_contacts, href: "/contacts" },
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
            <Button asChild variant="outline" size="sm" className="h-8 px-3 text-xs">
              <a href="https://id.rigby.lol">
                <ShieldCheck className="h-3.5 w-3.5 text-[#FF5A1F]" />
                <span>RigbyID</span>
              </a>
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

      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-5 sm:px-6 pt-20 pb-16 sm:pt-28 sm:pb-24">
          <h1 className="max-w-3xl text-3xl sm:text-5xl font-semibold tracking-tight leading-[1.08] text-white">
            {t.hero_title}
          </h1>
          <p className="mt-5 max-w-2xl text-base sm:text-lg leading-relaxed text-zinc-400">
            {t.hero_sub}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button asChild variant="brand" size="lg">
              <a href="#privacy">{t.cta_primary}</a>
            </Button>
            <Button asChild variant="outline" size="lg">
              <a href="https://rigbyhost.com" target="_blank" rel="noopener noreferrer">
                {t.cta_secondary}
              </a>
            </Button>
          </div>
        </section>

        {/* Hairline Stats Band */}
        <section aria-label="Rigby overview" className="border-y border-white/[0.08]">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-white/[0.08] border-x border-white/[0.08]">
              {[
                { val: "rigby.lol", label: t.stat_1 },
                { val: "Open Source", label: t.stat_2 },
                { val: "Zero Telemetry", label: t.stat_3 },
                { val: "95+", label: t.stat_4 },
              ].map((stat) => (
                <div key={stat.val} className="bg-[#09090b] px-5 py-6">
                  <div className="text-lg sm:text-xl font-semibold tracking-tight text-white">
                    {stat.val}
                  </div>
                  <div className="mt-1 text-xs sm:text-sm text-zinc-500">{stat.label}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Privacy & Systems */}
        <section id="privacy" className="mx-auto max-w-6xl px-5 sm:px-6 py-20 sm:py-24">
          <div className="max-w-xl mb-10">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              {t.privacy_title}
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-zinc-400 leading-relaxed">
              {t.privacy_sub}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-white/[0.08] border border-white/[0.08] rounded-xl overflow-hidden">
            {privacyProjects.map((item) => {
              const Icon = item.icon;
              return (
                <a
                  key={item.title}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex flex-col bg-[#0c0c0f] hover:bg-[#111115] transition-colors p-6 sm:p-7"
                >
                  <div className="flex items-center justify-between gap-3 mb-5">
                    <Icon className="h-5 w-5 text-zinc-400 group-hover:text-white transition-colors" />
                    <span className="font-mono text-xs text-zinc-500">{item.tag}</span>
                  </div>
                  <h3 className="text-lg font-semibold tracking-tight text-white">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-400 flex-1">{item.desc}</p>
                  <span className="mt-5 inline-flex text-xs font-medium text-zinc-300 group-hover:text-white transition-colors">
                    {item.cta}
                  </span>
                </a>
              );
            })}
          </div>
        </section>

        {/* Game Infra & Labs */}
        <section id="hosting" className="mx-auto max-w-6xl px-5 sm:px-6 py-16 sm:py-20 border-t border-white/[0.08]">
          <div className="max-w-xl mb-10">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              {t.hosting_title}
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-zinc-400 leading-relaxed">
              {t.hosting_sub}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-white/[0.08] border border-white/[0.08] rounded-xl overflow-hidden">
            {infraProjects.map((item) => {
              const Icon = item.icon;
              return (
                <a
                  key={item.title}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex flex-col bg-[#0c0c0f] hover:bg-[#111115] transition-colors p-6 sm:p-7"
                >
                  <div className="flex items-center justify-between gap-3 mb-5">
                    <Icon className="h-5 w-5 text-zinc-400 group-hover:text-white transition-colors" />
                    <span className="font-mono text-xs text-zinc-500">{item.tag}</span>
                  </div>
                  <h3 className="text-lg font-semibold tracking-tight text-white">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-400 flex-1">{item.desc}</p>
                  <span className="mt-5 inline-flex text-xs font-medium text-zinc-300 group-hover:text-white transition-colors">
                    {item.cta}
                  </span>
                </a>
              );
            })}
          </div>
        </section>

        {/* Principles */}
        <section id="principles" className="mx-auto max-w-6xl px-5 sm:px-6 py-16 sm:py-20 border-t border-white/[0.08]">
          <div className="max-w-xl mb-10">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              {t.principles_title}
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-zinc-400 leading-relaxed">
              {t.principles_sub}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-white/[0.08] border border-white/[0.08] rounded-xl overflow-hidden">
            {[
              { num: "01", title: t.pr1_title, desc: t.pr1_desc },
              { num: "02", title: t.pr2_title, desc: t.pr2_desc },
              { num: "03", title: t.pr3_title, desc: t.pr3_desc },
            ].map((item) => (
              <div key={item.num} className="bg-[#0c0c0f] p-6 sm:p-7">
                <span className="font-mono text-xs text-zinc-500">{item.num}</span>
                <h3 className="mt-3 text-base font-semibold tracking-tight text-white">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-400">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Brand Identity */}
        <section id="brand" className="mx-auto max-w-6xl px-5 sm:px-6 py-16 sm:py-20 border-t border-white/[0.08]">
          <div className="max-w-xl mb-10">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              {t.brand_title}
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-zinc-400 leading-relaxed">
              {t.brand_sub}
            </p>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#0c0c0f] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
            <div className="space-y-4">
              <RigbyLogo className="h-9 sm:h-10 w-auto" />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-zinc-400">
                <span>{t.brand_usage}</span>
                <a
                  href="/logo.svg"
                  download="rigby-logo.svg"
                  className="font-medium text-white underline underline-offset-4 hover:text-zinc-300 transition-colors"
                >
                  {t.download_svg}
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 shrink-0">
              {SWATCHES.map((s) => (
                <button
                  key={s.hex}
                  type="button"
                  onClick={() => copySwatch(s.hex)}
                  className="flex items-center gap-3 rounded-lg border border-white/[0.08] bg-[#09090b] hover:border-white/20 transition-colors px-3.5 py-2.5 text-left cursor-pointer"
                >
                  <span
                    className={`h-6 w-6 rounded-md shrink-0 ${s.border ? "border border-white/20" : ""}`}
                    style={{ backgroundColor: s.hex }}
                  />
                  <span className="flex flex-col">
                    <span className="text-xs font-medium text-white">{s.name}</span>
                    <span className="font-mono text-[11px] text-zinc-400">
                      {copiedHex === s.hex ? t.copied : s.hex}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer id="contact" className="border-t border-white/[0.08] bg-[#09090b]">
        <div className="mx-auto max-w-6xl px-5 sm:px-6 py-14">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10">
            <div className="space-y-3">
              <a href="#top" aria-label="Rigby" className="inline-block">
                <RigbyLogo className="h-6 w-auto" />
              </a>
              <p className="text-sm text-zinc-400 leading-relaxed max-w-xs">{t.footer_desc}</p>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-3">
                {t.footer_privacy_group}
              </h4>
              <ul className="space-y-2 text-sm text-zinc-400">
                <li>
                  <a href="https://id.rigby.lol" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    RigbyID
                  </a>
                </li>
                <li>
                  <a href="https://search.rigby.lol" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    RigbySearch
                  </a>
                </li>
                <li>
                  <a href="https://github.com/Rigby-Foundation/Kage" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    Kage VPN Client
                  </a>
                </li>
                <li>
                  <a href="https://drop.rigby.lol" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    Rigby Drop
                  </a>
                </li>
                <li>
                  <a href="https://mail.rigby.lol" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    Rigby Mail
                  </a>
                </li>
                <li>
                  <a href="https://chess.rigby.lol" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    Rigby Chess
                  </a>
                </li>
                <li>
                  <a href="https://maps.rigby.lol" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    Rigby Maps
                  </a>
                </li>
                <li>
                  <a href="https://notes.rigby.lol" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    Rigby Notes
                  </a>
                </li>
                <li>
                  <a href="https://meet.rigby.lol" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    Rigby Meet
                  </a>
                </li>
                <li>
                  <a href="https://paste.rigby.lol" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    Rigby Paste
                  </a>
                </li>
                <li>
                  <a href="https://cal.rigby.lol" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    Rigby Calendar
                  </a>
                </li>
                <li>
                  <a href="https://github.com/Rigby-Foundation/sic" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    sic OS
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-3">
                {t.footer_projects}
              </h4>
              <ul className="space-y-2 text-sm text-zinc-400">
                <li>
                  <a href="https://rigbyhost.com" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    Rigby Host
                  </a>
                </li>
                <li>
                  <a href="https://rigbyhost.com/gdps" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    GDPS Directory
                  </a>
                </li>
                <li>
                  <a href="https://ctf.rigbyhost.com" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    Rigby CTF
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-3">
                {t.footer_contact}
              </h4>
              <ul className="space-y-2 text-sm text-zinc-400">
                <li>
                  <a href="/contacts" className="hover:text-white transition-colors">
                    {t.nav_contacts}
                  </a>
                </li>
                <li>
                  <a href="https://github.com/Rigby-Foundation" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    GitHub (Rigby-Foundation)
                  </a>
                </li>
                <li>
                  <a href="https://discord.com/users/1448104230836502633" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    Main Dev Discord
                  </a>
                </li>
                <li>
                  <a href="https://t.me/turborigby" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                    Main Dev Telegram
                  </a>
                </li>
                <li>
                  <a href="mailto:support@rigbyhost.com" className="hover:text-white transition-colors">
                    support@rigbyhost.com
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-12 pt-6 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-500">
            <span>© {new Date().getFullYear()} Rigby Foundation.</span>
            <span className="font-mono">rigby.lol</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
