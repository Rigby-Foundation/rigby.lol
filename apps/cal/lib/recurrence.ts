import type { CalendarEvent } from "./types";

export interface EventOccurrence {
  event: CalendarEvent;
  /** YYYY-MM-DD of this specific occurrence */
  dateKey: string;
}

export function toDateKey(d: Date): string {
  const yy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/**
 * Expands events (including recurring ones and multi-day spans) into concrete
 * YYYY-MM-DD occurrences within [rangeStart, rangeEnd] inclusive.
 */
export function expandEventsForRange(
  events: CalendarEvent[],
  rangeStart: Date,
  rangeEnd: Date
): Map<string, EventOccurrence[]> {
  const map = new Map<string, EventOccurrence[]>();
  const startMs = new Date(rangeStart.getFullYear(), rangeStart.getMonth(), rangeStart.getDate()).getTime();
  const endMs = new Date(rangeEnd.getFullYear(), rangeEnd.getMonth(), rangeEnd.getDate()).getTime();
  const DAY_MS = 86_400_000;

  const pushOcc = (key: string, ev: CalendarEvent) => {
    const arr = map.get(key);
    if (arr) arr.push({ event: ev, dateKey: key });
    else map.set(key, [{ event: ev, dateKey: key }]);
  };

  for (const ev of events) {
    const evStart = parseDateKey(ev.startDate);
    const evEnd = parseDateKey(ev.endDate || ev.startDate);
    const spanDays = Math.max(
      0,
      Math.min(31, Math.round((evEnd.getTime() - evStart.getTime()) / DAY_MS))
    );

    if (ev.recurrence === "none") {
      for (let d = 0; d <= spanDays; d++) {
        const cur = new Date(evStart.getTime() + d * DAY_MS);
        const ms = cur.getTime();
        if (ms >= startMs && ms <= endMs) {
          pushOcc(toDateKey(cur), ev);
        }
      }
      continue;
    }

    // Iterate occurrences starting from evStart until past rangeEnd
    let cur = new Date(evStart.getTime());
    let guard = 0;

    // Fast-forward daily/weekly occurrences if evStart is far before rangeStart
    if (cur.getTime() + spanDays * DAY_MS < startMs) {
      const diffDays = Math.floor((startMs - cur.getTime()) / DAY_MS);
      if (ev.recurrence === "daily") {
        cur = new Date(cur.getTime() + Math.max(0, diffDays - 1) * DAY_MS);
      } else if (ev.recurrence === "weekly") {
        const weeks = Math.floor(diffDays / 7);
        cur = new Date(cur.getTime() + Math.max(0, weeks - 1) * 7 * DAY_MS);
      } else if (ev.recurrence === "biweekly") {
        const step = Math.floor(diffDays / 14);
        cur = new Date(cur.getTime() + Math.max(0, step - 1) * 14 * DAY_MS);
      }
    }

    while (cur.getTime() <= endMs && guard < 400) {
      guard++;
      for (let d = 0; d <= spanDays; d++) {
        const dt = new Date(cur.getTime() + d * DAY_MS);
        const ms = dt.getTime();
        if (ms >= startMs && ms <= endMs) {
          pushOcc(toDateKey(dt), ev);
        }
      }
      if (ev.recurrence === "daily") {
        cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1);
      } else if (ev.recurrence === "weekly") {
        cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 7);
      } else if (ev.recurrence === "biweekly") {
        cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 14);
      } else if (ev.recurrence === "monthly") {
        cur = new Date(cur.getFullYear(), cur.getMonth() + 1, evStart.getDate());
      } else if (ev.recurrence === "yearly") {
        cur = new Date(cur.getFullYear() + 1, evStart.getMonth(), evStart.getDate());
      } else {
        break;
      }
    }
  }

  // Sort each day's events: allDay first, then by startTime
  for (const [, list] of map) {
    list.sort((a, b) => {
      if (a.event.allDay !== b.event.allDay) return a.event.allDay ? -1 : 1;
      return (a.event.startTime || "00:00").localeCompare(b.event.startTime || "00:00");
    });
  }

  return map;
}
