import assert from "node:assert/strict";
import test from "node:test";
import { weeklyTrend } from "./trend.ts";
import type { AttendanceEntry, Period } from "./types.ts";

const PERIODS: Period[] = [
  {
    id: "p1",
    semesterId: "sem1",
    subjectId: "sub1",
    dayOfWeek: 1,
    periodNumber: 1,
    startTime: "09:00",
    endTime: "10:00",
    teacherName: "Prof. A",
  },
];

test("weeklyTrend carries previous cumulative percentage across empty weeks and excludes holidays/cancelled", () => {
  const attendance: AttendanceEntry[] = [
    // Week 1 (Aug 3): 1 present, 1 absent -> 50%
    { id: "a1", periodId: "p1", date: "2026-08-03", status: "present" },
    { id: "a2", periodId: "p1", date: "2026-08-04", status: "absent" },
    { id: "a3", periodId: "p1", date: "2026-08-05", status: "holiday" },
    // Week 2 (Aug 10): only cancelled / holiday -> carries 50%, does NOT drop to 0%
    { id: "a4", periodId: "p1", date: "2026-08-10", status: "cancelled" },
    { id: "a5", periodId: "p1", date: "2026-08-11", status: "holiday" },
    // Week 3 (Aug 17): 2 present -> 3/4 cumulative = 75%
    { id: "a6", periodId: "p1", date: "2026-08-17", status: "present" },
    { id: "a7", periodId: "p1", date: "2026-08-18", status: "present" },
  ];

  const trend = weeklyTrend(attendance, PERIODS, "2026-08-03", "2026-08-19");
  assert.equal(trend.length, 3);
  assert.equal(trend[0].percent, 50);
  assert.equal(trend[0].hosted, 2);

  assert.equal(trend[1].hasClassesThisWeek, false);
  assert.equal(trend[1].percent, 50, "empty/holiday week must carry prior percentage");

  assert.equal(trend[2].percent, 75);
  assert.equal(trend[2].hosted, 4);
});

test("weeklyTrend handles single-week span", () => {
  const attendance: AttendanceEntry[] = [
    { id: "a1", periodId: "p1", date: "2026-09-07", status: "present" },
  ];
  const trend = weeklyTrend(attendance, PERIODS, "2026-09-07", "2026-09-09");
  assert.equal(trend.length, 1);
  assert.equal(trend[0].percent, 100);
});
