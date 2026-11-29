// CACHE_VERSION is replaced at build time by the rollbookSwPlugin in vite.config.ts.
// During dev this stays as the literal placeholder; the service worker is
// effectively disabled for JS/CSS in dev anyway (Vite serves everything fresh).
const CACHE_VERSION = "__ROLLBOOK_SW_VERSION__";
const CACHE_NAME = `rollbook-cache-${CACHE_VERSION}`;
const OFFLINE_URL = "/";

// Assets that are truly immutable once deployed (hashed filenames).
// Everything else — including JS/CSS bundles and HTML — uses network-first.
const STATIC_ASSET_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico", ".woff2", ".woff"];
const MAX_RUNTIME_CACHE_ENTRIES = 60;
const NAV_TIMEOUT_MS = 3000;

function isStaticAsset(url) {
  const pathname = new URL(url).pathname;
  return STATIC_ASSET_EXTENSIONS.some((ext) => pathname.endsWith(ext));
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  const excess = keys.length - maxEntries;
  await Promise.all(keys.slice(0, excess).map((req) => cache.delete(req)));
}

async function putInRuntimeCache(request, response) {
  const cache = await caches.open(CACHE_NAME);
  await cache.put(request, response);
  await trimCache(CACHE_NAME, MAX_RUNTIME_CACHE_ENTRIES);
}

function fetchWithTimeout(request, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll([OFFLINE_URL])),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        }),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Bypass non-GET requests, cross-origin traffic, and API / server-fn routes
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/_serverFn")
  ) {
    return;
  }

  // Immutable content-hashed Vite bundles (/assets/*): cache-first without redundant refetch
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        if (cachedResponse) return cachedResponse;
        return fetch(event.request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === "basic") {
            const responseToCache = networkResponse.clone();
            event.waitUntil(putInRuntimeCache(event.request, responseToCache));
          }
          return networkResponse;
        });
      }),
    );
    return;
  }

  // Truly static assets (icons/images/fonts): cache-first with background revalidation
  if (isStaticAsset(url.href)) {
    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        const fetchPromise = fetch(event.request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200 && networkResponse.type === "basic") {
              const responseToCache = networkResponse.clone();
              event.waitUntil(putInRuntimeCache(event.request, responseToCache));
            }
            return networkResponse;
          })
          .catch(() => cachedResponse);

        return cachedResponse || fetchPromise;
      }),
    );
    return;
  }

  // Navigation requests and HTML shell: network-first with 3s lie-fi timeout fallback
  const requestPromise =
    event.request.mode === "navigate"
      ? fetchWithTimeout(event.request, NAV_TIMEOUT_MS)
      : fetch(event.request);

  event.respondWith(
    requestPromise
      .then((networkResponse) => {
        if (
          networkResponse &&
          networkResponse.status === 200 &&
          networkResponse.type === "basic"
        ) {
          const responseToCache = networkResponse.clone();
          event.waitUntil(putInRuntimeCache(event.request, responseToCache));
        }
        return networkResponse;
      })
      .catch(() => caches.match(event.request).then((cached) => cached ?? caches.match(OFFLINE_URL))),
  );
});

self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {};
  const title = data.title || "Rollbook Update";
  const options = {
    body: data.body || "You have a new update.",
    icon: "/rollbook-192.png",
    badge: "/favicon.svg",
    data: data.data || "/",
    actions: data.actions || [],
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const action = event.action;
  const payloadData = event.notification.data;
  
  if (action === "mark_all_present" || action === "mark_sick") {
    const token = payloadData?.token;
    if (token) {
      event.waitUntil(
        fetch("/api/push/quick-mark", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
          },
          body: JSON.stringify({ action })
        }).catch(err => console.error("Quick mark failed:", err))
      );
    }
  } else {
    // default action or view_routine
    const url = typeof payloadData === "object" ? payloadData.url : payloadData;
    event.waitUntil(self.clients.openWindow(url || "/"));
  }
});

self.addEventListener("sync", (event) => {
  if (event.tag === "sync-attendance") {
    event.waitUntil(processOfflineQueue());
  }
});

async function processOfflineQueue() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("rollbook-offline-sync", 1);
    
    request.onerror = () => reject(request.error);
    
    request.onsuccess = async (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains("sync-queue")) {
        return resolve();
      }
      
      const tx = db.transaction("sync-queue", "readwrite");
      const store = tx.objectStore("sync-queue");
      const getAllRequest = store.getAll();
      
      getAllRequest.onsuccess = async () => {
        const queue = getAllRequest.result;
        for (const item of queue) {
          try {
            const res = await fetch(item.url, {
              method: item.method,
              headers: item.headers,
              body: item.body,
              credentials: "same-origin"
            });
            if (res.ok || (res.status >= 400 && res.status < 500)) {
              // Delete from IDB using another transaction to avoid tx closing issues
              await new Promise((delResolve) => {
                const delTx = db.transaction("sync-queue", "readwrite");
                delTx.objectStore("sync-queue").delete(item.id).onsuccess = delResolve;
              });
            }
          } catch (err) {
            console.error("SW sync failed for item:", item, err);
            break; // Stop on network failure to maintain order
          }
        }
        resolve();
      };
      
      getAllRequest.onerror = () => reject(getAllRequest.error);
    };
  });
}