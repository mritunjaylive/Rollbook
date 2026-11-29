import { useCallback, useEffect, useState } from "react";
import {
  QUEUE_CHANGED_EVENT,
  SYNC_STATE_EVENT,
  getOfflineQueue,
} from "./idb";

export function useOfflineQueueCount() {
  const [count, setCount] = useState(0);
  const [online, setOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [syncing, setSyncing] = useState(false);

  const refresh = useCallback(async () => {
    if (typeof window === "undefined" || typeof indexedDB === "undefined") return;
    try {
      const q = await getOfflineQueue();
      setCount(q.length);
    } catch {
      // ignore IndexedDB unavailable
    }
  }, []);

  useEffect(() => {
    void refresh();

    function onOnline() {
      setOnline(true);
      void refresh();
    }
    function onOffline() {
      setOnline(false);
      void refresh();
    }
    function onQueueChanged() {
      void refresh();
    }
    function onSyncState(e: Event) {
      const detail = (e as CustomEvent<{ syncing?: boolean }>).detail;
      setSyncing(Boolean(detail?.syncing));
      void refresh();
    }

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(QUEUE_CHANGED_EVENT, onQueueChanged);
    window.addEventListener(SYNC_STATE_EVENT, onSyncState);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(QUEUE_CHANGED_EVENT, onQueueChanged);
      window.removeEventListener(SYNC_STATE_EVENT, onSyncState);
    };
  }, [refresh]);

  return { count, online, syncing, refresh };
}
