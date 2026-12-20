"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient, subscribeAsUser } from "@/lib/supabase/browser";
import type { ActivityEvent } from "@/types/api";

const POLL_MS = 8000;

/**
 * Streams the user's activity as it happens: tool use (tool_events) and their
 * own messages. Uses Supabase Realtime, and falls back to polling
 * /api/activity if Realtime can't connect.
 */
export function useLiveActivity(options: {
  userId: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  onEvent: (event: ActivityEvent) => void;
}) {
  const [mode, setMode] = useState<"connecting" | "live" | "polling">("connecting");
  const onEventRef = useRef(options.onEvent);
  useEffect(() => {
    onEventRef.current = options.onEvent;
  });
  const { userId, supabaseUrl, supabaseAnonKey } = options;

  useEffect(() => {
    const seen = new Set<string>();
    const emit = (event: ActivityEvent) => {
      if (seen.has(event.id)) return;
      seen.add(event.id);
      onEventRef.current(event);
    };

    let pollTimer: number | undefined;
    let since = new Date().toISOString();
    const poll = async () => {
      try {
        const response = await fetch(`/api/activity?since=${encodeURIComponent(since)}`, { cache: "no-store" });
        if (response.ok) {
          const { activity } = (await response.json()) as { activity: ActivityEvent[] };
          for (const event of activity) {
            emit(event);
            if (event.createdAt > since) since = event.createdAt;
          }
        }
      } catch {
        // Try again on the next tick.
      }
    };
    const startPolling = () => {
      if (pollTimer) return;
      setMode("polling");
      pollTimer = window.setInterval(poll, POLL_MS);
    };

    const supabase = getSupabaseBrowserClient(supabaseUrl, supabaseAnonKey);
    const channel = supabase
      .channel(`activity:${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "tool_events", filter: `user_id=eq.${userId}` },
        (payload) => {
          const row = payload.new as { id: string; node: string; label: string | null; status: "done" | "error"; created_at: string };
          emit({ id: row.id, node: row.node, label: row.label ?? row.node, status: row.status, createdAt: row.created_at });
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `user_id=eq.${userId}` },
        (payload) => {
          const row = payload.new as { id: string; role: string; source: string; created_at: string };
          if (row.role !== "user") return;
          emit({
            id: row.id,
            node: row.source === "voice" ? "voice" : "text",
            label: row.source === "voice" ? "You spoke to Jarvis" : "You messaged Jarvis",
            status: "done",
            createdAt: row.created_at,
          });
        },
      );
    const unsubscribe = subscribeAsUser(supabase, channel, (status) => {
        if (status === "SUBSCRIBED") {
          setMode("live");
          if (pollTimer) {
            window.clearInterval(pollTimer);
            pollTimer = undefined;
          }
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          startPolling();
        }
      });

    return () => {
      window.clearInterval(pollTimer);
      unsubscribe();
    };
  }, [userId, supabaseUrl, supabaseAnonKey]);

  return mode;
}
