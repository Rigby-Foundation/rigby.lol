export type RecurrenceRule = "none" | "daily" | "weekly" | "biweekly" | "monthly" | "yearly";

export type CalendarCategoryId = "personal" | "work" | "rigby" | "health" | "birthdays";

export interface CalendarEvent {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  startDate: string;
  /** HH:MM (24h), ignored if allDay */
  startTime: string;
  /** YYYY-MM-DD */
  endDate: string;
  /** HH:MM (24h), ignored if allDay */
  endTime: string;
  allDay: boolean;
  category: CalendarCategoryId;
  location: string;
  meetUrl: string;
  description: string;
  attendees: string[];
  recurrence: RecurrenceRule;
  /** Minutes before start to notify, or 0 for none */
  reminderMinutes: number;
  updatedAt: number;
}

export interface CategoryMeta {
  id: CalendarCategoryId;
  labelEn: string;
  labelRu: string;
  dot: string;
  pillBg: string;
  pillText: string;
  pillBorder: string;
}

export const CATEGORIES: CategoryMeta[] = [
  {
    id: "personal",
    labelEn: "Personal",
    labelRu: "Личное",
    dot: "bg-[#FF5A1F]",
    pillBg: "bg-[#FF5A1F]/15",
    pillText: "text-[#FF8557]",
    pillBorder: "border-[#FF5A1F]/35",
  },
  {
    id: "work",
    labelEn: "Work",
    labelRu: "Работа",
    dot: "bg-sky-400",
    pillBg: "bg-sky-500/15",
    pillText: "text-sky-300",
    pillBorder: "border-sky-500/35",
  },
  {
    id: "rigby",
    labelEn: "Rigby",
    labelRu: "Rigby",
    dot: "bg-emerald-400",
    pillBg: "bg-emerald-500/15",
    pillText: "text-emerald-300",
    pillBorder: "border-emerald-500/35",
  },
  {
    id: "health",
    labelEn: "Health",
    labelRu: "Здоровье",
    dot: "bg-violet-400",
    pillBg: "bg-violet-500/15",
    pillText: "text-violet-300",
    pillBorder: "border-violet-500/35",
  },
  {
    id: "birthdays",
    labelEn: "Birthdays",
    labelRu: "Дни рождения",
    dot: "bg-amber-400",
    pillBg: "bg-amber-500/15",
    pillText: "text-amber-300",
    pillBorder: "border-amber-500/35",
  },
];

export function getCategoryMeta(id: CalendarCategoryId): CategoryMeta {
  return CATEGORIES.find((c) => c.id === id) || CATEGORIES[0];
}
