"use client";

import { useEffect } from "react";
import { useRealtimeConfig } from "@/components/shell/realtime-provider";
import { api } from "@/lib/client-api";
import { getSupabaseBrowserClient, subscribeAsUser } from "@/lib/supabase/browser";
import type { WorkflowStatus } from "@/types/database";

const ANNOUNCE = new Set<WorkflowStatus>(["awaiting_plan_approval", "awaiting_approval", "waiting", "completed", "failed"]);

/**
 * While a voice call is live, tells Jarvis the moment one of the user's
 * workflows needs them, is scheduled, finishes or fails, with the real
 * details, so it never has to guess about progress.
 */
export function useWorkflowVoiceUpdates(active: boolean, notify: (text: string, speak: boolean) => void) {
  const { userId, url, anonKey } = useRealtimeConfig();

  useEffect(() => {
    if (!active) return;
    const announced = new Map<string, WorkflowStatus>();
    const supabase = getSupabaseBrowserClient(url, anonKey);
    const channel = supabase
      .channel(`workflow-voice:${userId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "workflows", filter: `user_id=eq.${userId}` }, (payload) => {
        const row = payload.new as { id: string; status: WorkflowStatus };
        if (!ANNOUNCE.has(row.status) || announced.get(row.id) === row.status) return;
        announced.set(row.id, row.status);
        api
          .getWorkflow(row.id)
          .then((workflow) => {
            if (workflow.status !== row.status) return; // already moved on
            const waiting = workflow.steps.find((s) => s.status === "awaiting_approval");
            const last = [...workflow.steps].reverse().find((s) => s.status === "completed");
            const failed = workflow.steps.find((s) => s.status === "failed");
            const facts =
              workflow.status === "awaiting_plan_approval"
                ? `Its plan is ready: ${workflow.steps.map((s, i) => `${i + 1}. ${s.title} (${s.agent})`).join("; ")}. Nothing has run yet.`
                : workflow.status === "awaiting_approval" && waiting
                  ? `It is paused, waiting for the user's approval of step ${waiting.position + 1}, "${waiting.title}" (${waiting.agent}).${waiting.output.text ? ` Its result: ${waiting.output.text.slice(0, 500)}` : " Approving runs that step."}`
                  : workflow.status === "waiting"
                    ? `It is scheduled and will continue at ${workflow.runAfter ?? "the scheduled time"}.`
                    : workflow.status === "completed"
                      ? `It finished. Final result: ${(workflow.summary ?? last?.output.text ?? "").slice(0, 700)}`
                      : `It stopped: ${(failed?.error ?? workflow.error ?? "a step failed").slice(0, 400)}`;
            notify(
              `[Workflow update] "${workflow.title}" (id ${workflow.id}): ${facts} Briefly tell the user this in one or two sentences, using only these facts.`,
              true,
            );
          })
          .catch(() => undefined);
      });
    const unsubscribe = subscribeAsUser(supabase, channel);
    return () => {
      unsubscribe();
    };
  }, [active, userId, url, anonKey, notify]);
}
