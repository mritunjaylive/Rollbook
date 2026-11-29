import { addDays, format, startOfWeek } from "date-fns";
import type { AttendanceEntry, AttendanceStatus, Period } from "./types.ts";

export type HeatmapCellStatus = "present" | "absent" | "mixed" | "skipped" | "none";

export type HeatmapCellDetail = {
  periodNumber: number;
  startTime: string;
  endTime: string;
  status: AttendanceStatus;
};

export type HeatmapCell = {
  date: string;
  dayOfWeek: 1 | 2 | 3 | 4 | 5 | 6;
  status: HeatmapCellStatus;
  details: HeatmapCellDetail[];
  label: string;
};

export type HeatmapWeek = {
  weekStart: string;
  monthLabel: string | null;
  cells: HeatmapCell[];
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

function statusWord(status: AttendanceStatus): string {
  if (status === "present") return "Present";
  if (status === "absent") return "Absent";
  if (status === "holiday") return "Holiday";
  return "Not held";
}

export function buildHeatmap(
  periods: Period[],
  attendance: AttendanceEntry[],
  startDate: string,
  endDate: string,
): HeatmapWeek[] {
  if (!startDate || !endDate || startDate > endDate) return [];
  if (periods.length === 0 && attendance.length === 0) return [];

  const periodMap = new Map(periods.map((p) => [p.id, p]));
  const marksByDate = new Map<string, HeatmapCellDetail[]>();

  for (const entry of attendance) {
    const period = periodMap.get(entry.periodId);
    if (!period) continue;
    const dateKey = entry.date.slice(0, 10);
    const parsed = parseDate(dateKey);
    if (parsed.getDay() === 0) continue; // Ignore Sunday
    const list = marksByDate.get(dateKey) ?? [];
    list.push({
      periodNumber: period.periodNumber,
      startTime: period.startTime,
      endTime: period.endTime,
      status: entry.status,
    });
    marksByDate.set(dateKey, list);
  }

  for (const list of marksByDate.values()) {
    list.sort((a, b) => a.periodNumber - b.periodNumber);
  }

  const firstMonday = startOfWeek(parseDate(startDate), { weekStartsOn: 1 });
  const lastMonday = startOfWeek(parseDate(endDate), { weekStartsOn: 1 });

  const weeks: HeatmapWeek[] = [];
  let cursor = firstMonday;
  let lastMonthSeen = "";

  while (cursor.getTime() <= lastMonday.getTime()) {
    const weekStartIso = toIso(cursor);
    const cells: HeatmapCell[] = [];
    let monthLabel: string | null = null;

    for (let offset = 0; offset < 6; offset++) {
      const dayDate = addDays(cursor, offset);
      const dayIso = toIso(dayDate);
      const monthKey = format(dayDate, "yyyy-MM");
      if (monthKey !== lastMonthSeen && dayDate.getDate() === 1) {
        monthLabel = format(dayDate, "MMM");
        lastMonthSeen = monthKey;
      } else if (weeks.length === 0 && offset === 0 && !monthLabel) {
        monthLabel = format(dayDate, "MMM");
        lastMonthSeen = monthKey;
      }

      const details = marksByDate.get(dayIso) ?? [];
      let status: HeatmapCellStatus = "none";
      if (details.length > 0) {
        const hasPresent = details.some((d) => d.status === "present");
        const hasAbsent = details.some((d) => d.status === "absent");
        if (hasPresent && hasAbsent) status = "mixed";
        else if (hasPresent) status = "present";
        else if (hasAbsent) status = "absent";
        else status = "skipped";
      }

      const dateLabel = format(dayDate, "EEE d MMM");
      const label =
        details.length === 0
          ? `${dateLabel} · No class marked`
          : details
              .map((d) => `${dateLabel} · Period ${d.periodNumber} · ${statusWord(d.status)}`)
              .join("; ");

      cells.push({
        date: dayIso,
        dayOfWeek: (offset + 1) as 1 | 2 | 3 | 4 | 5 | 6,
        status,
        details,
        label,
      });
    }

    weeks.push({ weekStart: weekStartIso, monthLabel, cells });
    cursor = addDays(cursor, 7);
  }

  return weeks;
}
