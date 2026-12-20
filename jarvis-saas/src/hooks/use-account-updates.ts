"use client";

import { useEffect } from "react";
import { useRealtimeConfig } from "@/components/shell/realtime-provider";
import { getSupabaseBrowserClient, subscribeAsUser } from "@/lib/supabase/browser";

/**
 * While a voice call is live, quietly passes Jarvis what's new in the user's
 * connected accounts (a new email, a new event, new comments) as soon as the
 * background sync sees it, so answers stay current mid-call. Jarvis doesn't
 * interrupt to announce it; it just knows.
 */
export function useAccountUpdates(active: boolean, notify: (text: string, speak: boolean) => void) {
  const { userId, url, anonKey } = useRealtimeConfig();

  useEffect(() => {
    if (!active) return;
    const seen = new Map<string, string>();
    const supabase = getSupabaseBrowserClient(url, anonKey);
    const onChange = (payload: { new: unknown }) => {
      const row = payload.new as { app?: string; changes?: unknown; changed_at?: string | null; summary?: string };
      if (!row?.app || !row.changed_at || seen.get(row.app) === row.changed_at) return;
      seen.set(row.app, row.changed_at);
      const changes = Array.isArray(row.changes) ? row.changes.filter((c): c is string => typeof c === "string") : [];
      if (!changes.length) return;
      notify(`[Account update] ${changes.join("; ")}. (${row.app} now: ${row.summary ?? ""}) Keep this in mind; mention it only if relevant or asked.`, false);
    };
    const channel = supabase
      .channel(`account-updates:${userId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "app_snapshots", filter: `user_id=eq.${userId}` }, onChange)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "app_snapshots", filter: `user_id=eq.${userId}` }, onChange);
    const unsubscribe = subscribeAsUser(supabase, channel);
    return () => {
      unsubscribe();
    };
  }, [active, userId, url, anonKey, notify]);
}
