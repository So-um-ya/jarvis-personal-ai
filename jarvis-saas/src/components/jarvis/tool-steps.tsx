"use client";

import { AlertCircle, Check, FileText, Globe, Loader2, Search, Share2, Workflow, Eye } from "lucide-react";
import { usePreview } from "@/components/preview/preview";
import { cn } from "@/lib/utils";
import type { ToolKind, ToolStep } from "@/types/api";

const KIND_ICON: Record<ToolKind, typeof Globe> = {
  search: Search,
  browse: Globe,
  apps: Share2,
  files: FileText,
  workflow: Workflow,
};

/** Compact log of what Jarvis did with its tools for one answer. */
export function ToolSteps({ steps, className }: { steps: ToolStep[]; className?: string }) {
  const preview = usePreview();
  return (
    <ol className={cn("flex flex-col gap-1", className)} aria-label="Assistant activity">
      {steps.map((step) => {
        const Icon = KIND_ICON[step.kind] ?? Globe;
        return (
          <li key={step.id} className="flex items-start gap-2 text-[12.5px] leading-5 text-muted-foreground">
            <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
              {step.status === "running" ? (
                <Loader2 className="size-3.5 animate-spin text-signal" aria-label="In progress" />
              ) : step.status === "error" ? (
                <AlertCircle className="size-3.5 text-destructive" aria-label="Failed" />
              ) : (
                <Icon className="size-3.5" aria-hidden />
              )}
            </span>
            <span className="min-w-0">
              <span className={cn(step.status === "running" && "text-foreground")}>{step.label}</span>
              {step.detail && (
                <span className={cn("ml-1.5 text-subtle-foreground", step.status === "error" && "text-destructive/80")}>
                  · {step.detail}
                </span>
              )}
            </span>
            {step.status === "done" && <Check className="mt-1 size-3 shrink-0 text-success/70" aria-label="Done" />}
            {step.status === "done" && step.ref?.type === "preview" && (
              <button
                type="button"
                onClick={() => step.ref?.type === "preview" && preview.openApp(step.ref)}
                className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] text-signal outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Eye className="size-3" /> Preview
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
