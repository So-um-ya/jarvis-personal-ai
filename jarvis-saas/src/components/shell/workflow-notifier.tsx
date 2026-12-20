"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";
import { getSupabaseBrowserClient, subscribeAsUser } from "@/lib/supabase/browser";
import type { WorkflowStatus } from "@/types/database";
import { useRealtimeConfig } from "./realtime-provider";

const NOTIFY: Partial<Record<WorkflowStatus, (title: string) => { kind: "info" | "success" | "error"; text: string }>> = {
  awaiting_plan_approval: (t) => ({ kind: "info", text: `Plan ready for “${t}”. Review it to start.` }),
  awaiting_approval: (t) => ({ kind: "info", text: `“${t}” is waiting for your approval.` }),
  completed: (t) => ({ kind: "success", text: `“${t}” finished.` }),
  failed: (t) => ({ kind: "error", text: `“${t}” stopped. Open it to see why.` }),
};

/** App-wide toasts when a workflow needs the user or finishes, wherever they are. */
export function WorkflowNotifier() {
  const { userId, url, anonKey } = useRealtimeConfig();
  const router = useRouter();

  useEffect(() => {
    const last = new Map<string, WorkflowStatus>();
    const supabase = getSupabaseBrowserClient(url, anonKey);
    const channel = supabase
      .channel(`workflow-notify:${userId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "workflows", filter: `user_id=eq.${userId}` }, (payload) => {
        const row = payload.new as { id: string; title: string; status: WorkflowStatus };
        if (last.get(row.id) === row.status) return;
        last.set(row.id, row.status);
        const note = NOTIFY[row.status]?.(row.title);
        // Don't notify about a workflow the user is looking at.
        if (!note || window.location.pathname === `/workflows/${row.id}`) return;
        toast[note.kind](note.text, {
          action: { label: "Open", onClick: () => router.push(`/workflows/${row.id}`) },
          duration: note.kind === "info" ? 10000 : 6000,
        });
      });
    const unsubscribe = subscribeAsUser(supabase, channel);
    return () => {
      unsubscribe();
    };
  }, [userId, url, anonKey, router]);

  return null;
}
