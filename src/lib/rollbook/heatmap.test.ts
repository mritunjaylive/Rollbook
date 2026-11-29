import assert from "node:assert/strict";
import test from "node:test";
import { buildHeatmap } from "./heatmap.ts";
import type { AttendanceEntry, Period } from "./types.ts";

const P1: Period = {
  id: "p1",
  semesterId: "sem1",
  subjectId: "sub1",
  dayOfWeek: 1,
  periodNumber: 1,
  startTime: "09:00",
  endTime: "10:00",
  teacherName: "Prof. A",
};

const P3: Period = {
  id: "p3",
  semesterId: "sem1",
  subjectId: "sub1",
  dayOfWeek: 3,
  periodNumber: 3,
  startTime: "11:00",
  endTime: "12:00",
  teacherName: "Prof. A",
};

test("buildHeatmap handles empty data gracefully", () => {
  assert.deepEqual(buildHeatmap([], [], "2026-08-01", "2026-08-20"), []);
  assert.deepEqual(buildHeatmap([P1], [], "2026-08-20", "2026-08-01"), []);
});

test("buildHeatmap aggregates multi-period days, month boundaries, and ignores Sundays", () => {
  const attendance: AttendanceEntry[] = [
    // Mon Aug 31: two marks -> present + absent = mixed
    { id: "a1", periodId: "p1", date: "2026-08-31", status: "present" },
    { id: "a2", periodId: "p3", date: "2026-08-31", status: "absent" },
    // Wed Sep 2: absent
    { id: "a3", periodId: "p3", date: "2026-09-02", status: "absent" },
    // Thu Sep 3: holiday -> skipped
    { id: "a4", periodId: "p1", date: "2026-09-03", status: "holiday" },
    // Sun Sep 6: must be ignored
    { id: "a5", periodId: "p1", date: "2026-09-06", status: "present" },
  ];

  const weeks = buildHeatmap([P1, P3], attendance, "2026-08-31", "2026-09-06");
  assert.equal(weeks.length, 1);
  assert.equal(weeks[0].cells.length, 6, "each week has strictly 6 cells (Mon-Sat)");
  assert.equal(weeks[0].monthLabel, "Sep");

  const mon = weeks[0].cells[0];
  assert.equal(mon.date, "2026-08-31");
  assert.equal(mon.status, "mixed");
  assert.equal(mon.details.length, 2);

  const wed = weeks[0].cells[2];
  assert.equal(wed.date, "2026-09-02");
  assert.equal(wed.status, "absent");
  assert.match(wed.label, /Wed 2 Sep · Period 3 · Absent/);

  const thu = weeks[0].cells[3];
  assert.equal(thu.status, "skipped");

  // Confirm no Sunday cell exists
  assert.equal(weeks[0].cells.some((c) => c.date === "2026-09-06"), false);
});
