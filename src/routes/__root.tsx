import { useEffect, useState } from "react";
import { Analytics } from "@vercel/analytics/react";
import { toast } from "sonner";
import { createServerFn } from "@tanstack/react-start";
import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import {
  getCachedSessionUser,
  setCachedSessionUser,
} from "@/lib/auth/session-cache";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { AppProviders } from "@/components/providers";
import { processOfflineQueue } from "@/lib/idb";
import appCss from "../styles.css?url";

const APP_NAME = "Rollbook";

const fetchSessionUser = createServerFn({ method: "GET" }).handler(async () => {
  const { getSessionUser } = await import("@/lib/auth/verify.server");
  const u = await getSessionUser();
  return u ? { id: u.id, email: u.email } : null;
});

export const Route = createRootRoute({
  beforeLoad: async () => {
    if (typeof window !== "undefined") {
      const cached = getCachedSessionUser();
      if (cached.hit) return { sessionUser: cached.user };
    }
    const user = await fetchSessionUser();
    if (typeof window !== "undefined") {
      setCachedSessionUser(user);
    }
    return { sessionUser: user };
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: APP_NAME },
      {
        name: "description",
        content: "College attendance, credit, and 75% tracker that syncs across your devices.",
      },
      { name: "theme-color", content: "#1f4d47" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "preconnect",
        href: "https://fonts.gstatic.com",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Cinzel:wght@600;700&family=Figtree:wght@400;500;600;700&family=Newsreader:opsz,wght@6..72,500;6..72,600;6..72,700&display=swap",
      },
      { rel: "manifest", href: "/manifest.json" },
      { rel: "apple-touch-icon", href: "/__grok/rollbook-180.png" },
    ],
    scripts: [
      {
        // Runs synchronously before CSS renders \u2014 the ONLY way to avoid a
        // "flash of wrong theme" on first paint. Reads localStorage preference,
        // falls back to prefers-color-scheme, and sets data-theme on <html>.
        children: `(function(){var t=localStorage.getItem('rollbook-theme');if(t==='dark'||t==='light'){document.documentElement.setAttribute('data-theme',t);}else if(window.matchMedia('(prefers-color-scheme: dark)').matches){document.documentElement.setAttribute('data-theme','dark');}})();`,
      },
      {
        children: `if ('serviceWorker' in navigator) { window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js'); }); }`,
      },
    ],
  }),
  component: Root,
});

function Root() {
  const { sessionUser } = Route.useRouteContext();
  const [analyticsReady, setAnalyticsReady] = useState(false);

  // Seed client session cache from SSR context on first load so client tab
  // switches avoid a redundant fetchSessionUser() RPC.
  useEffect(() => {
    if (!getCachedSessionUser().hit) {
      setCachedSessionUser(sessionUser ?? null);
    }
  }, [sessionUser]);

  // Register SW and surface update prompt when a new worker takes over.
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {});

    // Show a toast when a new SW takes over so the user can refresh
    // intentionally, rather than getting a silent reload mid-form-entry.
    let reloadPending = false;
    const handleControllerChange = () => {
      if (reloadPending) return;
      reloadPending = true;
      toast("Update available", {
        description: "A new version of Rollbook is ready.",
        action: {
          label: "Refresh",
          onClick: () => window.location.reload(),
        },
        duration: Infinity,
      });
    };
    navigator.serviceWorker.addEventListener("controllerchange", handleControllerChange);
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", handleControllerChange);
    };
  }, []);

  // Process any queued offline marks after initial paint + whenever the browser
  // regains connectivity (separate effect so SW registration never short-circuits it).
  useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;
    const flush = () => {
      if (!cancelled) void processOfflineQueue();
    };
    let idleId: number | undefined;
    let timerId: ReturnType<typeof setTimeout> | undefined;
    if (typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(flush, { timeout: 1500 });
    } else {
      timerId = setTimeout(flush, 150);
    }

    const handleOnline = () => {
      void processOfflineQueue();
    };
    window.addEventListener("online", handleOnline);
    return () => {
      cancelled = true;
      if (idleId !== undefined && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
      if (timerId !== undefined) clearTimeout(timerId);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  // Mount Vercel Analytics after hydration/idle so it stays off the critical path.
  useEffect(() => {
    if (typeof window === "undefined") return;
    let idleId: number | undefined;
    let timerId: ReturnType<typeof setTimeout> | undefined;
    const enable = () => setAnalyticsReady(true);
    if (typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(enable, { timeout: 2500 });
    } else {
      timerId = setTimeout(enable, 1000);
    }
    return () => {
      if (idleId !== undefined && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
      if (timerId !== undefined) clearTimeout(timerId);
    };
  }, []);

  return (
    <html lang="en" className="antialiased" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <AuthProvider>
          <AppProviders>
            <Outlet />
          </AppProviders>
        </AuthProvider>
        {analyticsReady ? <Analytics /> : null}
        <Scripts />
      </body>
    </html>
  );
}
