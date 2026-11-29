import { subDays } from "date-fns";
import type { AttendanceEntry, Holiday, Period } from "./types.ts";

export type UnmarkedPastDay = {
  date: string;
  dayOfWeek: number;
  scheduledCount: number;
  unmarkedCount: number;
};

function parseDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function toIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function findUnmarkedPastDays({
  todayIso,
  startDate,
  periods,
  attendance,
  holidays,
  classesOver,
  lookbackDays = 60,
}: {
  todayIso: string;
  startDate: string | null | undefined;
  periods: Period[];
  attendance: AttendanceEntry[];
  holidays: Holiday[];
  classesOver?: boolean;
  lookbackDays?: number;
}): UnmarkedPastDay[] {
  if (classesOver || periods.length === 0 || !todayIso) return [];

  const periodsByDay = new Map<number, Period[]>();
  for (const p of periods) {
    const list = periodsByDay.get(p.dayOfWeek) ?? [];
    list.push(p);
    periodsByDay.set(p.dayOfWeek, list);
  }

  const markedByDate = new Map<string, Set<string>>();
  for (const a of attendance) {
    const key = a.date.slice(0, 10);
    const set = markedByDate.get(key) ?? new Set<string>();
    set.add(a.periodId);
    markedByDate.set(key, set);
  }

  const todayDate = parseDate(todayIso);
  const results: UnmarkedPastDay[] = [];

  for (let offset = 1; offset <= lookbackDays; offset++) {
    const d = subDays(todayDate, offset);
    const iso = toIso(d);
    if (startDate && iso < startDate) break;

    const dow = d.getDay();
    if (dow === 0) continue;

    const scheduled = periodsByDay.get(dow) ?? [];
    if (scheduled.length === 0) continue;

    if (holidays.some((h) => h.startDate <= iso && iso <= h.endDate)) continue;

    const marked = markedByDate.get(iso);
    const unmarkedCount = scheduled.filter((p) => !marked?.has(p.id)).length;
    if (unmarkedCount > 0) {
      results.push({
        date: iso,
        dayOfWeek: dow,
        scheduledCount: scheduled.length,
        unmarkedCount,
      });
    }
  }

  return results;
}
