import assert from "node:assert/strict";
import test from "node:test";
import { findUnmarkedPastDays } from "./catch-up.ts";
import { countRemainingScheduledClasses, projectToEndDate } from "./projection.ts";
import { computeStats } from "./stats.ts";
import type { AttendanceEntry, Holiday, Period } from "./types.ts";

const PERIODS: Period[] = [
  {
    id: "p-mon",
    semesterId: "sem1",
    subjectId: "sub1",
    dayOfWeek: 1,
    periodNumber: 1,
    startTime: "09:00",
    endTime: "10:00",
    teacherName: "Prof. A",
  },
  {
    id: "p-wed",
    semesterId: "sem1",
    subjectId: "sub1",
    dayOfWeek: 3,
    periodNumber: 1,
    startTime: "09:00",
    endTime: "10:00",
    teacherName: "Prof. A",
  },
];

test("findUnmarkedPastDays skips Sundays, holidays, and already-marked dates", () => {
  const holidays: Holiday[] = [
    { id: "h1", name: "Break", startDate: "2026-08-19", endDate: "2026-08-19" }, // Wed Aug 19
  ];
  const attendance: AttendanceEntry[] = [
    { id: "a1", periodId: "p-mon", date: "2026-08-17", status: "present" }, // Mon Aug 17 marked
  ];

  // Today is Thu Aug 20, startDate Aug 16: Mon Aug 17 marked, Wed Aug 19 holiday -> 0 unmarked
  const none = findUnmarkedPastDays({
    todayIso: "2026-08-20",
    startDate: "2026-08-16",
    periods: PERIODS,
    attendance,
    holidays,
  });
  assert.equal(none.length, 0);

  // With startDate Aug 10 -> Wed Aug 12 & Mon Aug 10 are unmarked
  const unmarked = findUnmarkedPastDays({
    todayIso: "2026-08-20",
    startDate: "2026-08-10",
    periods: PERIODS,
    attendance,
    holidays,
  });
  assert.deepEqual(
    unmarked.map((d) => d.date),
    ["2026-08-12", "2026-08-10"],
  );
});

test("countRemainingScheduledClasses and projectToEndDate calculate remaining classes excluding holidays", () => {
  const holidays: Holiday[] = [
    { id: "h1", name: "Midterm break", startDate: "2026-08-24", endDate: "2026-08-24" }, // Mon Aug 24
  ];
  // After Thu Aug 20 up to Mon Aug 31: Wed Aug 26, Mon Aug 31 (Mon Aug 24 skipped) = 2 classes
  const remaining = countRemainingScheduledClasses(PERIODS, "2026-08-20", "2026-08-31", holidays);
  assert.equal(remaining, 2);

  const stats = computeStats(5, 5, 0, 75); // 50%, 10 hosted
  const proj = projectToEndDate(stats, remaining, 75);
  assert.equal(proj.remainingClasses, 2);
  // Best case: 7/12 = 58.3% < 75%
  assert.equal(proj.reachable, false);
  assert.ok((proj.maxRawPercent ?? 0) > 58 && (proj.maxRawPercent ?? 0) < 59);
});
