import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";

export type DebouncedScheduler = {
  schedule: () => void;
  flush: () => void;
  cancel: () => void;
  hasPending: () => boolean;
};

export function createDebouncedScheduler(
  onFlush: () => void,
  options: {
    delayMs?: number;
    isOnline?: () => boolean;
    setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
    clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
  } = {},
): DebouncedScheduler {
  const delayMs = options.delayMs ?? 1500;
  const isOnline =
    options.isOnline ??
    (() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  const setTimer = options.setTimer ?? setTimeout;
  const clearTimer = options.clearTimer ?? clearTimeout;

  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending = false;

  function clear() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  function flush() {
    clear();
    if (!pending) return;
    pending = false;
    if (!isOnline()) return;
    onFlush();
  }

  function schedule() {
    if (!isOnline()) {
      clear();
      pending = false;
      return;
    }
    pending = true;
    clear();
    timer = setTimer(() => {
      timer = null;
      flush();
    }, delayMs);
  }

  function cancel() {
    clear();
    pending = false;
  }

  return {
    schedule,
    flush,
    cancel,
    hasPending: () => pending,
  };
}

export function useScheduleInvalidate(queryKey: QueryKey) {
  const qc = useQueryClient();
  const schedulerRef = useRef<DebouncedScheduler | null>(null);
  const keyRef = useRef(queryKey);
  keyRef.current = queryKey;

  if (!schedulerRef.current) {
    schedulerRef.current = createDebouncedScheduler(
      () => {
        void qc.invalidateQueries({ queryKey: keyRef.current });
      },
      { delayMs: 1500 },
    );
  }

  useEffect(() => {
    const scheduler = schedulerRef.current;
    if (!scheduler || typeof window === "undefined") return;

    function onVisibilityChange() {
      if (document.visibilityState === "hidden") {
        scheduler?.flush();
      }
    }
    function onPageHide() {
      scheduler?.flush();
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      scheduler.cancel();
    };
  }, []);

  return useCallback(() => {
    schedulerRef.current?.schedule();
  }, []);
}
