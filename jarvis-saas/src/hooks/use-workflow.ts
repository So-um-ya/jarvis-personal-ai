"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtimeConfig } from "@/components/shell/realtime-provider";
import { api } from "@/lib/client-api";
import { getSupabaseBrowserClient, subscribeAsUser } from "@/lib/supabase/browser";
import type { WorkflowDetail } from "@/types/api";

const ACTIVE = new Set(["planning", "queued", "running", "waiting"]);
const POLL_MS = 5000;

/**
 * One workflow, kept live: Realtime changes on the workflow and its steps
 * trigger a refetch; while it is actively running we also poll, so progress
 * shows even if Realtime is unavailable.
 */
export function useWorkflow(id: string, initial: WorkflowDetail | null = null) {
  const { url, anonKey } = useRealtimeConfig();
  const [workflow, setWorkflow] = useState<WorkflowDetail | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    try {
      setWorkflow(await api.getWorkflow(id));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [id]);

  useEffect(() => {
    // A burst of step updates becomes one refetch.
    const schedule = (delay = 250) => {
      window.clearTimeout(pending.current);
      pending.current = window.setTimeout(() => void refresh(), delay);
    };
    if (!initial) schedule(0);
    const supabase = getSupabaseBrowserClient(url, anonKey);
    const channel = supabase
      .channel(`workflow:${id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "workflows", filter: `id=eq.${id}` }, () => schedule())
      .on("postgres_changes", { event: "*", schema: "public", table: "workflow_steps", filter: `workflow_id=eq.${id}` }, () => schedule());
    const unsubscribe = subscribeAsUser(supabase, channel);
    return () => {
      window.clearTimeout(pending.current);
      unsubscribe();
    };
  }, [id, url, anonKey, refresh, initial]);

  const active = workflow ? ACTIVE.has(workflow.status) : true;
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [active, refresh]);

  return { workflow, setWorkflow, refresh, error };
}
