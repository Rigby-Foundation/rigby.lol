import type { CalendarEvent, RecurrenceRule } from "./types";

function escapeIcsText(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function unescapeIcsText(s: string): string {
  return s
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

function formatIcsDate(dateStr: string): string {
  return dateStr.replace(/-/g, "");
}

function formatIcsDateTime(dateStr: string, timeStr: string): string {
  const d = dateStr.replace(/-/g, "");
  const t = (timeStr || "09:00").replace(/:/g, "") + "00";
  return `${d}T${t}`;
}

function addOneDay(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d + 1);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function recurrenceToRrule(r: RecurrenceRule): string | null {
  switch (r) {
    case "daily":
      return "FREQ=DAILY";
    case "weekly":
      return "FREQ=WEEKLY";
    case "biweekly":
      return "FREQ=WEEKLY;INTERVAL=2";
    case "monthly":
      return "FREQ=MONTHLY";
    case "yearly":
      return "FREQ=YEARLY";
    default:
      return null;
  }
}

export function exportEventsToIcs(events: CalendarEvent[]): string {
  const nowStamp = new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Rigby Foundation//Rigby Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  for (const ev of events) {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${ev.id}@cal.rigby.lol`);
    lines.push(`DTSTAMP:${nowStamp}`);
    if (ev.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${formatIcsDate(ev.startDate)}`);
      lines.push(`DTEND;VALUE=DATE:${formatIcsDate(addOneDay(ev.endDate || ev.startDate))}`);
    } else {
      lines.push(`DTSTART:${formatIcsDateTime(ev.startDate, ev.startTime)}`);
      lines.push(`DTEND:${formatIcsDateTime(ev.endDate || ev.startDate, ev.endTime || ev.startTime)}`);
    }
    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    const descParts: string[] = [];
    if (ev.description) descParts.push(ev.description);
    if (ev.meetUrl) descParts.push(`Rigby Meet: ${ev.meetUrl}`);
    if (descParts.length > 0) {
      lines.push(`DESCRIPTION:${escapeIcsText(descParts.join("\n\n"))}`);
    }
    if (ev.location || ev.meetUrl) {
      lines.push(`LOCATION:${escapeIcsText(ev.location || ev.meetUrl)}`);
    }
    if (ev.meetUrl) {
      lines.push(`URL:${ev.meetUrl}`);
    }
    lines.push(`CATEGORIES:${ev.category.toUpperCase()}`);
    const rrule = recurrenceToRrule(ev.recurrence);
    if (rrule) lines.push(`RRULE:${rrule}`);
    for (const att of ev.attendees) {
      const clean = att.trim();
      if (clean) lines.push(`ATTENDEE:mailto:${clean}`);
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

function parseIcsDateProp(val: string): { date: string; time: string; allDay: boolean } | null {
  const clean = val.trim();
  const mDate = /^(\d{4})(\d{2})(\d{2})$/.exec(clean);
  if (mDate) {
    return { date: `${mDate[1]}-${mDate[2]}-${mDate[3]}`, time: "09:00", allDay: true };
  }
  const mDt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})\d{0,2}(Z?)$/.exec(clean);
  if (mDt) {
    if (mDt[6] === "Z") {
      const dt = new Date(
        Date.UTC(
          Number(mDt[1]),
          Number(mDt[2]) - 1,
          Number(mDt[3]),
          Number(mDt[4]),
          Number(mDt[5])
        )
      );
      const yy = dt.getFullYear();
      const mm = String(dt.getMonth() + 1).padStart(2, "0");
      const dd = String(dt.getDate()).padStart(2, "0");
      const hh = String(dt.getHours()).padStart(2, "0");
      const mi = String(dt.getMinutes()).padStart(2, "0");
      return { date: `${yy}-${mm}-${dd}`, time: `${hh}:${mi}`, allDay: false };
    }
    return {
      date: `${mDt[1]}-${mDt[2]}-${mDt[3]}`,
      time: `${mDt[4]}:${mDt[5]}`,
      allDay: false,
    };
  }
  return null;
}

export function parseIcs(icsText: string): CalendarEvent[] {
  // Unfold folded RFC 5545 lines (CRLF + space/tab)
  const unfolded = icsText.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "");
  const rawLines = unfolded.split(/\r?\n/);

  const events: CalendarEvent[] = [];
  let inEvent = false;
  let props: Record<string, string[]> = {};

  for (const line of rawLines) {
    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      props = {};
      continue;
    }
    if (line === "END:VEVENT" && inEvent) {
      inEvent = false;
      const dtStartRaw = props["DTSTART"]?.[0];
      const summary = unescapeIcsText(props["SUMMARY"]?.[0] || "Imported event");
      const start = dtStartRaw ? parseIcsDateProp(dtStartRaw) : null;
      if (start) {
        const dtEndRaw = props["DTEND"]?.[0];
        const end = dtEndRaw ? parseIcsDateProp(dtEndRaw) : null;
        const rrule = props["RRULE"]?.[0] || "";
        let recurrence: RecurrenceRule = "none";
        if (rrule.includes("FREQ=DAILY")) recurrence = "daily";
        else if (rrule.includes("FREQ=WEEKLY") && rrule.includes("INTERVAL=2")) recurrence = "biweekly";
        else if (rrule.includes("FREQ=WEEKLY")) recurrence = "weekly";
        else if (rrule.includes("FREQ=MONTHLY")) recurrence = "monthly";
        else if (rrule.includes("FREQ=YEARLY")) recurrence = "yearly";

        const urlVal = props["URL"]?.[0] || "";
        const location = unescapeIcsText(props["LOCATION"]?.[0] || "");
        const description = unescapeIcsText(props["DESCRIPTION"]?.[0] || "");
        const meetMatch = (urlVal + " " + location + " " + description).match(
          /https:\/\/meet\.rigby\.lol\/[A-Za-z0-9_-]+/
        );

        const attendees = (props["ATTENDEE"] || [])
          .map((a) => a.replace(/^mailto:/i, "").trim())
          .filter(Boolean);

        events.push({
          id: crypto.randomUUID(),
          title: summary,
          startDate: start.date,
          startTime: start.time,
          endDate: end ? end.date : start.date,
          endTime: end ? end.time : start.time,
          allDay: start.allDay,
          category: "personal",
          location: meetMatch && location === meetMatch[0] ? "" : location,
          meetUrl: meetMatch ? meetMatch[0] : "",
          description,
          attendees,
          recurrence,
          reminderMinutes: 15,
          updatedAt: Date.now(),
        });
      }
      continue;
    }

    if (!inEvent) continue;
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const keyPart = line.slice(0, colonIdx);
    const valPart = line.slice(colonIdx + 1);
    const baseKey = keyPart.split(";")[0].toUpperCase();
    if (!props[baseKey]) props[baseKey] = [];
    props[baseKey].push(valPart);
  }

  return events;
}
