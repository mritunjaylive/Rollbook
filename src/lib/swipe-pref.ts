const SWIPE_SETTING_KEY = "rollbook-swipe-to-mark";

export function isSwipeToMarkEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(SWIPE_SETTING_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setSwipeToMarkEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SWIPE_SETTING_KEY, enabled ? "1" : "0");
  } catch {
    // ignore storage errors
  }
}
