import { weekdayName } from "./days.ts";
import type { Period } from "./types.ts";

export type NextClassResult =
  | {
      kind: "now";
      period: Period;
      minutesLeft: number;
      dayOffset: 0;
    }
  | {
      kind: "today";
      period: Period;
      minutesUntil: number;
      dayOffset: 0;
    }
  | {
      kind: "tomorrow" | "later";
      period: Period;
      dayOffset: number;
    };

export function parseTimeMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function formatTime12h(hhmm: string): string {
  const mins = parseTimeMinutes(hhmm);
  const h24 = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const suffix = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function nextClass(periods: Period[], now: Date = new Date()): NextClassResult | null {
  if (periods.length === 0) return null;

  const jsDay = now.getDay(); // 0 = Sun, 1..6 = Mon..Sat
  const nowMins = now.getHours() * 60 + now.getMinutes();

  const sortPeriods = (list: Period[]) =>
    list
      .slice()
      .sort(
        (a, b) =>
          parseTimeMinutes(a.startTime) - parseTimeMinutes(b.startTime) ||
          a.periodNumber - b.periodNumber,
      );

  if (jsDay >= 1 && jsDay <= 6) {
    const todayPeriods = sortPeriods(periods.filter((p) => p.dayOfWeek === jsDay));

    const current = todayPeriods.find((p) => {
      const start = parseTimeMinutes(p.startTime);
      const end = parseTimeMinutes(p.endTime);
      return start <= nowMins && nowMins < end;
    });
    if (current) {
      return {
        kind: "now",
        period: current,
        minutesLeft: Math.max(1, parseTimeMinutes(current.endTime) - nowMins),
        dayOffset: 0,
      };
    }

    const upcomingToday = todayPeriods.find(
      (p) => parseTimeMinutes(p.startTime) > nowMins,
    );
    if (upcomingToday) {
      return {
        kind: "today",
        period: upcomingToday,
        minutesUntil: parseTimeMinutes(upcomingToday.startTime) - nowMins,
        dayOffset: 0,
      };
    }
  }

  for (let offset = 1; offset <= 7; offset++) {
    const targetJsDay = (jsDay + offset) % 7;
    if (targetJsDay === 0) continue; // Sunday excluded from routine
    const dayPeriods = sortPeriods(periods.filter((p) => p.dayOfWeek === targetJsDay));
    if (dayPeriods.length > 0) {
      return {
        kind: offset === 1 ? "tomorrow" : "later",
        period: dayPeriods[0],
        dayOffset: offset,
      };
    }
  }

  return null;
}

export function formatNextClassStatus(result: NextClassResult): string {
  if (result.kind === "now") {
    return `now · ends ${formatTime12h(result.period.endTime)}`;
  }
  if (result.kind === "today") {
    if (result.minutesUntil < 60) {
      return `in ${result.minutesUntil} min`;
    }
    const hrs = Math.floor(result.minutesUntil / 60);
    const rem = result.minutesUntil % 60;
    return rem === 0 ? `in ${hrs}h` : `in ${hrs}h ${rem}m`;
  }
  if (result.kind === "tomorrow") {
    return `tomorrow ${formatTime12h(result.period.startTime)}`;
  }
  return `${weekdayName(result.period.dayOfWeek, "short")} ${formatTime12h(result.period.startTime)}`;
}
