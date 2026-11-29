const TODAY_COMPACT_KEY = "rollbook-today-compact";

export function isCompactTodayEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(TODAY_COMPACT_KEY) === "1";
  } catch {
    return false;
  }
}

export function setCompactTodayEnabled(compact: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TODAY_COMPACT_KEY, compact ? "1" : "0");
  } catch {
    // ignore storage errors
  }
}
