import assert from "node:assert/strict";
import test from "node:test";
import { createDebouncedScheduler } from "./invalidate.ts";

test("createDebouncedScheduler coalesces bursts into one flush", async () => {
  let calls = 0;
  const s = createDebouncedScheduler(() => {
    calls += 1;
  }, { delayMs: 25 });

  s.schedule();
  s.schedule();
  s.schedule();
  assert.equal(s.hasPending(), true);
  assert.equal(calls, 0);

  await new Promise((r) => setTimeout(r, 60));
  assert.equal(calls, 1);
  assert.equal(s.hasPending(), false);
});

test("createDebouncedScheduler flushes immediately when requested and no-ops when offline", () => {
  let calls = 0;
  let online = true;
  const s = createDebouncedScheduler(
    () => {
      calls += 1;
    },
    { delayMs: 5000, isOnline: () => online },
  );

  s.schedule();
  assert.equal(s.hasPending(), true);
  s.flush();
  assert.equal(calls, 1);
  assert.equal(s.hasPending(), false);

  // Offline must not schedule or flush
  online = false;
  s.schedule();
  assert.equal(s.hasPending(), false);
  s.flush();
  assert.equal(calls, 1);
});
