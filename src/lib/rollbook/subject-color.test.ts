import assert from "node:assert/strict";
import test from "node:test";
import { SUBJECT_COLOR_COUNT, subjectColorIndex, subjectColorVar } from "./subject-color.ts";

test("subjectColorIndex returns a stable value in 0..9 and preserves identity across archived routines", () => {
  const original = { id: "sub-orig-1", originSubjectId: null };
  const archivedCopy = { id: "sub-copy-2", originSubjectId: "sub-orig-1" };

  const idx1 = subjectColorIndex(original);
  const idx2 = subjectColorIndex(original);
  const idxCopy = subjectColorIndex(archivedCopy);

  assert.equal(idx1, idx2);
  assert.equal(idxCopy, idx1, "originSubjectId must keep the same color across routine archives");
  assert.ok(idx1 >= 0 && idx1 < SUBJECT_COLOR_COUNT);

  for (let i = 0; i < 100; i++) {
    const idx = subjectColorIndex(`subject-${i}`);
    assert.ok(idx >= 0 && idx <= 9, `index ${idx} out of bounds`);
  }
});

test("subjectColorVar formats var(--subj-1)..var(--subj-10)", () => {
  assert.equal(subjectColorVar(0), "var(--subj-1)");
  assert.equal(subjectColorVar(9), "var(--subj-10)");
  assert.equal(subjectColorVar(10), "var(--subj-1)");
  assert.equal(subjectColorVar(-1), "var(--subj-10)");
});
