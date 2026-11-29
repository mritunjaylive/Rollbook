import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeStats, isActualAttendanceSafe } from "./stats.ts";

describe("computeStats", () => {
  it("8 hosted, 5 present → 62.5%, credit 1, 4 attends to clear", () => {
    const s = computeStats(5, 3, 0, 75);
    assert.equal(s.hosted, 8);
    assert.equal(s.rawPercent, 62.5);
    assert.equal(s.creditNeeded, 1);
    assert.equal(s.attendToClear, 4);
    assert.equal(s.bunkable, 0);
  });

  it("teacher credit of 1 clears the till-date debt", () => {
    const s = computeStats(5, 3, 1, 75);
    assert.equal(s.creditNeeded, 0);
    assert.equal(s.effectivePercent, 75);
    assert.equal(s.rawPercent, 62.5);
    assert.equal(s.attendToClear, 0);
  });

  it("missing one class raises credit", () => {
    const before = computeStats(5, 3, 0, 75);
    const after = computeStats(5, 4, 0, 75);
    assert.equal(before.creditNeeded, 1);
    assert.equal(after.creditNeeded, 2);
    assert.ok(after.rawPercent! < before.rawPercent!);
  });

  it("attending enough classes zeros credit (9/12)", () => {
    const s = computeStats(9, 3, 0, 75);
    assert.equal(s.rawPercent, 75);
    assert.equal(s.creditNeeded, 0);
  });

  it("already safe reports bunkable classes", () => {
    const s = computeStats(7, 1, 0, 75);
    assert.equal(s.creditNeeded, 0);
    assert.equal(s.bunkable, 1);
  });

  it("no hosted classes yet", () => {
    const s = computeStats(0, 0, 0, 75);
    assert.equal(s.rawPercent, null);
    assert.equal(s.creditNeeded, 0);
  });

  it("adding teacher credit keeps rawPercent, present, and hosted unchanged while creditNeeded drops and floors at 0", () => {
    // 10 hosted, 5 present -> required = ceil(0.75 * 10) = 8, creditNeeded = 3
    const base = computeStats(5, 5, 0, 75);
    assert.equal(base.present, 5);
    assert.equal(base.hosted, 10);
    assert.equal(base.rawPercent, 50);
    assert.equal(base.creditNeeded, 3);

    // Add 2 credits: present/hosted/rawPercent unchanged, creditNeeded drops from 3 to 1
    const withTwo = computeStats(5, 5, 2, 75);
    assert.equal(withTwo.present, 5);
    assert.equal(withTwo.hosted, 10);
    assert.equal(withTwo.rawPercent, 50);
    assert.equal(withTwo.creditNeeded, 1);
    assert.equal(withTwo.teacherCredit, 2);

    // Add 5 credits (exceeds debt): creditNeeded floors at 0, rawPercent/present/hosted still unchanged
    const withFive = computeStats(5, 5, 5, 75);
    assert.equal(withFive.present, 5);
    assert.equal(withFive.hosted, 10);
    assert.equal(withFive.rawPercent, 50);
    assert.equal(withFive.creditNeeded, 0);
    assert.equal(withFive.teacherCredit, 5);
  });

  it("isActualAttendanceSafe ignores teacher credits and evaluates raw attendance against threshold", () => {
    // 5/8 = 62.5% raw, cleared with +1 credit (effective 75%) -> actual attendance is still unsafe
    const clearedByCredit = computeStats(5, 3, 1, 75);
    assert.equal(clearedByCredit.creditNeeded, 0);
    assert.equal(isActualAttendanceSafe(clearedByCredit, 75), false);

    // 6/8 = 75% raw -> actual attendance is safe
    const rawSafe = computeStats(6, 2, 0, 75);
    assert.equal(isActualAttendanceSafe(rawSafe, 75), true);

    // 0 hosted -> not safe
    const empty = computeStats(0, 0, 2, 75);
    assert.equal(isActualAttendanceSafe(empty, 75), false);
  });
});
