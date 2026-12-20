"use client";

import { useEffect } from "react";

const EVERY_MS = 60_000;

/**
 * Keeps Jarvis's snapshot of the connected accounts fresh while the app is
 * open: a heartbeat about once a minute (and when the tab comes back into
 * view). The server refreshes only the apps that are due, so this is cheap.
 */
export function AccountContextSync() {
  useEffect(() => {
    let last = 0;
    const ping = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < EVERY_MS / 2) return;
      last = Date.now();
      void fetch("/api/context/sync", { method: "POST", keepalive: true }).catch(() => undefined);
    };
    const first = window.setTimeout(ping, 2_000);
    const timer = window.setInterval(ping, EVERY_MS);
    document.addEventListener("visibilitychange", ping);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ping);
    };
  }, []);
  return null;
}
