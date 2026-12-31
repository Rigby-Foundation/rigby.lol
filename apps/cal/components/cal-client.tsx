"use client";

import * as React from "react";
import {
  Bell,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  CloudOff,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  MapPin,
  Plus,
  Repeat,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  Video,
  X,
} from "lucide-react";
import { Checkbox } from "@rigby/ui/components/checkbox";
import { RigbyLogo } from "@rigby/ui/components/rigby-logo";
import {
  CATEGORIES,
  getCategoryMeta,
  type CalendarCategoryId,
  type CalendarEvent,
  type RecurrenceRule,
} from "@/lib/types";
import {
  createVaultVerifier,
  decodeInviteFragment,
  decryptJson,
  deriveVaultKey,
  encodeInviteFragment,
  encryptJson,
  generateSalt,
  verifyVaultKey,
} from "@/lib/crypto";
import { exportEventsToIcs, parseIcs } from "@/lib/ics";
import { expandEventsForRange, parseDateKey, toDateKey } from "@/lib/recurrence";

type Lang = "en" | "ru";
type ViewMode = "month" | "week" | "agenda";

interface RigbyUser {
  sub: string;
  username: string;
  name: string;
  email: string | null;
}

interface VaultInfo {
  exists: boolean;
  salt?: string;
  verifierIv?: string;
  verifierCt?: string;
}

const LOCAL_EVENTS_KEY = "rigby_cal_events_v1";
const SESSION_PASS_KEY = "rigby_cal_vault_pass_session";

const WEEKDAYS_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKDAYS_RU = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

const MONTHS_EN = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MONTHS_RU = [
  "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
  "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
];

const DICT: Record<Lang, Record<string, string>> = {
  en: {
    today: "Today",
    month: "Month",
    week: "Week",
    agenda: "Agenda",
    new_event: "New Event",
    calendars: "Calendars",
    import_ics: "Import .ics",
    export_ics: "Export .ics",
    search_ph: "Search events...",
    local_only: "Local storage",
    sign_in_sync: "Sign in with RigbyID for E2E cloud sync",
    vault_locked: "Encrypted sync locked",
    vault_setup: "Set up E2E Cloud Sync",
    vault_synced: "E2E Cloud Synced",
    unlock_vault: "Unlock Vault",
    setup_vault: "Create Vault",
    edit_event: "Edit Event",
    create_event: "New Event",
    title_ph: "Event title...",
    all_day: "All day",
    starts: "Starts",
    ends: "Ends",
    category: "Calendar",
    repeat: "Repeat",
    reminder: "Reminder",
    location_ph: "Location (optional)",
    attendees_ph: "Attendees (comma-separated emails)",
    notes_ph: "Notes or agenda...",
    add_meet: "Add Rigby Meet Room",
    join_meet: "Join Meet",
    share_link: "Share Invite",
    copied: "Copied",
    save: "Save Event",
    delete: "Delete",
    cancel: "Cancel",
    no_upcoming: "No upcoming events in the next 60 days.",
    invite_title: "Shared Calendar Invite",
    add_to_cal: "Add to My Calendar",
    download_ics: "Download .ics",
    rep_none: "Does not repeat",
    rep_daily: "Daily",
    rep_weekly: "Weekly",
    rep_biweekly: "Every 2 weeks",
    rep_monthly: "Monthly",
    rep_yearly: "Yearly",
  },
  ru: {
    today: "Сегодня",
    month: "Месяц",
    week: "Неделя",
    agenda: "Список",
    new_event: "Событие",
    calendars: "Календари",
    import_ics: "Импорт .ics",
    export_ics: "Экспорт .ics",
    search_ph: "Поиск событий...",
    local_only: "Локально",
    sign_in_sync: "Войдите через RigbyID для E2E-синхронизации",
    vault_locked: "Облако заблокировано",
    vault_setup: "Настроить E2E-облако",
    vault_synced: "E2E-облако активно",
    unlock_vault: "Разблокировать",
    setup_vault: "Создать хранилище",
    edit_event: "Редактировать",
    create_event: "Новое событие",
    title_ph: "Название события...",
    all_day: "Весь день",
    starts: "Начало",
    ends: "Конец",
    category: "Календарь",
    repeat: "Повтор",
    reminder: "Напоминание",
    location_ph: "Место (необязательно)",
    attendees_ph: "Участники (email через запятую)",
    notes_ph: "Заметки или повестка...",
    add_meet: "Добавить комнату Rigby Meet",
    join_meet: "Войти в Meet",
    share_link: "Приглашение",
    copied: "Скопировано",
    save: "Сохранить",
    delete: "Удалить",
    cancel: "Отмена",
    no_upcoming: "Нет событий в ближайшие 60 дней.",
    invite_title: "Приглашение в календарь",
    add_to_cal: "Добавить в мой календарь",
    download_ics: "Скачать .ics",
    rep_none: "Не повторять",
    rep_daily: "Ежедневно",
    rep_weekly: "Еженедельно",
    rep_biweekly: "Раз в 2 недели",
    rep_monthly: "Ежемесячно",
    rep_yearly: "Ежегодно",
  },
};

function startOfMondayWeek(d: Date): Date {
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + diff);
}

