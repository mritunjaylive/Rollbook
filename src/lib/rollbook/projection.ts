import { addDays } from "date-fns";
import { computeStats } from "./stats.ts";
import type { AttendanceStats, Holiday, Period } from "./types.ts";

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

export function countRemainingScheduledClasses(
  periods: Period[],
  afterDateIso: string,
  endDateIso: string | null | undefined,
  holidays: Holiday[],
): number {
  if (!endDateIso || !afterDateIso || endDateIso <= afterDateIso || periods.length === 0) {
    return 0;
  }

  const countByDow = new Map<number, number>();
  for (const p of periods) {
    countByDow.set(p.dayOfWeek, (countByDow.get(p.dayOfWeek) ?? 0) + 1);
  }

  let cursor = addDays(parseDate(afterDateIso), 1);
  const end = parseDate(endDateIso);
  let total = 0;

  // Guard max 366 days so invalid far-future years cannot stall
  for (let i = 0; i < 366 && cursor.getTime() <= end.getTime(); i++) {
    const dow = cursor.getDay();
    if (dow !== 0) {
      const classesOnDay = countByDow.get(dow) ?? 0;
      if (classesOnDay > 0) {
        const iso = toIso(cursor);
        const onHoliday = holidays.some((h) => h.startDate <= iso && iso <= h.endDate);
        if (!onHoliday) total += classesOnDay;
      }
    }
    cursor = addDays(cursor, 1);
  }

  return total;
}

export type EndDateProjection = {
  remainingClasses: number;
  maxRawPercent: number | null;
  maxEffectivePercent: number | null;
  minClassesToAttend: number;
  maxSkippable: number;
  reachable: boolean;
};

export function projectToEndDate(
  stats: AttendanceStats,
  remainingClasses: number,
  threshold: number,
): EndDateProjection {
  const best = computeStats(
    stats.present + remainingClasses,
    stats.absent,
    stats.teacherCredit,
    threshold,
    { holiday: stats.holiday, cancelled: stats.cancelled },
  );

  // Also find minimum additional classes needed from remainingClasses so actual >= threshold
  let minClassesToAttend = 0;
  let maxSkippable = 0;
  const totalPossibleHosted = stats.hosted + remainingClasses;
  const r = Math.min(0.99, Math.max(0.01, threshold / 100));

  if (totalPossibleHosted > 0) {
    const requiredPresent = Math.ceil(r * totalPossibleHosted) - stats.teacherCredit;
    minClassesToAttend = Math.max(0, requiredPresent - stats.present);
    if (minClassesToAttend <= remainingClasses) {
      maxSkippable = remainingClasses - minClassesToAttend;
    }
  }

  return {
    remainingClasses,
    maxRawPercent: best.rawPercent,
    maxEffectivePercent: best.effectivePercent,
    minClassesToAttend,
    maxSkippable,
    reachable: minClassesToAttend <= remainingClasses,
  };
}
