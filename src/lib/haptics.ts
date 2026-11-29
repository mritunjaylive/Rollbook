const HAPTICS_KEY = "rollbook-haptics";

export function isHapticsEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(HAPTICS_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setHapticsEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HAPTICS_KEY, enabled ? "1" : "0");
  } catch {
    // ignore storage quota / privacy errors
  }
}

const PATTERNS: Record<"light" | "success" | "warn", number | number[]> = {
  light: 12,
  success: [14, 30, 22],
  warn: [24, 40, 24],
};

export function haptic(kind: "light" | "success" | "warn"): void {
  if (typeof window === "undefined" || typeof navigator === "undefined") return;
  if (typeof navigator.vibrate !== "function") return;
  if (!isHapticsEnabled()) return;
  try {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    navigator.vibrate(PATTERNS[kind]);
  } catch {
    // silently no-op
  }
}
