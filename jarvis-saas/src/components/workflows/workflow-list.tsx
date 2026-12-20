"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRealtimeConfig } from "@/components/shell/realtime-provider";
import { api } from "@/lib/client-api";
import { formatRelative } from "@/lib/format";
import { getSupabaseBrowserClient, subscribeAsUser } from "@/lib/supabase/browser";
import type { WorkflowSummary } from "@/types/api";
import { StatusPill, WORKFLOW_STATUS } from "./workflow-meta";

/** All workflows, refreshed live as any of them changes. */
export function WorkflowList({ initial }: { initial: WorkflowSummary[] }) {
  const { userId, url, anonKey } = useRealtimeConfig();
  const [workflows, setWorkflows] = useState(initial);

  useEffect(() => {
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        api.listWorkflows().then(setWorkflows).catch(() => undefined);
      }, 300);
    };
    const supabase = getSupabaseBrowserClient(url, anonKey);
    const channel = supabase
      .channel(`workflow-list:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "workflows", filter: `user_id=eq.${userId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "workflow_steps", filter: `user_id=eq.${userId}` }, refresh);
    const unsubscribe = subscribeAsUser(supabase, channel);
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [userId, url, anonKey]);

  if (!workflows.length) {
    return (
      <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        No workflows yet. Describe a job above, or ask Jarvis in a chat or call.
      </p>
    );
  }

  return (
    <ul className="divide-y overflow-hidden rounded-xl border bg-surface-1">
      {workflows.map((workflow) => (
        <li key={workflow.id}>
          <Link
            href={`/workflows/${workflow.id}`}
            className="flex items-center gap-4 px-5 py-4 outline-none transition-colors hover:bg-surface-2 focus-visible:bg-surface-2"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-medium">{workflow.title}</p>
              <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                {workflow.stepCount ? `${workflow.completedSteps}/${workflow.stepCount} steps · ` : ""}
                <span suppressHydrationWarning>{formatRelative(workflow.updatedAt)}</span>
              </p>
            </div>
            <StatusPill meta={WORKFLOW_STATUS[workflow.status]} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
