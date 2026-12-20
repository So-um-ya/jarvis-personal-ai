import { Bot, ImageIcon, PenLine, Search, Send, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AgentKind, StepStatus, WorkflowMode, WorkflowStatus } from "@/types/database";

export const AGENT_META: Record<AgentKind, { label: string; icon: LucideIcon }> = {
  image: { label: "Image agent", icon: ImageIcon },
  copywriter: { label: "Copywriter", icon: PenLine },
  research: { label: "Research agent", icon: Search },
  publisher: { label: "Publisher", icon: Send },
  assistant: { label: "Assistant agent", icon: Bot },
};

export const MODE_META: Record<WorkflowMode, { label: string; short: string; description: string }> = {
  ask_publish: {
    label: "Ask before publishing",
    short: "Ask before publishing",
    description: "Agents work freely; nothing is posted or sent without your yes.",
  },
  ask_each: { label: "Ask at every step", short: "Every step", description: "Review each result before the next step." },
  auto: { label: "Fully automatic", short: "Automatic", description: "Runs start to finish with no approvals." },
};

type Tone = "neutral" | "signal" | "warning" | "success" | "danger";

export const WORKFLOW_STATUS: Record<WorkflowStatus, { label: string; tone: Tone; live?: boolean }> = {
  planning: { label: "Planning", tone: "signal", live: true },
  awaiting_plan_approval: { label: "Review plan", tone: "warning" },
  queued: { label: "Starting", tone: "signal", live: true },
  running: { label: "Running", tone: "signal", live: true },
  waiting: { label: "Scheduled", tone: "neutral" },
  awaiting_approval: { label: "Needs approval", tone: "warning" },
  completed: { label: "Completed", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const STEP_STATUS: Record<StepStatus, { label: string; tone: Tone; live?: boolean }> = {
  pending: { label: "Waiting", tone: "neutral" },
  running: { label: "Working", tone: "signal", live: true },
  awaiting_approval: { label: "Needs approval", tone: "warning" },
  completed: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  skipped: { label: "Skipped", tone: "neutral" },
};

const TONE: Record<Tone, string> = {
  neutral: "border-border-strong text-muted-foreground",
  signal: "border-signal/30 text-signal",
  warning: "border-warning/35 text-warning",
  success: "border-success/30 text-success",
  danger: "border-destructive/35 text-destructive",
};

export function StatusPill({ meta, className }: { meta: { label: string; tone: Tone; live?: boolean }; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2 font-mono text-[10px] tracking-[0.1em] uppercase",
        TONE[meta.tone],
        className,
      )}
    >
      <span className="relative flex size-1.5">
        {meta.live && <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-60" />}
        <span className="relative size-1.5 rounded-full bg-current" />
      </span>
      {meta.label}
    </span>
  );
}

export function ModePicker({
  value,
  onChange,
  disabled,
}: {
  value: WorkflowMode;
  onChange: (mode: WorkflowMode) => void;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label="Approval mode" className="grid gap-2 sm:grid-cols-3">
      {(Object.keys(MODE_META) as WorkflowMode[]).map((mode) => (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={value === mode}
          disabled={disabled}
          onClick={() => onChange(mode)}
          className={cn(
            "rounded-lg border px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
            value === mode ? "border-signal/50 bg-signal-dim" : "bg-surface-1 hover:border-border-strong hover:bg-surface-2",
          )}
        >
          <span className="block text-[12.5px] font-medium">{MODE_META[mode].label}</span>
          <span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">{MODE_META[mode].description}</span>
        </button>
      ))}
    </div>
  );
}
