"use client";

import { CalendarClock, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type ScheduleSourceInput } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import { describeRule, upcomingRuns, WEEKDAYS, type ScheduleRule } from "@/lib/workflows/schedule-rules";
import type { ScheduleSummary } from "@/types/api";
import type { WorkflowMode } from "@/types/database";
import { copilotFriendly, useCopilotLive } from "./copilot/copilot-context";
import { MODE_META } from "./workflow-meta";

type Kind = ScheduleRule["kind"];

const KINDS: { kind: Kind; label: string }[] = [
  { kind: "once", label: "Once" },
  { kind: "daily", label: "Every day" },
  { kind: "weekdays", label: "Weekdays" },
  { kind: "weekly", label: "Weekly" },
  { kind: "monthly", label: "Monthly" },
  { kind: "hourly", label: "Every few hours" },
];
const HOURS = [1, 2, 3, 4, 6, 8, 12];
// Monday first, as most people read a week.
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function localInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Schedule a workflow (or edit a schedule): once or on repeat, with a preview of the next runs. */
export function ScheduleDialog({
  open,
  onOpenChange,
  source,
  existing,
  defaultName = "",
  defaultMode = "ask_publish",
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What to run (new schedules). */
  source?: ScheduleSourceInput | null;
  /** The schedule being edited. */
  existing?: ScheduleSummary | null;
  defaultName?: string;
  defaultMode?: WorkflowMode;
  onSaved?: (schedule: ScheduleSummary) => void;
}) {
  const { modal, onInteractOutside } = copilotFriendly(useCopilotLive());
  return (
    <Dialog modal={modal} open={open} onOpenChange={onOpenChange}>
      <DialogContent onInteractOutside={onInteractOutside} className="scrollbar-thin max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-lg">
        {open && (
          <ScheduleForm
            key={existing?.id ?? "new"}
            source={source}
            existing={existing}
            defaultName={defaultName}
            defaultMode={defaultMode}
            onDone={(schedule) => {
              onSaved?.(schedule);
              onOpenChange(false);
            }}
            onCancel={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ScheduleForm({
  source,
  existing,
  defaultName,
  defaultMode,
  onDone,
  onCancel,
}: {
  source?: ScheduleSourceInput | null;
  existing?: ScheduleSummary | null;
  defaultName: string;
  defaultMode: WorkflowMode;
  onDone: (schedule: ScheduleSummary) => void;
  onCancel: () => void;
}) {
  const router = useRouter();
  const start = existing?.rule;
  const [timezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [name, setName] = useState(existing?.name ?? defaultName);
  const [kind, setKind] = useState<Kind>(start?.kind ?? "daily");
  const [time, setTime] = useState(start && "time" in start && start.time ? start.time.padStart(5, "0") : "09:00");
  const [days, setDays] = useState<number[]>(start?.kind === "weekly" ? start.days : [1]);
  const [day, setDay] = useState(start?.kind === "monthly" ? start.day : 1);
  const [every, setEvery] = useState(start?.kind === "hourly" ? start.every : 4);
  const [at, setAt] = useState(() =>
    start?.kind === "once" ? localInput(new Date(start.at)) : localInput(new Date(Date.now() + 60 * 60_000)),
  );
  const [mode, setMode] = useState<WorkflowMode>(existing?.mode ?? defaultMode);
  const [busy, setBusy] = useState(false);

  const rule: ScheduleRule | null = useMemo(() => {
    switch (kind) {
      case "once": {
        const date = new Date(at);
        return Number.isFinite(date.getTime()) ? { kind, at: date.toISOString() } : null;
      }
      case "daily":
      case "weekdays":
        return { kind, time };
      case "weekly":
        return days.length ? { kind, time, days } : null;
      case "monthly":
        return { kind, time, day };
      case "hourly":
        return { kind, every };
    }
  }, [kind, at, time, days, day, every]);

  const [now] = useState(() => new Date());
  const upcoming = useMemo(() => (rule ? upcomingRuns(rule, timezone, 3, now) : []), [rule, timezone, now]);
  const format = (date: Date) => new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(date);
  const valid = Boolean(rule && name.trim() && upcoming.length);

  async function save() {
    if (!rule) return;
    setBusy(true);
    try {
      const schedule = existing
        ? await api.updateSchedule(existing.id, { name: name.trim(), rule, mode })
        : await api.createSchedule({ name: name.trim(), rule, mode, source: source! });
      toast.success(existing ? "Schedule updated" : `Scheduled: ${describeRule(rule)}`, {
        description: schedule.nextRunAt ? `Next run ${format(new Date(schedule.nextRunAt))}` : undefined,
        action: existing ? undefined : { label: "View", onClick: () => router.push("/workflows?tab=schedules") },
      });
      onDone(schedule);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const chip = (active: boolean) =>
    cn(
      "h-8 rounded-full border px-3 text-[12px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
      active ? "border-signal/50 bg-signal-dim text-foreground" : "bg-surface-1 text-muted-foreground hover:text-foreground",
    );

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        // This dialog can open from inside another form (the template dialog);
        // React events bubble through portals, so keep the submit here.
        e.stopPropagation();
        if (valid) void save();
      }}
    >
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <CalendarClock className="size-5 text-signal" /> {existing ? "Edit schedule" : "Schedule this workflow"}
        </DialogTitle>
        <DialogDescription>Each run starts a fresh workflow you can follow on the Workflows page.</DialogDescription>
      </DialogHeader>

      <div className="grid gap-1.5">
        <Label htmlFor="schedule-name">Name</Label>
        <Input id="schedule-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Morning AI news digest" />
      </div>

      <div className="grid gap-2">
        <span className="text-[13px] font-medium">Repeat</span>
        <div role="radiogroup" aria-label="Repeat" className="flex flex-wrap gap-1.5">
          {KINDS.map((k) => (
            <button key={k.kind} type="button" role="radio" aria-checked={kind === k.kind} onClick={() => setKind(k.kind)} className={chip(kind === k.kind)}>
              {k.label}
            </button>
          ))}
        </div>
      </div>

      {kind === "weekly" && (
        <div className="grid gap-2">
          <span className="text-[13px] font-medium">On</span>
          <div role="group" aria-label="Days" className="flex flex-wrap gap-1.5">
            {DAY_ORDER.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={days.includes(d)}
                onClick={() => setDays((list) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d]))}
                className={cn(chip(days.includes(d)), "w-12 px-0")}
              >
                {WEEKDAYS[d]}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-4">
        {kind === "once" && (
          <div className="grid gap-1.5">
            <Label htmlFor="schedule-at">Date and time</Label>
            <Input id="schedule-at" type="datetime-local" value={at} min={localInput(now)} onChange={(e) => setAt(e.target.value)} className="w-60" />
          </div>
        )}
        {kind === "monthly" && (
          <div className="grid gap-1.5">
            <Label htmlFor="schedule-day">Day of the month</Label>
            <select
              id="schedule-day"
              value={day}
              onChange={(e) => setDay(Number(e.target.value))}
              className="h-9 w-28 rounded-xl border bg-surface-1 px-3 text-[13.5px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        )}
        {kind === "hourly" ? (
          <div className="grid gap-1.5">
            <span className="text-[13px] font-medium">Every</span>
            <div role="radiogroup" aria-label="Every how many hours" className="flex flex-wrap gap-1.5">
              {HOURS.map((h) => (
                <button key={h} type="button" role="radio" aria-checked={every === h} onClick={() => setEvery(h)} className={chip(every === h)}>
                  {h === 1 ? "1 hour" : `${h} hours`}
                </button>
              ))}
            </div>
          </div>
        ) : (
          kind !== "once" && (
            <div className="grid gap-1.5">
              <Label htmlFor="schedule-time">At</Label>
              <Input id="schedule-time" type="time" value={time} onChange={(e) => setTime(e.target.value || "09:00")} className="w-32" />
            </div>
          )
        )}
      </div>

      <div className="grid gap-1.5 rounded-xl border bg-surface-2/50 px-3.5 py-3">
        <p className="label-mono text-[9.5px] text-subtle-foreground">Next runs · {timezone.replace(/_/g, " ")}</p>
        {upcoming.length ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            {upcoming.map((date) => (
              <li key={date.toISOString()}>{format(date)}</li>
            ))}
            {kind !== "once" && <li className="text-muted-foreground">…</li>}
          </ul>
        ) : (
          <p className="text-[12.5px] text-warning">{kind === "weekly" ? "Pick at least one day." : "Pick a time in the future."}</p>
        )}
      </div>

      <div role="radiogroup" aria-label="Approvals" className="grid gap-2">
        <span className="text-[13px] font-medium">Approvals</span>
        {(Object.keys(MODE_META) as WorkflowMode[]).map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            onClick={() => setMode(value)}
            className={cn(
              "rounded-xl border px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              mode === value ? "border-signal/50 bg-signal-dim" : "bg-surface-1 hover:border-border-strong",
            )}
          >
            <span className="block text-[12.5px] font-medium">{MODE_META[value].label}</span>
            <span className="block text-[11.5px] text-muted-foreground">{MODE_META[value].description}</span>
          </button>
        ))}
        <p className="text-[12px] text-muted-foreground">
          {mode === "auto"
            ? "Runs completely on its own, including posting and sending."
            : "Each run pauses for your yes before anything is posted or sent. Choose Fully automatic to run unattended."}
        </p>
      </div>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!valid || busy}>
          {busy ? <Loader2 className="animate-spin" /> : <CalendarClock />} {existing ? "Save schedule" : "Schedule it"}
        </Button>
      </DialogFooter>
    </form>
  );
}
