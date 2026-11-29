export type CachedSessionUser = {
  id: string;
  email: string | null;
} | null;

let cachedLoaded = false;
let cachedUser: CachedSessionUser = null;

export function getCachedSessionUser(): { hit: boolean; user: CachedSessionUser } {
  if (typeof window === "undefined" || !cachedLoaded) {
    return { hit: false, user: null };
  }
  return { hit: true, user: cachedUser };
}

export function setCachedSessionUser(user: CachedSessionUser): void {
  if (typeof window === "undefined") return;
  cachedLoaded = true;
  cachedUser = user;
}

export function resetSessionCache(): void {
  cachedLoaded = false;
  cachedUser = null;
}

export async function clearRollbookSwCaches(): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) return;
  try {
    const keys = await window.caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith("rollbook-cache-"))
        .map((k) => window.caches.delete(k)),
    );
  } catch {
    // ignore CacheStorage errors
  }
}
