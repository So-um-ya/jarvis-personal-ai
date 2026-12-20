"use client";

import { CalendarClock, Loader2, MousePointerClick, Pencil, Play, Trash2, TriangleAlert, Workflow } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/client-api";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ScheduleSummary } from "@/types/api";
import type { WorkflowStatus } from "@/types/database";
import { ScheduleDialog } from "./schedule-dialog";
import { TemplateFlow } from "./template-flow";
import { MODE_META, StatusPill, WORKFLOW_STATUS } from "./workflow-meta";

/** Every scheduled workflow: when it runs next, what happened last time, and controls. */
export function SchedulesView({ initial, loadError }: { initial: ScheduleSummary[]; loadError: string | null }) {
  const router = useRouter();
  const [schedules, setSchedules] = useState(initial);
  const [editing, setEditing] = useState<ScheduleSummary | null>(null);
  const [deleting, setDeleting] = useState<ScheduleSummary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(() => {
    api.listSchedules().then(setSchedules).catch(() => undefined);
  }, []);
  // Next/last run times move on their own; keep the list current.
  useEffect(() => {
    const timer = window.setInterval(reload, 30_000);
    return () => window.clearInterval(timer);
  }, [reload]);

  const replace = (schedule: ScheduleSummary) => setSchedules((list) => list.map((s) => (s.id === schedule.id ? schedule : s)));

  async function toggle(schedule: ScheduleSummary, enabled: boolean) {
    setBusy(schedule.id);
    try {
      replace(await api.updateSchedule(schedule.id, { enabled }));
      toast.success(enabled ? "Schedule resumed" : "Schedule paused");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function runNow(schedule: ScheduleSummary) {
    setBusy(schedule.id);
    try {
      const workflow = await api.runScheduleNow(schedule.id);
      toast.success(`Started “${schedule.name}”`, { action: { label: "Open", onClick: () => router.push(`/workflows/${workflow.id}`) } });
      reload();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(schedule: ScheduleSummary) {
    try {
      await api.deleteSchedule(schedule.id);
      setSchedules((list) => list.filter((s) => s.id !== schedule.id));
      toast.success("Schedule deleted");
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  const when = (iso: string) => new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

  return (
    <section aria-labelledby="schedules" className="grid gap-5">
      <div>
        <h2 id="schedules" className="text-sm font-medium">
          Schedules
        </h2>
        <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
          Workflows that run on their own, once or on repeat. Schedule one from the builder, a template or any workflow, or just ask Jarvis: “Send me the AI news
          digest every weekday at 8am.”
        </p>
      </div>

      {loadError ? (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-[13px] text-destructive">
          {loadError}
        </p>
      ) : schedules.length === 0 ? (
        <div className="grid justify-items-center gap-4 rounded-2xl border border-dashed bg-surface-1/60 px-6 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl border-2 border-border-strong bg-surface-1 text-signal">
            <CalendarClock className="size-6" />
          </span>
          <div className="grid gap-1">
            <p className="text-[15px] font-medium">Nothing scheduled yet</p>
            <p className="max-w-md text-[13px] text-muted-foreground">Build a workflow or pick a template, then choose Schedule to run it at a set time or every day.</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild size="sm">
              <Link href="/workflows/builder">
                <MousePointerClick /> Open the builder
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/workflows?tab=templates">
                <Workflow /> Browse templates
              </Link>
            </Button>
          </div>
        </div>
      ) : (
        <ul className="grid gap-3">
          {schedules.map((schedule) => (
            <li key={schedule.id}>
              <article className={cn("grid gap-4 rounded-2xl border bg-surface-1 p-5 shadow-raised", !schedule.enabled && "opacity-75")}>
                <header className="flex flex-wrap items-start gap-3">
                  <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl border-2 bg-surface-2", schedule.enabled ? "border-signal/50 text-signal" : "border-border-strong text-muted-foreground")}>
                    <CalendarClock className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-[15px] font-medium">{schedule.name}</h3>
                    <p className="text-[13px] text-muted-foreground">{schedule.description}</p>
                  </div>
                  <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
                    {schedule.enabled ? "On" : "Paused"}
                    <Switch checked={schedule.enabled} disabled={busy === schedule.id} onCheckedChange={(on) => void toggle(schedule, on)} aria-label={schedule.enabled ? "Pause schedule" : "Resume schedule"} />
                  </label>
                </header>

                {schedule.steps ? (
                  <div className="bg-dots scrollbar-thin overflow-x-auto rounded-xl border px-3 py-2.5">
                    <TemplateFlow steps={schedule.steps.map((s) => ({ ...s, instructions: "" }))} />
                  </div>
                ) : (
                  schedule.request && <p className="line-clamp-2 rounded-xl border bg-surface-2/50 px-3 py-2 text-[12.5px] text-muted-foreground">“{schedule.request}”</p>
                )}

                <dl className="grid gap-3 text-[12.5px] sm:grid-cols-3">
                  <div className="grid gap-0.5">
                    <dt className="label-mono text-[9.5px] text-subtle-foreground">Next run</dt>
                    <dd suppressHydrationWarning>{schedule.enabled && schedule.nextRunAt ? `${when(schedule.nextRunAt)} · ${formatRelative(schedule.nextRunAt)}` : schedule.enabled ? "Finished" : "Paused"}</dd>
                  </div>
                  <div className="grid gap-0.5">
                    <dt className="label-mono text-[9.5px] text-subtle-foreground">Last run</dt>
                    <dd className="flex min-w-0 items-center gap-2">
                      {schedule.lastWorkflow ? (
                        <>
                          <Link href={`/workflows/${schedule.lastWorkflow.id}`} className="truncate text-signal hover:underline" suppressHydrationWarning>
                            {schedule.lastRunAt ? formatRelative(schedule.lastRunAt) : "Open"}
                          </Link>
                          {WORKFLOW_STATUS[schedule.lastWorkflow.status as WorkflowStatus] && <StatusPill meta={WORKFLOW_STATUS[schedule.lastWorkflow.status as WorkflowStatus]} />}
                        </>
                      ) : (
                        <span className="text-muted-foreground">Not yet</span>
                      )}
                    </dd>
                  </div>
                  <div className="grid gap-0.5">
                    <dt className="label-mono text-[9.5px] text-subtle-foreground">Approvals · runs</dt>
                    <dd>
                      {MODE_META[schedule.mode].short} · {schedule.runCount}
                    </dd>
                  </div>
                </dl>

                {schedule.lastError && (
                  <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/8 px-3 py-2 text-[12.5px] text-warning">
                    <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> Last run couldn’t start: {schedule.lastError}
                  </p>
                )}

                <footer className="flex flex-wrap gap-2 border-t pt-3">
                  <Button size="sm" variant="outline" onClick={() => void runNow(schedule)} disabled={busy === schedule.id}>
                    {busy === schedule.id ? <Loader2 className="animate-spin" /> : <Play />} Run now
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(schedule)}>
                    <Pencil /> Edit
                  </Button>
                  <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setDeleting(schedule)}>
                    <Trash2 /> Delete
                  </Button>
                </footer>
              </article>
            </li>
          ))}
        </ul>
      )}

      <ScheduleDialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)} existing={editing} onSaved={replace} />

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>It won’t run again. Workflows it already ran stay on the Workflows page.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => deleting && void remove(deleting)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
