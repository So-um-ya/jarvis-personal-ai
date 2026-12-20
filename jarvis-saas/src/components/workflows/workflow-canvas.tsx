"use client";

import { AlertTriangle, Check, MessageSquareText, Pencil, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { WorkflowDetail, WorkflowStep } from "@/types/api";
import { isEditableStep } from "./step-editor";
import { AGENT_META } from "./workflow-meta";

interface CanvasProps {
  workflow: WorkflowDetail;
  /** Set when the plan can change: open the editor for a step that hasn't run. */
  onEdit?: (step: WorkflowStep) => void;
  /** Add a step after the given step (null = at the start). */
  onAdd?: (afterStepId: string | null, afterLabel: string) => void;
}

/**
 * The workflow as an n8n-style node graph: the request as the trigger, then
 * one node per agent step, joined by connectors that show progress. When the
 * plan is editable, nodes that haven't run open the editor and connectors
 * offer a "+" to insert a step.
 */
export function WorkflowCanvas({ workflow, onEdit, onAdd }: CanvasProps) {
  const planning = workflow.status === "planning";
  // Steps can be inserted only after everything that has started.
  const lastStarted = workflow.steps.reduce((max, s, i) => (isEditableStep(s) ? max : i), -1);
  const canAddAfter = (index: number) => Boolean(onAdd) && index >= lastStarted;

  return (
    <section aria-label="Workflow graph" className="@container bg-dots scrollbar-thin overflow-x-auto rounded-2xl border shadow-raised">
      <ol className="mx-auto flex w-max items-start px-3 pt-8 pb-6 sm:px-5">
        <li className="flex items-start">
          <div className="flex w-24 flex-col items-center gap-2 text-center">
            <span className="flex h-[72px] w-[84px] items-center justify-center rounded-l-[2.25rem] rounded-r-2xl border-2 border-border-strong bg-surface-1 shadow-raised">
              <MessageSquareText className="size-6 text-signal" />
            </span>
            <span className="text-[12px] leading-tight font-medium">Your request</span>
            <span className="label-mono text-[9.5px] text-subtle-foreground">Trigger</span>
          </div>
        </li>
        {planning && (
          <li className="flex items-start">
            <Connector state="active" />
            <div className="flex w-24 flex-col items-center gap-2 text-center">
              <span className="flex size-[72px] animate-pulse items-center justify-center rounded-2xl border-2 border-dashed border-signal/60 bg-surface-1" />
              <span className="text-[12px] text-muted-foreground">Planning…</span>
            </div>
          </li>
        )}
        {workflow.steps.map((step, index) => {
          const previous = index === 0 ? null : workflow.steps[index - 1];
          const reached = !previous || previous.status === "completed" || previous.status === "skipped";
          const editable = Boolean(onEdit) && isEditableStep(step);
          return (
            <li key={step.id} className="flex items-start">
              <Connector
                state={step.status === "running" ? "active" : reached && step.status !== "pending" ? "done" : reached ? "ready" : "idle"}
                onAdd={canAddAfter(index - 1) ? () => onAdd?.(previous?.id ?? null, previous ? `after “${previous.title}”` : "first") : undefined}
              />
              <StepNode step={step} onEdit={editable ? () => onEdit?.(step) : undefined} />
            </li>
          );
        })}
        {onAdd && !planning && workflow.steps.length > 0 && (
          <li className="flex items-start">
            <Connector state="idle" />
            <button
              type="button"
              onClick={() => {
                const last = workflow.steps.at(-1)!;
                onAdd(last.id, `after “${last.title}”`);
              }}
              aria-label="Add a step at the end"
              title="Add a step"
              className="mt-4 flex size-10 items-center justify-center rounded-xl border-2 border-dashed border-border-strong bg-surface-1/60 text-muted-foreground outline-none transition-colors hover:border-signal hover:text-signal focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-5" />
            </button>
          </li>
        )}
      </ol>
    </section>
  );
}

function Connector({ state, onAdd }: { state: "done" | "active" | "ready" | "idle"; onAdd?: () => void }) {
  return (
    <div className="group/connector relative mt-[35px] flex w-[clamp(1.5rem,4.5cqi,5rem)] shrink-0 items-center">
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", state === "idle" ? "bg-border-strong" : state === "active" ? "bg-signal" : "bg-success")} />
      <span
        aria-hidden
        className={cn(
          "h-[2px] flex-1",
          state === "done" && "bg-success",
          state === "ready" && "bg-success/50",
          state === "idle" && "border-t-2 border-dashed border-border-strong bg-transparent",
          state === "active" && "animate-pulse bg-[linear-gradient(90deg,var(--success),var(--signal))]",
        )}
      />
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", state === "idle" ? "bg-border-strong" : state === "active" ? "bg-signal" : "bg-success")} />
      {onAdd && (
        <button
          type="button"
          onClick={onAdd}
          aria-label="Insert a step here"
          className="absolute top-1/2 left-1/2 flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border bg-surface-1 text-muted-foreground opacity-70 shadow-raised outline-none transition-all hover:scale-110 hover:border-signal hover:text-signal hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover/connector:opacity-100"
        >
          <Plus className="size-3" />
        </button>
      )}
    </div>
  );
}

function StepNode({ step, onEdit }: { step: WorkflowStep; onEdit?: () => void }) {
  const meta = AGENT_META[step.agent];
  const Icon = meta.icon;
  const waiting = step.status === "awaiting_approval";
  const body = (
    <>
      <span
        className={cn(
          "relative flex size-[72px] items-center justify-center rounded-2xl border-2 bg-surface-1 shadow-raised transition-transform group-hover:-translate-y-0.5",
          step.status === "completed" && "border-success",
          step.status === "running" && "border-signal shadow-[0_0_0_6px_color-mix(in_srgb,var(--signal)_15%,transparent)]",
          waiting && "border-warning",
          step.status === "failed" && "border-destructive",
          step.status === "pending" && "border-border-strong",
          step.status === "skipped" && "border-dashed border-border-strong opacity-50",
          onEdit && "group-hover:border-signal",
        )}
      >
        <Icon className={cn("size-6", step.status === "running" ? "text-signal" : step.status === "pending" ? "text-muted-foreground" : "text-foreground")} />
        {step.status === "running" && <span className="absolute inset-0 animate-ping rounded-2xl border-2 border-signal/40" />}
        {(step.status === "completed" || waiting || step.status === "failed") && (
          <span
            className={cn(
              "absolute -right-2 -bottom-2 flex size-5 items-center justify-center rounded-full border-2 border-background text-white",
              step.status === "completed" && "bg-success",
              waiting && "bg-warning",
              step.status === "failed" && "bg-destructive",
            )}
          >
            {step.status === "completed" ? <Check className="size-3" /> : step.status === "failed" ? <X className="size-3" /> : <AlertTriangle className="size-2.5" />}
          </span>
        )}
        {onEdit && (
          <span className="absolute -top-2 -right-2 flex size-5 items-center justify-center rounded-full border bg-surface-1 text-muted-foreground opacity-0 shadow-raised transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            <Pencil className="size-2.5" />
          </span>
        )}
      </span>
      <span className="line-clamp-2 text-[12px] leading-tight font-medium">{step.title}</span>
      <span className={cn("label-mono text-[9.5px]", waiting ? "text-warning" : "text-subtle-foreground")}>{waiting ? "Needs you" : meta.label}</span>
    </>
  );
  const className = "group flex w-24 flex-col items-center gap-2 rounded-xl text-center outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return onEdit ? (
    <button type="button" onClick={onEdit} className={className} aria-label={`Edit step: ${step.title}`}>
      {body}
    </button>
  ) : (
    <a href={`#step-${step.id}`} className={className}>
      {body}
    </a>
  );
}