function getMonthGridDays(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const start = startOfMondayWeek(first);
  const days: Date[] = [];
  for (let i = 0; i < 42; i++) {
    days.push(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }
  return days;
}

function randomMeetSlug(): string {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  const arr = new Uint8Array(10);
  crypto.getRandomValues(arr);
  let out = "";
  for (let i = 0; i < arr.length; i++) {
    if (i === 3 || i === 7) out += "-";
    out += chars[arr[i] % chars.length];
  }
  return out;
}

function loadLocalEvents(): CalendarEvent[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_EVENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CalendarEvent[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalEvents(evs: CalendarEvent[]): void {
  try {
    window.localStorage.setItem(LOCAL_EVENTS_KEY, JSON.stringify(evs));
  } catch {
    // ignore
  }
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = (hhmm || "09:00").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function downloadText(filename: string, text: string, mime = "text/calendar;charset=utf-8") {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function CalendarClient() {
  const [lang, setLang] = React.useState<Lang>("en");
  const [user, setUser] = React.useState<RigbyUser | null>(null);
  const [vaultInfo, setVaultInfo] = React.useState<VaultInfo | null>(null);
  const [vaultKey, setVaultKey] = React.useState<CryptoKey | null>(null);
  const [showVaultModal, setShowVaultModal] = React.useState(false);
  const [vaultPass, setVaultPass] = React.useState("");
  const [vaultPassConfirm, setVaultPassConfirm] = React.useState("");
  const [vaultBusy, setVaultBusy] = React.useState(false);
  const [vaultErr, setVaultErr] = React.useState<string | null>(null);

  const [view, setView] = React.useState<ViewMode>("month");
  const [cursor, setCursor] = React.useState<Date>(() => new Date());
  const [events, setEvents] = React.useState<CalendarEvent[]>([]);
  const [visibleCats, setVisibleCats] = React.useState<Set<CalendarCategoryId>>(
    () => new Set(CATEGORIES.map((c) => c.id))
  );
  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusToast, setStatusToast] = React.useState<string | null>(null);

  // Modal state for creating / editing an event
  const [editing, setEditing] = React.useState<CalendarEvent | null>(null);
  const [isNewEvent, setIsNewEvent] = React.useState(false);
  const [attendeesInput, setAttendeesInput] = React.useState("");
  const [copiedInvite, setCopiedInvite] = React.useState(false);

  // Incoming shared invite preview
  const [incomingInvite, setIncomingInvite] = React.useState<Partial<CalendarEvent> | null>(null);

  const importInputRef = React.useRef<HTMLInputElement | null>(null);
  const notifiedRef = React.useRef<Set<string>>(new Set());

  const t = DICT[lang];
  const todayKey = toDateKey(new Date());

  const flashToast = React.useCallback((msg: string) => {
    setStatusToast(msg);
    window.setTimeout(() => setStatusToast((cur) => (cur === msg ? null : cur)), 2400);
  }, []);

  // Sync encrypted cloud events once vaultKey is available
  const syncFromCloud = React.useCallback(async (key: CryptoKey, localSnapshot: CalendarEvent[]) => {
    const res = await fetch("/api/events", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as {
      events: Array<{ id: string; iv: string; ct: string; updatedAt: number }>;
    };
    const byId = new Map<string, CalendarEvent>();
    for (const ev of localSnapshot) {
      byId.set(ev.id, ev);
    }
    const cloudIds = new Set<string>();
    for (const row of data.events) {
      cloudIds.add(row.id);
      try {
        const dec = await decryptJson<CalendarEvent>(key, { iv: row.iv, ct: row.ct });
        const existing = byId.get(dec.id);
        if (!existing || dec.updatedAt >= existing.updatedAt) {
          byId.set(dec.id, dec);
        }
      } catch {
        // skip corrupted blob
      }
    }
    const merged = Array.from(byId.values());
    setEvents(merged);
    saveLocalEvents(merged);

    // Push any local-only events up to the encrypted cloud vault
    for (const ev of localSnapshot) {
      if (!cloudIds.has(ev.id)) {
        const blob = await encryptJson(key, ev);
        await fetch("/api/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: ev.id, iv: blob.iv, ct: blob.ct, updatedAt: ev.updatedAt }),
        }).catch(() => {});
      }
    }
  }, []);

  // Initial boot: language, local events, URL invite/shortcuts, RigbyID session & vault
  React.useEffect(() => {
    const savedLang = window.localStorage.getItem("rigby_lang");
    if (savedLang === "ru" || savedLang === "en") setLang(savedLang);

    const local = loadLocalEvents();
    setEvents(local);

    const params = new URLSearchParams(window.location.search);
    const vParam = params.get("view");
    if (vParam === "month" || vParam === "week" || vParam === "agenda") setView(vParam);
    if (params.get("new") === "1") {
      const tk = toDateKey(new Date());
      setIsNewEvent(true);
      setAttendeesInput("");
      setEditing({
        id: crypto.randomUUID(),
        title: "",
        startDate: tk,
        startTime: "10:00",
        endDate: tk,
        endTime: "11:00",
        allDay: false,
        category: "personal",
        location: "",
        meetUrl: "",
        description: "",
        attendees: [],
        recurrence: "none",
        reminderMinutes: 15,
        updatedAt: Date.now(),
      });
    }

    const hash = window.location.hash;
    if (hash.startsWith("#invite=")) {
      const parsed = decodeInviteFragment(hash.slice("#invite=".length));
      if (parsed) setIncomingInvite(parsed);
    }

    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then(async (d: { authenticated?: boolean; user?: RigbyUser | null }) => {
        if (!d.authenticated || !d.user) return;
        setUser(d.user);
        const vr = await fetch("/api/vault", { cache: "no-store" });
        if (!vr.ok) return;
        const vi = (await vr.json()) as VaultInfo;
        setVaultInfo(vi);
        const cachedPass = window.sessionStorage.getItem(SESSION_PASS_KEY);
        if (vi.exists && vi.salt && vi.verifierIv && vi.verifierCt && cachedPass) {
          const derived = await deriveVaultKey(cachedPass, vi.salt);
          const ok = await verifyVaultKey(derived, { iv: vi.verifierIv, ct: vi.verifierCt });
          if (ok) {
            setVaultKey(derived);
            await syncFromCloud(derived, local);
          }
        }
      })
      .catch(() => {});
  }, [syncFromCloud]);

  // Keyboard shortcuts
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing || showVaultModal || incomingInvite) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "t" || e.key === "T") setCursor(new Date());
      else if (e.key === "m" || e.key === "M") setView("month");
      else if (e.key === "w" || e.key === "W") setView("week");
      else if (e.key === "a" || e.key === "A") setView("agenda");
      else if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        openNewEvent(toDateKey(cursor));
      } else if (e.key === "ArrowLeft") navigatePeriod(-1);
      else if (e.key === "ArrowRight") navigatePeriod(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, showVaultModal, incomingInvite, cursor, view]);

  // Browser notification reminder ticker (checks every 30s)
  React.useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    const tick = () => {
      if (Notification.permission !== "granted") return;
      const now = Date.now();
      const today = new Date();
      const expanded = expandEventsForRange(events, today, new Date(today.getTime() + 86_400_000));
      for (const [dateKey, list] of expanded) {
        for (const { event } of list) {
          if (event.allDay || !event.reminderMinutes) continue;
          const [y, m, d] = dateKey.split("-").map(Number);
          const [hh, mm] = (event.startTime || "09:00").split(":").map(Number);
          const startMs = new Date(y, m - 1, d, hh, mm).getTime();
          const notifyAt = startMs - event.reminderMinutes * 60_000;
          const notifKey = `${event.id}:${dateKey}:${event.reminderMinutes}`;
          if (now >= notifyAt && now < startMs + 60_000 && !notifiedRef.current.has(notifKey)) {
            notifiedRef.current.add(notifKey);
            new Notification(event.title, {
              body: `${event.startTime}${event.location ? ` · ${event.location}` : ""}${
                event.meetUrl ? " · Rigby Meet" : ""
              }`,
              icon: "/icon-192.png",
            });
          }
        }
      }
    };
    const timer = window.setInterval(tick, 30_000);
    return () => window.clearInterval(timer);
  }, [events]);

  const toggleLang = () => {
    const next: Lang = lang === "en" ? "ru" : "en";
    setLang(next);
    window.localStorage.setItem("rigby_lang", next);
  };

  const navigatePeriod = (dir: -1 | 1) => {
    setCursor((prev) => {
      if (view === "month") return new Date(prev.getFullYear(), prev.getMonth() + dir, 1);
      if (view === "week") return new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + dir * 7);
      return new Date(prev.getFullYear(), prev.getMonth() + dir, 1);
    });
  };

  const openNewEvent = (dateKey: string, startHour?: number) => {
    const h = typeof startHour === "number" ? startHour : 10;
    const startTime = `${String(h).padStart(2, "0")}:00`;
    const endTime = `${String(Math.min(23, h + 1)).padStart(2, "0")}:00`;
    setIsNewEvent(true);
    setAttendeesInput("");
    setCopiedInvite(false);
    setEditing({
      id: crypto.randomUUID(),
      title: "",
      startDate: dateKey,
      startTime,
      endDate: dateKey,
      endTime,
      allDay: false,
      category: "personal",
      location: "",
      meetUrl: "",
      description: "",
      attendees: [],
      recurrence: "none",
      reminderMinutes: 15,
      updatedAt: Date.now(),
    });
  };

  const openEditEvent = (ev: CalendarEvent) => {
    setIsNewEvent(false);
    setAttendeesInput(ev.attendees.join(", "));
    setCopiedInvite(false);
    setEditing({ ...ev });
  };

  const persistEvent = async (ev: CalendarEvent) => {
    const nextEv: CalendarEvent = { ...ev, updatedAt: Date.now() };
    setEvents((prev) => {
      const idx = prev.findIndex((p) => p.id === nextEv.id);
      const updated = idx >= 0 ? prev.map((p) => (p.id === nextEv.id ? nextEv : p)) : [...prev, nextEv];
      saveLocalEvents(updated);
      return updated;
    });
    if (vaultKey) {
      const blob = await encryptJson(vaultKey, nextEv);
      await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: nextEv.id, iv: blob.iv, ct: blob.ct, updatedAt: nextEv.updatedAt }),
      }).catch(() => {});
    }
  };

  const deleteEventById = async (id: string) => {
    setEvents((prev) => {
      const updated = prev.filter((p) => p.id !== id);
      saveLocalEvents(updated);
      return updated;
    });
    if (vaultKey) {
      await fetch(`/api/events?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
    }
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.title.trim()) return;
    if (
      editing.reminderMinutes > 0 &&
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "default"
    ) {
      Notification.requestPermission().catch(() => {});
    }
    const attendees = attendeesInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    await persistEvent({
      ...editing,
      title: editing.title.trim(),
      endDate: editing.endDate < editing.startDate ? editing.startDate : editing.endDate,
      attendees,
    });
    setEditing(null);
    flashToast(lang === "ru" ? "Событие сохранено" : "Event saved");
  };

  const handleVaultSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultPass.trim()) return;
    setVaultBusy(true);
    setVaultErr(null);
    try {
      if (!vaultInfo?.exists) {
        if (vaultPass.length < 6) {
          setVaultErr(lang === "ru" ? "Минимум 6 символов" : "Use at least 6 characters");
          return;
        }
        if (vaultPass !== vaultPassConfirm) {
          setVaultErr(lang === "ru" ? "Пароли не совпадают" : "Passphrases do not match");
          return;
        }
        const salt = generateSalt();
        const key = await deriveVaultKey(vaultPass, salt);
        const verifier = await createVaultVerifier(key);
        const res = await fetch("/api/vault", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ salt, verifierIv: verifier.iv, verifierCt: verifier.ct }),
        });
        if (!res.ok) throw new Error("Failed");
        window.sessionStorage.setItem(SESSION_PASS_KEY, vaultPass);
        setVaultInfo({ exists: true, salt, verifierIv: verifier.iv, verifierCt: verifier.ct });
        setVaultKey(key);
        setShowVaultModal(false);
        setVaultPass("");
        setVaultPassConfirm("");
        await syncFromCloud(key, events);
        flashToast(lang === "ru" ? "E2E-облако настроено и синхронизировано" : "E2E cloud vault synced");
      } else {
        if (!vaultInfo.salt || !vaultInfo.verifierIv || !vaultInfo.verifierCt) return;
        const key = await deriveVaultKey(vaultPass, vaultInfo.salt);
        const ok = await verifyVaultKey(key, {
          iv: vaultInfo.verifierIv,
          ct: vaultInfo.verifierCt,
        });
        if (!ok) {
          setVaultErr(lang === "ru" ? "Неверный пароль хранилища" : "Incorrect vault passphrase");
          return;
        }
        window.sessionStorage.setItem(SESSION_PASS_KEY, vaultPass);
        setVaultKey(key);
        setShowVaultModal(false);
        setVaultPass("");
        await syncFromCloud(key, events);
        flashToast(lang === "ru" ? "Хранилище разблокировано" : "Vault unlocked & synced");
      }
    } catch {
      setVaultErr("Vault error");
    } finally {
      setVaultBusy(false);
    }
  };

  const handleImportIcs = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const imported = parseIcs(text);
    if (imported.length === 0) {
      flashToast(lang === "ru" ? "В файле .ics нет событий" : "No events found in .ics file");
      return;
    }
    for (const ev of imported) {
      await persistEvent(ev);
    }
    flashToast(
      lang === "ru"
        ? `Импортировано событий: ${imported.length}`
        : `Imported ${imported.length} event${imported.length === 1 ? "" : "s"}`
    );
  };

  const handleExportAllIcs = () => {
    const ics = exportEventsToIcs(events);
    downloadText("rigby-calendar.ics", ics);
    flashToast(lang === "ru" ? "Календарь экспортирован (.ics)" : "Exported rigby-calendar.ics");
  };

  const handleAcceptInvite = async () => {
    if (!incomingInvite || !incomingInvite.title || !incomingInvite.startDate) return;
    const ev: CalendarEvent = {
      id: crypto.randomUUID(),
      title: incomingInvite.title,
      startDate: incomingInvite.startDate,
      startTime: incomingInvite.startTime || "10:00",
      endDate: incomingInvite.endDate || incomingInvite.startDate,
      endTime: incomingInvite.endTime || "11:00",
      allDay: Boolean(incomingInvite.allDay),
      category: incomingInvite.category || "personal",
      location: incomingInvite.location || "",
      meetUrl: incomingInvite.meetUrl || "",
      description: incomingInvite.description || "",
      attendees: [],
      recurrence: incomingInvite.recurrence || "none",
      reminderMinutes: 15,
      updatedAt: Date.now(),
    };
    await persistEvent(ev);
    setIncomingInvite(null);
    window.history.replaceState(null, "", window.location.pathname);
    setCursor(parseDateKey(ev.startDate));
    flashToast(lang === "ru" ? "Приглашение добавлено" : "Invite added to your calendar");
  };

  const handleSignOut = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    window.sessionStorage.removeItem(SESSION_PASS_KEY);
    setUser(null);
    setVaultInfo(null);
    setVaultKey(null);
  };

  const filteredEvents = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (!visibleCats.has(ev.category)) return false;
      if (!q) return true;
      return (
        ev.title.toLowerCase().includes(q) ||
        ev.location.toLowerCase().includes(q) ||
        ev.description.toLowerCase().includes(q)
      );
    });
  }, [events, visibleCats, searchQuery]);

  const monthDays = React.useMemo(
    () => getMonthGridDays(cursor.getFullYear(), cursor.getMonth()),
    [cursor]
  );

  const weekDays = React.useMemo(() => {
    const mon = startOfMondayWeek(cursor);
    return Array.from({ length: 7 }, (_, i) => new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i));
  }, [cursor]);

  const visibleRange = React.useMemo(() => {
    if (view === "month") return { start: monthDays[0], end: monthDays[monthDays.length - 1] };
    if (view === "week") return { start: weekDays[0], end: weekDays[6] };
    const s = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
    const e = new Date(s.getTime() + 60 * 86_400_000);
    return { start: s, end: e };
  }, [view, monthDays, weekDays, cursor]);

  const occMap = React.useMemo(
    () => expandEventsForRange(filteredEvents, visibleRange.start, visibleRange.end),
    [filteredEvents, visibleRange]
  );

  const agendaDays = React.useMemo(() => {
    if (view !== "agenda") return [];
    const entries = Array.from(occMap.entries()).sort(([a], [b]) => a.localeCompare(b));
    return entries;
  }, [view, occMap]);

  const weekdays = lang === "ru" ? WEEKDAYS_RU : WEEKDAYS_EN;
  const months = lang === "ru" ? MONTHS_RU : MONTHS_EN;
  const periodTitle =
    view === "week"
      ? `${months[weekDays[0].getMonth()].slice(0, 3)} ${weekDays[0].getDate()} – ${
          months[weekDays[6].getMonth()].slice(0, 3)
        } ${weekDays[6].getDate()}, ${weekDays[6].getFullYear()}`
      : `${months[cursor.getMonth()]} ${cursor.getFullYear()}`;

  const nowDate = new Date();
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();

  return (
    <div className="min-h-screen flex flex-col bg-[#09090b] text-zinc-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#09090b]/90 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-4 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <a href="https://rigby.lol" className="hover:opacity-90 shrink-0">
              <RigbyLogo className="h-5 w-auto" />
            </a>
            <span className="text-zinc-600">/</span>
            <span className="font-semibold text-sm tracking-tight flex items-center gap-1.5 shrink-0">
              <CalendarIcon className="w-4 h-4 text-[#FF5A1F]" />
              <span className="hidden sm:inline">Calendar</span>
            </span>

            <div className="hidden md:flex items-center gap-1.5 ml-3">
              <button
                type="button"
                onClick={() => setCursor(new Date())}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] cursor-pointer"
              >
                {t.today}
              </button>
              <button
                type="button"
                onClick={() => navigatePeriod(-1)}
                className="p-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => navigatePeriod(1)}
                className="p-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <h1 className="text-sm font-semibold ml-2 text-zinc-100 whitespace-nowrap">
                {periodTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Search */}
            <div className="relative hidden lg:block">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.search_ph}
                className="pl-8 pr-3 py-1.5 w-44 rounded-lg border border-white/[0.08] bg-[#111114] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#FF5A1F]/60"
              />
            </div>

            {/* View Switcher */}
            <div className="inline-flex rounded-lg border border-white/[0.08] bg-white/[0.02] p-0.5">
              {(["month", "week", "agenda"] as ViewMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setView(m)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    view === m
                      ? "bg-[#FF5A1F] text-white"
                      : "text-zinc-400 hover:text-zinc-100"
                  }`}
                >
                  {t[m]}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => openNewEvent(toDateKey(cursor))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#FF5A1F] hover:bg-[#e84f17] text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.new_event}</span>
            </button>

            <button
              type="button"
              onClick={toggleLang}
              className="px-2 py-1.5 rounded-lg text-xs font-mono border border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.07] cursor-pointer"
            >
              {lang.toUpperCase()}
            </button>

            {user ? (
              <button
                type="button"
                onClick={handleSignOut}
                title={`@${user.username}`}
                className="p-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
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

      {/* Mobile period bar */}
      <div className="md:hidden px-4 py-2 border-b border-white/[0.06] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => navigatePeriod(-1)}
            className="p-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03]"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => navigatePeriod(1)}
            className="p-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03]"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <span className="text-sm font-semibold ml-1">{periodTitle}</span>
        </div>
        <button
          type="button"
          onClick={() => setCursor(new Date())}
          className="px-2.5 py-1 rounded-lg text-xs border border-white/[0.08] bg-white/[0.03]"
        >
          {t.today}
        </button>
      </div>

      {/* Main Layout */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 py-5 flex flex-col lg:flex-row gap-5">
        {/* Left Sidebar */}
        <aside className="w-full lg:w-64 shrink-0 space-y-4">
          {/* Mini Month Calendar */}
          <div className="p-3.5 rounded-xl border border-white/[0.08] bg-[#111114] space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold text-zinc-200">
              <span>
                {months[cursor.getMonth()]} {cursor.getFullYear()}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))
                  }
                  className="p-1 rounded hover:bg-white/[0.07] cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))
                  }
                  className="p-1 rounded hover:bg-white/[0.07] cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-7 text-center text-[10px] font-mono text-zinc-500">
              {weekdays.map((wd) => (
                <div key={wd} className="py-0.5">
                  {wd.slice(0, 2)}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center text-[11px]">
              {monthDays.map((d) => {
                const k = toDateKey(d);
                const isToday = k === todayKey;
                const inMonth = d.getMonth() === cursor.getMonth();
                const hasEvents = (occMap.get(k)?.length ?? 0) > 0;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setCursor(d)}
                    className={`relative h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                      isToday
                        ? "bg-[#FF5A1F] text-white font-semibold"
                        : inMonth
                          ? "text-zinc-200 hover:bg-white/[0.07]"
                          : "text-zinc-600 hover:bg-white/[0.04]"
                    }`}
                  >
                    {d.getDate()}
                    {hasEvents && !isToday && (
                      <span className="w-1 h-1 rounded-full bg-[#FF5A1F] absolute bottom-0.5" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Calendar Categories */}
          <div className="p-3.5 rounded-xl border border-white/[0.08] bg-[#111114] space-y-2.5">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              {t.calendars}
            </h2>
            <div className="space-y-1.5">
              {CATEGORIES.map((cat) => {
                const checked = visibleCats.has(cat.id);
                return (
                  <label
                    key={cat.id}
                    htmlFor={`cal-cat-${cat.id}`}
                    className="flex items-center gap-2.5 text-xs text-zinc-200 cursor-pointer select-none py-0.5"
                  >
                    <Checkbox
                      id={`cal-cat-${cat.id}`}
                      checked={checked}
                      onCheckedChange={() => {
                        setVisibleCats((prev) => {
                          const next = new Set(prev);
                          if (next.has(cat.id)) next.delete(cat.id);
                          else next.add(cat.id);
                          return next;
                        });
                      }}
                    />
                    <span className={`w-2.5 h-2.5 rounded-full ${cat.dot}`} />
                    <span>{lang === "ru" ? cat.labelRu : cat.labelEn}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* E2E Cloud Sync Card */}
          <div className="p-3.5 rounded-xl border border-white/[0.08] bg-[#111114] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                E2E Sync
              </span>
              {vaultKey ? (
                <Cloud className="w-4 h-4 text-emerald-400" />
              ) : (
                <CloudOff className="w-4 h-4 text-zinc-500" />
              )}
            </div>
            {!user ? (
              <div className="space-y-2">
                <p className="text-xs text-zinc-400 leading-relaxed">{t.sign_in_sync}</p>
                <a
                  href="/api/auth/rigby/start"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-100"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#FF5A1F]" />
                  Sign in with RigbyID
                </a>
              </div>
            ) : vaultKey ? (
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs text-emerald-400 font-medium">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{t.vault_synced}</span>
                </div>
                <p className="text-[11px] font-mono text-zinc-500">
                  @{user.username} · AES-256-GCM
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-zinc-400">
                  {vaultInfo?.exists ? t.vault_locked : t.vault_setup}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setVaultErr(null);
                    setShowVaultModal(true);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#FF5A1F] hover:bg-[#e84f17] text-white cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {vaultInfo?.exists ? t.unlock_vault : t.setup_vault}
                </button>
              </div>
            )}
          </div>

          {/* .ics Import / Export */}
          <div className="grid grid-cols-2 gap-2">
            <input
              ref={importInputRef}
              type="file"
              accept=".ics,text/calendar"
              className="hidden"
              onChange={(e) => handleImportIcs(e.target.files?.[0] ?? null)}
            />
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-white/[0.08] bg-[#111114] hover:bg-white/[0.06] text-xs text-zinc-300 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {t.import_ics}
            </button>
            <button
              type="button"
              onClick={handleExportAllIcs}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-white/[0.08] bg-[#111114] hover:bg-white/[0.06] text-xs text-zinc-300 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {t.export_ics}
            </button>
          </div>
        </aside>

        {/* Main Calendar Surface */}
        <main className="flex-1 min-w-0">
          {view === "month" && (
            <div className="rounded-xl border border-white/[0.08] bg-[#0e0e11] overflow-hidden">
              <div className="grid grid-cols-7 border-b border-white/[0.08] bg-[#111114]">
                {weekdays.map((wd) => (
                  <div
                    key={wd}
                    className="py-2 px-2 text-center text-[11px] font-mono uppercase tracking-wider text-zinc-500"
                  >
                    {wd}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 auto-rows-[minmax(108px,1fr)]">
                {monthDays.map((d) => {
                  const key = toDateKey(d);
                  const isToday = key === todayKey;
                  const inMonth = d.getMonth() === cursor.getMonth();
                  const dayOccs = occMap.get(key) || [];
                  return (
                    <div
                      key={key}
                      onClick={() => openNewEvent(key)}
                      className={`border-r border-b border-white/[0.06] p-1.5 transition-colors cursor-pointer hover:bg-white/[0.025] flex flex-col gap-1 ${
                        inMonth ? "" : "bg-black/25 opacity-55"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-xs font-mono w-6 h-6 rounded-full flex items-center justify-center ${
                            isToday
                              ? "bg-[#FF5A1F] text-white font-semibold"
                              : "text-zinc-300"
                          }`}
                        >
                          {d.getDate()}
                        </span>
                      </div>
                      <div className="space-y-1 overflow-hidden">
                        {dayOccs.slice(0, 3).map(({ event }) => {
                          const cm = getCategoryMeta(event.category);
                          return (
                            <button
                              key={`${event.id}-${key}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditEvent(event);
                              }}
                              className={`w-full text-left px-1.5 py-0.5 rounded border text-[11px] truncate flex items-center gap-1 cursor-pointer hover:brightness-110 ${cm.pillBg} ${cm.pillText} ${cm.pillBorder}`}
                            >
                              {!event.allDay && (
                                <span className="font-mono text-[10px] opacity-80 shrink-0">
                                  {event.startTime}
                                </span>
                              )}
                              <span className="truncate font-medium">{event.title}</span>
                              {event.meetUrl && <Video className="w-2.5 h-2.5 shrink-0 ml-auto" />}
                            </button>
                          );
                        })}
                        {dayOccs.length > 3 && (
                          <div className="text-[10px] font-mono text-zinc-500 px-1">
                            +{dayOccs.length - 3} more
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {view === "week" && (
            <div className="rounded-xl border border-white/[0.08] bg-[#0e0e11] overflow-x-auto">
              <div className="min-w-[700px]">
                {/* Day Headers */}
                <div className="grid grid-cols-[56px_repeat(7,1fr)] border-b border-white/[0.08] bg-[#111114]">
                  <div className="p-2 border-r border-white/[0.06]" />
                  {weekDays.map((d, i) => {
                    const k = toDateKey(d);
                    const isToday = k === todayKey;
                    const allDayList = (occMap.get(k) || []).filter((o) => o.event.allDay);
                    return (
                      <div key={k} className="p-2 border-r border-white/[0.06] space-y-1">
                        <div className="text-center">
                          <div className="text-[10px] font-mono uppercase text-zinc-500">
                            {weekdays[i]}
                          </div>
                          <div
                            className={`text-sm font-semibold mx-auto w-7 h-7 rounded-full flex items-center justify-center mt-0.5 ${
                              isToday ? "bg-[#FF5A1F] text-white" : "text-zinc-200"
                            }`}
                          >
                            {d.getDate()}
                          </div>
                        </div>
                        {allDayList.map(({ event }) => {
                          const cm = getCategoryMeta(event.category);
                          return (
                            <button
                              key={event.id}
                              type="button"
                              onClick={() => openEditEvent(event)}
                              className={`w-full text-left px-1.5 py-0.5 rounded border text-[10px] truncate cursor-pointer ${cm.pillBg} ${cm.pillText} ${cm.pillBorder}`}
                            >
                              {event.title}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>

                {/* Hourly Grid 06:00–23:00 */}
                <div className="relative grid grid-cols-[56px_repeat(7,1fr)]">
                  {/* Hour Labels */}
                  <div>
                    {Array.from({ length: 18 }, (_, i) => i + 6).map((h) => (
                      <div
                        key={h}
                        className="h-14 pr-2 text-right text-[10px] font-mono text-zinc-500 border-b border-r border-white/[0.05] pt-1"
                      >
                        {String(h).padStart(2, "0")}:00
                      </div>
                    ))}
                  </div>

                  {/* 7 Day Columns */}
                  {weekDays.map((d) => {
                    const k = toDateKey(d);
                    const isToday = k === todayKey;
                    const timed = (occMap.get(k) || []).filter((o) => !o.event.allDay);
                    return (
                      <div key={k} className="relative border-r border-white/[0.05]">
                        {Array.from({ length: 18 }, (_, i) => i + 6).map((h) => (
                          <div
                            key={h}
                            onClick={() => openNewEvent(k, h)}
                            className="h-14 border-b border-white/[0.05] hover:bg-white/[0.025] cursor-pointer"
                          />
                        ))}

                        {/* Live Now Line */}
                        {isToday && nowMinutes >= 360 && nowMinutes <= 24 * 60 && (
                          <div
                            style={{ top: `${((nowMinutes - 360) / 60) * 56}px` }}
                            className="absolute left-0 right-0 h-[2px] bg-[#FF5A1F] pointer-events-none z-10"
                          >
                            <span className="w-2 h-2 rounded-full bg-[#FF5A1F] absolute -left-1 -top-[3px]" />
                          </div>
                        )}

                        {/* Timed Events */}
                        {timed.map(({ event }) => {
                          const cm = getCategoryMeta(event.category);
                          const startM = Math.max(360, timeToMinutes(event.startTime));
                          const endM = Math.max(startM + 30, timeToMinutes(event.endTime));
                          const topPx = ((startM - 360) / 60) * 56;
                          const heightPx = Math.max(24, ((endM - startM) / 60) * 56);
                          return (
                            <button
                              key={event.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditEvent(event);
                              }}
                              style={{ top: `${topPx}px`, height: `${heightPx}px` }}
                              className={`absolute left-1 right-1 rounded-md border px-1.5 py-1 text-left overflow-hidden z-20 cursor-pointer hover:brightness-110 ${cm.pillBg} ${cm.pillText} ${cm.pillBorder}`}
                            >
                              <div className="text-[10px] font-mono opacity-85 truncate">
                                {event.startTime}–{event.endTime}
                              </div>
                              <div className="text-[11px] font-semibold truncate">
                                {event.title}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {view === "agenda" && (
            <div className="space-y-3">
              {agendaDays.length === 0 ? (
                <div className="p-12 rounded-xl border border-white/[0.08] bg-[#111114] text-center space-y-3">
                  <CalendarIcon className="w-8 h-8 text-zinc-600 mx-auto" />
                  <p className="text-sm text-zinc-400">{t.no_upcoming}</p>
                  <button
                    type="button"
                    onClick={() => openNewEvent(todayKey)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FF5A1F] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t.new_event}
                  </button>
                </div>
              ) : (
                agendaDays.map(([dateKey, occs]) => {
                  const dt = parseDateKey(dateKey);
                  const isToday = dateKey === todayKey;
                  return (
                    <div
                      key={dateKey}
                      className="rounded-xl border border-white/[0.08] bg-[#111114] overflow-hidden"
                    >
                      <div className="px-4 py-2.5 border-b border-white/[0.06] flex items-center justify-between bg-white/[0.015]">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-xs font-semibold ${
                              isToday ? "text-[#FF5A1F]" : "text-zinc-200"
                            }`}
                          >
                            {weekdays[(dt.getDay() + 6) % 7]}, {months[dt.getMonth()]} {dt.getDate()},{" "}
                            {dt.getFullYear()}
                          </span>
                          {isToday && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[#FF5A1F]/15 text-[#FF7A45]">
                              {t.today}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => openNewEvent(dateKey)}
                          className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="divide-y divide-white/[0.05]">
                        {occs.map(({ event }) => {
                          const cm = getCategoryMeta(event.category);
                          return (
                            <div
                              key={`${event.id}-${dateKey}`}
                              onClick={() => openEditEvent(event)}
                              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-white/[0.025] cursor-pointer"
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <span className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${cm.dot}`} />
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-zinc-100 truncate">
                                    {event.title}
                                  </div>
                                  <div className="text-xs font-mono text-zinc-400 flex items-center gap-3 flex-wrap mt-0.5">
                                    <span className="inline-flex items-center gap-1">
                                      <Clock className="w-3 h-3" />
                                      {event.allDay
                                        ? t.all_day
                                        : `${event.startTime} – ${event.endTime}`}
                                    </span>
                                    {event.location && (
                                      <span className="inline-flex items-center gap-1">
                                        <MapPin className="w-3 h-3" />
                                        {event.location}
                                      </span>
                                    )}
                                    {event.recurrence !== "none" && (
                                      <span className="inline-flex items-center gap-1 text-zinc-500">
                                        <Repeat className="w-3 h-3" />
                                        {event.recurrence}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div
                                className="flex items-center gap-2 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {event.meetUrl && (
                                  <a
                                    href={event.meetUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25"
                                  >
                                    <Video className="w-3.5 h-3.5" />
                                    {t.join_meet}
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </main>
      </div>

      {/* ================= EVENT EDITOR MODAL ================= */}
      {editing && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditing(null)}
        >
          <form
            onSubmit={handleSaveModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-white/[0.1] bg-[#111114] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-100">
                {isNewEvent ? t.create_event : t.edit_event}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <input
                type="text"
                required
                autoFocus
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                placeholder={t.title_ph}
                className="w-full px-3 py-2.5 rounded-lg border border-white/[0.1] bg-[#09090b] text-sm font-medium text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#FF5A1F]/60"
              />

              {/* All-day + Date/Time */}
              <div className="space-y-2.5">
                <label
                  htmlFor="cal-event-allday"
                  className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none"
                >
                  <Checkbox
                    id="cal-event-allday"
                    checked={editing.allDay}
                    onCheckedChange={(v) => setEditing({ ...editing, allDay: v === true })}
                  />
                  {t.all_day}
                </label>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-[11px] text-zinc-500">{t.starts}</span>
                    <input
                      type="date"
                      value={editing.startDate}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          startDate: e.target.value,
                          endDate: editing.endDate < e.target.value ? e.target.value : editing.endDate,
                        })
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs font-mono text-zinc-100"
                    />
                  </label>
                  {!editing.allDay && (
                    <label className="space-y-1">
                      <span className="text-[11px] text-zinc-500">&nbsp;</span>
                      <input
                        type="time"
                        value={editing.startTime}
                        onChange={(e) => setEditing({ ...editing, startTime: e.target.value })}
                        className="w-full px-2.5 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs font-mono text-zinc-100"
                      />
                    </label>
                  )}
                  <label className="space-y-1">
                    <span className="text-[11px] text-zinc-500">{t.ends}</span>
                    <input
                      type="date"
                      value={editing.endDate}
                      onChange={(e) => setEditing({ ...editing, endDate: e.target.value })}
                      className="w-full px-2.5 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs font-mono text-zinc-100"
                    />
                  </label>
                  {!editing.allDay && (
                    <label className="space-y-1">
                      <span className="text-[11px] text-zinc-500">&nbsp;</span>
                      <input
                        type="time"
                        value={editing.endTime}
                        onChange={(e) => setEditing({ ...editing, endTime: e.target.value })}
                        className="w-full px-2.5 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs font-mono text-zinc-100"
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* Category + Recurrence + Reminder */}
              <div className="grid grid-cols-3 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-500">{t.category}</span>
                  <select
                    value={editing.category}
                    onChange={(e) =>
                      setEditing({ ...editing, category: e.target.value as CalendarCategoryId })
                    }
                    className="w-full px-2 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs text-zinc-100"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {lang === "ru" ? c.labelRu : c.labelEn}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-500 flex items-center gap-1">
                    <Repeat className="w-3 h-3" /> {t.repeat}
                  </span>
                  <select
                    value={editing.recurrence}
                    onChange={(e) =>
                      setEditing({ ...editing, recurrence: e.target.value as RecurrenceRule })
                    }
                    className="w-full px-2 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs text-zinc-100"
                  >
                    <option value="none">{t.rep_none}</option>
                    <option value="daily">{t.rep_daily}</option>
                    <option value="weekly">{t.rep_weekly}</option>
                    <option value="biweekly">{t.rep_biweekly}</option>
                    <option value="monthly">{t.rep_monthly}</option>
                    <option value="yearly">{t.rep_yearly}</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-500 flex items-center gap-1">
                    <Bell className="w-3 h-3" /> {t.reminder}
                  </span>
                  <select
                    value={editing.reminderMinutes}
                    onChange={(e) =>
                      setEditing({ ...editing, reminderMinutes: Number(e.target.value) })
                    }
                    className="w-full px-2 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs text-zinc-100"
                  >
                    <option value={0}>None</option>
                    <option value={5}>5 min</option>
                    <option value={15}>15 min</option>
                    <option value={30}>30 min</option>
                    <option value={60}>1 hour</option>
                  </select>
                </label>
              </div>

              {/* Rigby Meet Integration */}
              <div className="space-y-1.5">
                {editing.meetUrl ? (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10">
                    <a
                      href={editing.meetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-mono text-emerald-300 hover:underline flex items-center gap-1.5 truncate"
                    >
                      <Video className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{editing.meetUrl}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setEditing({ ...editing, meetUrl: "" })}
                      className="text-zinc-400 hover:text-rose-400 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setEditing({
                        ...editing,
                        meetUrl: `https://meet.rigby.lol/${randomMeetSlug()}`,
                      })
                    }
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-dashed border-white/[0.14] bg-white/[0.02] hover:bg-white/[0.05] text-xs font-medium text-zinc-200 cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5 text-emerald-400" />
                    {t.add_meet}
                  </button>
                )}
              </div>

              {/* Location & Attendees */}
              <div className="space-y-2.5">
                <div className="relative">
                  <MapPin className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={editing.location}
                    onChange={(e) => setEditing({ ...editing, location: e.target.value })}
                    placeholder={t.location_ph}
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#FF5A1F]/60"
                  />
                </div>
                <div className="relative">
                  <Users className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={attendeesInput}
                    onChange={(e) => setAttendeesInput(e.target.value)}
                    placeholder={t.attendees_ph}
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#FF5A1F]/60"
                  />
                </div>
                <textarea
                  rows={3}
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  placeholder={t.notes_ph}
                  className="w-full px-3 py-2 rounded-lg border border-white/[0.08] bg-[#09090b] text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#FF5A1F]/60 resize-none"
                />
              </div>

              {/* Share / .ics actions for existing events */}
              {!isNewEvent && (
                <div className="flex items-center gap-2 pt-1 flex-wrap">
                  <button
                    type="button"
                    onClick={async () => {
                      const url = `${window.location.origin}/#invite=${encodeInviteFragment(editing)}`;
                      try {
                        await navigator.clipboard.writeText(url);
                        setCopiedInvite(true);
                        window.setTimeout(() => setCopiedInvite(false), 1500);
                      } catch {
                        // ignore
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] text-xs text-zinc-200 cursor-pointer"
                  >
                    {copiedInvite ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5" />
                    )}
                    {copiedInvite ? t.copied : t.share_link}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const ics = exportEventsToIcs([editing]);
                      const safe = editing.title.replace(/[^a-zA-Z0-9._-]/g, "_") || "event";
                      downloadText(`${safe}.ics`, ics);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] text-xs text-zinc-200 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {t.download_ics}
                  </button>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-white/[0.08] flex items-center justify-between gap-2 bg-white/[0.015]">
              {!isNewEvent ? (
                <button
                  type="button"
                  onClick={async () => {
                    await deleteEventById(editing.id);
                    setEditing(null);
                    flashToast(lang === "ru" ? "Событие удалено" : "Event deleted");
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-rose-300 border border-rose-500/25 bg-rose-500/10 hover:bg-rose-500/20 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t.delete}
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] text-zinc-300 cursor-pointer"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#FF5A1F] hover:bg-[#e84f17] text-white cursor-pointer"
                >
                  {t.save}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ================= E2E VAULT MODAL ================= */}
      {showVaultModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowVaultModal(false)}
        >
          <form
            onSubmit={handleVaultSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#111114] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FF5A1F]/15 border border-[#FF5A1F]/30 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5 text-[#FF5A1F]" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-zinc-100">
                  {vaultInfo?.exists ? t.unlock_vault : t.setup_vault}
                </h2>
                <p className="text-xs text-zinc-400">
                  PBKDF2-SHA256 + AES-256-GCM · Server never sees your schedule.
                </p>
              </div>
            </div>

            <input
              type="password"
              required
              autoFocus
              value={vaultPass}
              onChange={(e) => setVaultPass(e.target.value)}
              placeholder="Vault passphrase..."
              className="w-full px-3 py-2.5 rounded-lg border border-white/[0.1] bg-[#09090b] text-sm text-zinc-100 focus:outline-none focus:border-[#FF5A1F]/60"
            />
            {!vaultInfo?.exists && (
              <input
                type="password"
                required
                value={vaultPassConfirm}
                onChange={(e) => setVaultPassConfirm(e.target.value)}
                placeholder="Confirm vault passphrase..."
                className="w-full px-3 py-2.5 rounded-lg border border-white/[0.1] bg-[#09090b] text-sm text-zinc-100 focus:outline-none focus:border-[#FF5A1F]/60"
              />
            )}
            {vaultErr && <p className="text-xs text-rose-400">{vaultErr}</p>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowVaultModal(false)}
                className="px-3.5 py-2 rounded-lg text-xs border border-white/[0.08] bg-white/[0.03] text-zinc-300 cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={vaultBusy}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#FF5A1F] hover:bg-[#e84f17] text-white cursor-pointer disabled:opacity-50"
              >
                {vaultInfo?.exists ? t.unlock_vault : t.setup_vault}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= SHARED INVITE MODAL ================= */}
      {incomingInvite && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIncomingInvite(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[#FF5A1F]/30 bg-[#111114] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#FF7A45]">
                {t.invite_title}
              </span>
              <button
                type="button"
                onClick={() => setIncomingInvite(null)}
                className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-zinc-100">{incomingInvite.title}</h2>
              <div className="text-xs font-mono text-zinc-400 flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-[#FF5A1F]" />
                <span>
                  {incomingInvite.startDate}
                  {!incomingInvite.allDay &&
                    ` · ${incomingInvite.startTime || "10:00"} – ${incomingInvite.endTime || "11:00"}`}
                </span>
              </div>
              {incomingInvite.location && (
                <div className="text-xs text-zinc-400 flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{incomingInvite.location}</span>
                </div>
              )}
              {incomingInvite.meetUrl && (
                <a
                  href={incomingInvite.meetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-300 hover:underline"
                >
                  <Video className="w-3.5 h-3.5" />
                  {incomingInvite.meetUrl}
                </a>
              )}
              {incomingInvite.description && (
                <p className="text-xs text-zinc-300 pt-1 whitespace-pre-wrap">
                  {incomingInvite.description}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleAcceptInvite}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#FF5A1F] hover:bg-[#e84f17] text-white cursor-pointer"
              >
                {t.add_to_cal}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {statusToast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl border border-white/[0.12] bg-[#18181b] text-xs font-medium text-zinc-100 shadow-xl">
          {statusToast}
        </div>
      )}
    </div>
  );
}
