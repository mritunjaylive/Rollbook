import assert from "node:assert/strict";
import test from "node:test";
import { formatNextClassStatus, nextClass } from "./next-class.ts";
import type { Period } from "./types.ts";

function mkPeriod(overrides: Partial<Period>): Period {
  return {
    id: "p1",
    semesterId: "sem1",
    subjectId: "sub1",
    dayOfWeek: 1,
    periodNumber: 1,
    startTime: "08:00",
    endTime: "09:00",
    teacherName: "Prof. A",
    ...overrides,
  };
}

const SAMPLE: Period[] = [
  mkPeriod({ id: "m1", dayOfWeek: 1, periodNumber: 1, startTime: "08:00", endTime: "09:00" }),
  mkPeriod({ id: "m2", dayOfWeek: 1, periodNumber: 2, startTime: "09:15", endTime: "10:15" }),
  mkPeriod({ id: "t1", dayOfWeek: 2, periodNumber: 1, startTime: "08:30", endTime: "09:30" }),
  mkPeriod({ id: "s1", dayOfWeek: 6, periodNumber: 1, startTime: "10:00", endTime: "11:00" }),
];

test("nextClass returns before-first-class, during-class, break-gap, after-last-class, and Sunday rollover", () => {
  // Monday 07:35 -> before first class (25 min)
  const before = nextClass(SAMPLE, new Date(2026, 7, 17, 7, 35)); // Mon Aug 17 2026
  assert.equal(before?.kind, "today");
  assert.equal(before?.period.id, "m1");
  if (before?.kind === "today") assert.equal(before.minutesUntil, 25);
  assert.equal(before && formatNextClassStatus(before), "in 25 min");

  // Monday 08:30 -> during first class
  const during = nextClass(SAMPLE, new Date(2026, 7, 17, 8, 30));
  assert.equal(during?.kind, "now");
  assert.equal(during?.period.id, "m1");
  assert.equal(during && formatNextClassStatus(during), "now · ends 9:00 AM");

  // Monday 09:05 -> break gap between m1 (ends 09:00) and m2 (starts 09:15)
  const inBreak = nextClass(SAMPLE, new Date(2026, 7, 17, 9, 5));
  assert.equal(inBreak?.kind, "today");
  assert.equal(inBreak?.period.id, "m2");
  if (inBreak?.kind === "today") assert.equal(inBreak.minutesUntil, 10);

  // Monday 11:00 -> after last class rolls to Tuesday 8:30 AM
  const after = nextClass(SAMPLE, new Date(2026, 7, 17, 11, 0));
  assert.equal(after?.kind, "tomorrow");
  assert.equal(after?.period.id, "t1");
  assert.equal(after && formatNextClassStatus(after), "tomorrow 8:30 AM");

  // Saturday 12:00 -> after Saturday rolls over Sunday to Monday 8:00 AM
  const satAfter = nextClass(SAMPLE, new Date(2026, 7, 22, 12, 0)); // Sat Aug 22 2026
  assert.equal(satAfter?.kind, "later");
  assert.equal(satAfter?.dayOffset, 2);
  assert.equal(satAfter?.period.id, "m1");
  assert.equal(satAfter && formatNextClassStatus(satAfter), "Mon 8:00 AM");

  // Sunday 14:00 -> rolls to Monday ("tomorrow 8:00 AM")
  const sunday = nextClass(SAMPLE, new Date(2026, 7, 23, 14, 0)); // Sun Aug 23 2026
  assert.equal(sunday?.kind, "tomorrow");
  assert.equal(sunday?.period.id, "m1");
  assert.equal(sunday && formatNextClassStatus(sunday), "tomorrow 8:00 AM");
});
