import { addDays, format, startOfWeek } from "date-fns";
import type { AttendanceEntry, Period } from "./types.ts";

export type TrendPoint = {
  weekStart: string;
  label: string;
  percent: number | null;
  present: number;
  hosted: number;
  hasClassesThisWeek: boolean;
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

export function weeklyTrend(
  attendance: AttendanceEntry[],
  periods: Period[],
  startDate: string,
  endDate?: string,
): TrendPoint[] {
  const periodIds = new Set(periods.map((p) => p.id));
  const filtered = attendance.filter((a) => periodIds.has(a.periodId));

  let effectiveStart = startDate ? startDate.slice(0, 10) : "";
  let effectiveEnd = endDate ? endDate.slice(0, 10) : "";

  for (const a of filtered) {
    const d = a.date.slice(0, 10);
    if (!effectiveStart || d < effectiveStart) effectiveStart = d;
    if (!effectiveEnd || d > effectiveEnd) effectiveEnd = d;
  }

  if (!effectiveStart || !effectiveEnd || effectiveStart > effectiveEnd) {
    return [];
  }

  // Group marks by Monday-aligned weekStart ISO
  const weekBuckets = new Map<string, { present: number; absent: number }>();
  for (const a of filtered) {
    if (a.status === "holiday" || a.status === "cancelled") continue;
    const wk = toIso(startOfWeek(parseDate(a.date), { weekStartsOn: 1 }));
    const cur = weekBuckets.get(wk) ?? { present: 0, absent: 0 };
    if (a.status === "present") cur.present += 1;
    else if (a.status === "absent") cur.absent += 1;
    weekBuckets.set(wk, cur);
  }

  const firstMonday = startOfWeek(parseDate(effectiveStart), { weekStartsOn: 1 });
  const lastMonday = startOfWeek(parseDate(effectiveEnd), { weekStartsOn: 1 });

  const points: TrendPoint[] = [];
  let totalPresent = 0;
  let totalHosted = 0;
  let lastPercent: number | null = null;
  let cursor = firstMonday;

  while (cursor.getTime() <= lastMonday.getTime()) {
    const wkIso = toIso(cursor);
    const bucket = weekBuckets.get(wkIso);
    const weekHosted = bucket ? bucket.present + bucket.absent : 0;

    if (bucket) {
      totalPresent += bucket.present;
      totalHosted += weekHosted;
    }

    if (totalHosted > 0 && weekHosted > 0) {
      lastPercent = Math.round(((100 * totalPresent) / totalHosted) * 10) / 10;
    }

    points.push({
      weekStart: wkIso,
      label: format(cursor, "d MMM"),
      percent: lastPercent,
      present: totalPresent,
      hosted: totalHosted,
      hasClassesThisWeek: weekHosted > 0,
    });

    cursor = addDays(cursor, 7);
  }

  return points;
}
