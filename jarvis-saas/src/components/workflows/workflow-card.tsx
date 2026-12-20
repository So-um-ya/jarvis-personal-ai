"use client";

import { ArrowUpRight, Workflow } from "lucide-react";
import Link from "next/link";
import { useWorkflow } from "@/hooks/use-workflow";
import { cn } from "@/lib/utils";
import { AGENT_META, StatusPill, WORKFLOW_STATUS } from "./workflow-meta";

/** Live, compact view of a workflow, shown in the chat where it was started. */
export function WorkflowCard({ id, className }: { id: string; className?: string }) {
  const { workflow, error } = useWorkflow(id);

  if (!workflow) {
    return (
      <div className={cn("flex items-center gap-3 rounded-xl border bg-surface-1 px-4 py-3 text-[13px] text-muted-foreground", className)}>
        <Workflow className="size-4" /> {error ?? "Loading workflow…"}
      </div>
    );
  }

  const current = workflow.steps.find((s) => s.status !== "completed" && s.status !== "skipped");
  const needsYou = workflow.status === "awaiting_approval" || workflow.status === "awaiting_plan_approval";
  const progress = workflow.steps.length ? (workflow.completedSteps / workflow.steps.length) * 100 : 0;

  return (
    <Link
      href={`/workflows/${workflow.id}`}
      className={cn(
        "group block max-w-md rounded-xl border bg-surface-1 p-4 outline-none transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring",
        needsYou && "border-warning/40",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-signal-dim text-signal">
            <Workflow className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13.5px] font-medium">{workflow.title}</p>
            <p className="text-[11.5px] text-muted-foreground">
              {workflow.steps.length ? `${workflow.completedSteps} of ${workflow.steps.length} steps` : "Planning steps…"}
            </p>
          </div>
        </div>
        <StatusPill meta={WORKFLOW_STATUS[workflow.status]} />
      </div>
      {workflow.steps.length > 0 && (
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-surface-3">
          <div className="h-full bg-signal transition-[width] duration-500" style={{ width: `${progress}%` }} />
        </div>
      )}
      {workflow.steps.length > 0 && (
        <ol className="mt-3 flex flex-wrap gap-1.5" aria-label="Agents">
          {workflow.steps.map((step) => {
            const Icon = AGENT_META[step.agent].icon;
            return (
              <li
                key={step.id}
                title={`${AGENT_META[step.agent].label}: ${step.title}`}
                className={cn(
                  "flex size-6 items-center justify-center rounded-md border",
                  step.status === "completed" && "border-success/40 text-success",
                  step.status === "running" && "animate-pulse border-signal text-signal",
                  step.status === "awaiting_approval" && "border-warning/50 text-warning",
                  step.status === "failed" && "border-destructive/50 text-destructive",
                  (step.status === "pending" || step.status === "skipped") && "text-subtle-foreground",
                )}
              >
                <Icon className="size-3" />
              </li>
            );
          })}
        </ol>
      )}
      <p className="mt-3 flex items-center justify-between gap-2 text-[12.5px]">
        <span className={cn("truncate", needsYou ? "text-warning" : "text-muted-foreground")}>
          {workflow.status === "awaiting_plan_approval"
            ? "Review the plan to start"
            : workflow.status === "awaiting_approval"
              ? `Approve: ${current?.title ?? "next step"}`
              : workflow.status === "completed"
                ? "Finished"
                : workflow.status === "failed"
                  ? (workflow.error ?? "Stopped")
                  : current
                    ? `${AGENT_META[current.agent].label}: ${current.title}`
                    : "Working…"}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-signal group-hover:underline">
          {needsYou ? "Review" : "Open"} <ArrowUpRight className="size-3" />
        </span>
      </p>
    </Link>
  );
}
