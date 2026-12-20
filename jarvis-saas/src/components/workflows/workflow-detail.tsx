"use client";

import { Bookmark, CalendarClock, CalendarPlus, Eye, Check, ExternalLink, Loader2, Pencil, Play, RefreshCw, RotateCw, SkipForward, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useFilePreview } from "@/components/files/file-preview";
import { ToolSteps } from "@/components/jarvis/tool-steps";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useWorkflow } from "@/hooks/use-workflow";
import { api, type WorkflowActionInput } from "@/lib/client-api";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { WorkflowDetail, WorkflowStep } from "@/types/api";
import type { WorkflowMode } from "@/types/database";
import { useCopilotController } from "./copilot/copilot-context";
import { usePreview } from "@/components/preview/preview";
import { ScheduleDialog } from "./schedule-dialog";
import { isEditableStep, StepEditor, type EditorTarget } from "./step-editor";
import { WorkflowCanvas } from "./workflow-canvas";
import { AGENT_META, ModePicker, STEP_STATUS, StatusPill, WORKFLOW_STATUS } from "./workflow-meta";

const FINISHED = new Set(["completed", "cancelled"]);

function formatWhen(iso: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}

export function WorkflowDetailView({ initial }: { initial: WorkflowDetail }) {
  const router = useRouter();
  const { workflow: live, setWorkflow } = useWorkflow(initial.id, initial);
  const workflow = live ?? initial;
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [saving, setSaving] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const finished = FINISHED.has(workflow.status);
  // The plan can change until the workflow finishes; only steps that haven't started.
  const planEditable = !finished && workflow.status !== "planning";
  const openEditor = (step: WorkflowStep) => setEditor({ kind: "edit", step });
  const hasPendingSteps = workflow.steps.some(isEditableStep);

  // Before anything goes out, show how it will look (once per waiting step).
  const preview = usePreview();
  const previewed = useRef(new Set<string>());
  const waitingPublish = workflow.steps.find((s) => s.agent === "publisher" && s.status === "awaiting_approval" && s.approval === "confirm" && !s.startedAt);
  useEffect(() => {
    if (!waitingPublish || previewed.current.has(waitingPublish.id)) return;
    previewed.current.add(waitingPublish.id);
    preview.openPost(workflow.id, waitingPublish.id);
  }, [waitingPublish, workflow.id, preview]);

  // Lets the workflow assistant see this workflow; it acts through its workflow tools.
  useCopilotController("workflow", {
    describe: () => ({
      section: "workflow",
      workflow_id: workflow.id,
      title: workflow.title,
      status: workflow.status,
      approvals: workflow.mode,
      steps: workflow.steps.map((s) => ({ step: s.position + 1, title: s.title, agent: s.agent, status: s.status, editable: isEditableStep(s) })),
      tip: "Use workflow_status for results, edit_workflow to change steps, respond_to_workflow to approve, run or cancel.",
    }),
  });

  async function act(key: string, input: WorkflowActionInput, success?: string) {
    setBusy(key);
    try {
      setWorkflow(await api.workflowAction(workflow.id, input));
      if (success) toast.success(success);
      return true;
    } catch (error) {
      toast.error((error as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    try {
      await api.deleteWorkflow(workflow.id);
      router.push("/workflows");
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  return (
    <div className="grid gap-6">
      <header className="grid gap-4 rounded-xl border bg-surface-1 p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {renaming !== null ? (
              <form
                className="flex items-center gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (renaming.trim() && renaming.trim() !== workflow.title) await act("rename", { action: "rename", title: renaming.trim() });
                  setRenaming(null);
                }}
              >
                <Input value={renaming} onChange={(e) => setRenaming(e.target.value)} maxLength={200} autoFocus aria-label="Workflow name" className="h-9 text-[15px]" onKeyDown={(e) => e.key === "Escape" && setRenaming(null)} />
                <Button type="submit" size="sm" disabled={busy !== null}>
                  Save
                </Button>
              </form>
            ) : (
              <h1 className="group flex items-start gap-2 text-lg font-medium tracking-tight text-balance">
                {workflow.title}
                {!finished && (
                  <button
                    type="button"
                    onClick={() => setRenaming(workflow.title)}
                    aria-label="Rename workflow"
                    className="mt-1 rounded-md p-1 text-subtle-foreground opacity-0 outline-none transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Pencil className="size-3.5" />
                  </button>
                )}
              </h1>
            )}
            <p className="mt-1 text-[12.5px] text-muted-foreground" suppressHydrationWarning>
              Started {formatRelative(workflow.createdAt)}
              {workflow.status === "waiting" && workflow.runAfter && <> · continues {formatWhen(workflow.runAfter)}</>}
            </p>
          </div>
          <StatusPill meta={WORKFLOW_STATUS[workflow.status]} />
        </div>
        <blockquote className="rounded-lg border-l-2 border-signal/40 bg-surface-2/60 px-4 py-3 text-[13.5px] leading-relaxed whitespace-pre-wrap text-foreground/90">
          {workflow.request}
        </blockquote>
        {!finished && workflow.status !== "failed" && (
          <ModePicker
            value={workflow.mode}
            disabled={busy !== null}
            onChange={(mode: WorkflowMode) => mode !== workflow.mode && act("mode", { action: "set_mode", mode })}
          />
        )}
        <div className="flex flex-wrap gap-2">
          {workflow.status === "failed" && (
            <Button size="sm" onClick={() => act("retry", { action: "retry" }, "Retrying")} disabled={busy !== null}>
              <RotateCw /> Retry
            </Button>
          )}
          {!finished && workflow.status !== "failed" && (
            <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => act("cancel", { action: "cancel" }, "Workflow cancelled")} disabled={busy !== null}>
              <X /> Cancel workflow
            </Button>
          )}
          {workflow.steps.length > 0 && (
            <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setScheduling(true)}>
              <CalendarPlus /> Schedule
            </Button>
          )}
          {workflow.steps.length > 0 && (
            <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setSaving(true)}>
              <Bookmark /> Save as template
            </Button>
          )}
          {(finished || workflow.status === "failed") && (
            <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setConfirmDelete(true)}>
              <Trash2 /> Delete
            </Button>
          )}
        </div>
      </header>

      <div className="grid gap-2">
        <WorkflowCanvas
          workflow={workflow}
          onEdit={planEditable ? openEditor : undefined}
          onAdd={planEditable ? (afterStepId, afterLabel) => setEditor({ kind: "add", afterStepId, afterLabel }) : undefined}
        />
        {planEditable && hasPendingSteps && workflow.status !== "awaiting_plan_approval" && (
          <p className="px-1 text-[12px] text-muted-foreground">Steps that haven’t started can still be edited, moved or removed while it runs. Click a node, or + to add one.</p>
        )}
      </div>

      {workflow.status === "planning" && (
        <Banner tone="signal" icon={<Loader2 className="size-4 animate-spin" />}>
          Jarvis is planning the steps and choosing agents…
        </Banner>
      )}
      {workflow.status === "awaiting_plan_approval" && (
        <Banner tone="warning" icon={<Play className="size-4" />}>
          <span className="flex-1">Review the plan. Click a node to edit it, + to add a step, then run it.</span>
          <Button size="sm" onClick={() => act("plan", { action: "approve_plan" }, "Workflow started")} disabled={busy !== null}>
            {busy === "plan" ? <Loader2 className="animate-spin" /> : <Play />} Run workflow
          </Button>
        </Banner>
      )}
      {workflow.status === "failed" && workflow.error && <Banner tone="danger">{workflow.error}</Banner>}
      {workflow.status === "completed" && workflow.summary && (
        <section className="rounded-xl border border-success/25 bg-success/5 p-5">
          <p className="mb-2 flex items-center gap-2 text-[13px] font-medium text-success">
            <Check className="size-4" /> Done
          </p>
          <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap">{workflow.summary}</p>
        </section>
      )}

      <ol className="relative grid gap-4" aria-label="Steps">
        {workflow.steps.map((step, index) => (
          <StepCard
            key={step.id}
            step={step}
            last={index === workflow.steps.length - 1}
            planReview={workflow.status === "awaiting_plan_approval"}
            busy={busy}
            act={act}
            onEdit={planEditable && isEditableStep(step) ? () => openEditor(step) : undefined}
            onPreview={step.agent === "publisher" && step.status !== "completed" && step.status !== "skipped" ? () => preview.openPost(workflow.id, step.id) : undefined}
          />
        ))}
      </ol>

      <StepEditor target={editor} steps={workflow.steps} busy={busy} onClose={() => setEditor(null)} act={act} />
      <ScheduleDialog
        open={scheduling}
        onOpenChange={setScheduling}
        defaultName={workflow.title.replace(/ · .*$/, "")}
        defaultMode={workflow.mode}
        source={{ workflowId: workflow.id }}
      />
      <SaveTemplateDialog open={saving} onOpenChange={setSaving} workflowId={workflow.id} defaultName={workflow.title} />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this workflow?</AlertDialogTitle>
            <AlertDialogDescription>Its history is removed. Files it created stay in your Files, and anything published stays published.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Banner({ tone, icon, children }: { tone: "signal" | "warning" | "danger"; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-[13px]",
        tone === "signal" && "border-signal/25 bg-signal-dim text-signal",
        tone === "warning" && "border-warning/30 bg-warning/8 text-warning",
        tone === "danger" && "border-destructive/30 bg-destructive/10 text-destructive",
      )}
    >
      {icon}
      {children}
    </div>
  );
}

function StepCard({
  step,
  last,
  planReview,
  busy,
  act,
  onEdit,
  onPreview,
}: {
  step: WorkflowStep;
  last: boolean;
  planReview: boolean;
  busy: string | null;
  act: (key: string, input: WorkflowActionInput, success?: string) => Promise<boolean>;
  /** Opens the step editor; set for steps that haven't started. */
  onEdit?: () => void;
  /** Shows how a publishing step's post will look. */
  onPreview?: () => void;
}) {
  const agent = AGENT_META[step.agent];
  const Icon = agent.icon;
  const awaiting = step.status === "awaiting_approval";
  const preRun = awaiting && step.approval === "confirm" && !step.startedAt;
  const hasResult = Boolean(step.output.text || step.output.files?.length);
  const [mode, setMode] = useState<"view" | "edit" | "feedback" | "instructions">("view");
  const preview = useFilePreview();
  const [draft, setDraft] = useState("");
  const editableInstructions = Boolean(onEdit) || (planReview && step.status === "pending") || preRun;

  async function submit() {
    const key = `step-${step.id}`;
    const ok =
      mode === "feedback"
        ? await act(key, { action: "regenerate_step", stepId: step.id, feedback: draft.trim() || "Try again." }, "Regenerating")
        : await act(key, { action: "edit_step", stepId: step.id, text: draft }, mode === "edit" ? "Saved and approved" : "Instructions updated");
    if (ok) setMode("view");
  }

  return (
    <li id={`step-${step.id}`} className="relative grid scroll-mt-20 grid-cols-[2.25rem_1fr] gap-3 sm:gap-4">
      {!last && <span className="absolute top-10 bottom-[-1rem] left-[1.06rem] w-px bg-border-strong" aria-hidden />}
      <span
        className={cn(
          "relative z-10 flex size-9 items-center justify-center rounded-full border bg-surface-1",
          step.status === "running" && "border-signal text-signal shadow-[0_0_18px_color-mix(in_srgb,var(--signal)_35%,transparent)]",
          step.status === "completed" && "border-success/40 text-success",
          awaiting && "border-warning/50 text-warning",
          step.status === "failed" && "border-destructive/50 text-destructive",
          (step.status === "pending" || step.status === "skipped") && "text-muted-foreground",
        )}
      >
        {step.status === "running" ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
      </span>

      <article className={cn("min-w-0 rounded-xl border bg-surface-1 p-4 md:p-5", awaiting && "border-warning/35", step.status === "skipped" && "opacity-60")}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-mono text-[10.5px] tracking-[0.1em] text-subtle-foreground uppercase">
              Step {step.position + 1} · {agent.label}
            </p>
            <h3 className="mt-1 text-[14px] font-medium">{step.title}</h3>
          </div>
          <StatusPill meta={preRun ? { label: "Approve to run", tone: "warning" } : STEP_STATUS[step.status]} />
        </div>

        {step.runAt && step.status !== "completed" && (
          <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
            <CalendarClock className="size-3.5" /> Scheduled for {formatWhen(step.runAt)}
          </p>
        )}

        {(!hasResult || editableInstructions) && mode !== "instructions" && (
          <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{step.instructions}</p>
        )}
        {step.feedback && step.status !== "completed" && (
          <p className="mt-2 text-[12.5px] text-muted-foreground">
            <span className="text-foreground/80">Your feedback:</span> {step.feedback}
          </p>
        )}

        {step.output.files && step.output.files.length > 0 && (
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {step.output.files.map((file) => (
              <li key={file.id}>
                <button
                  type="button"
                  onClick={() => preview.open(file, step.output.files)}
                  aria-label={`Preview ${file.name}`}
                  className="group block w-full overflow-hidden rounded-lg border bg-surface-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {file.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/files/${file.id}/download?inline=1`} alt={file.name} className="aspect-square w-full object-cover transition-transform group-hover:scale-[1.02]" />
                  ) : (
                    <span className="flex aspect-[3/1] items-center justify-center px-3 text-[12px] text-muted-foreground">{file.name}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}

        {step.output.text && mode !== "edit" && (
          <div className="mt-3 rounded-lg bg-surface-2/70 px-4 py-3 text-[13.5px] leading-relaxed whitespace-pre-wrap">{step.output.text}</div>
        )}

        {step.output.links && step.output.links.length > 0 && step.agent === "publisher" && (
          <ul className="mt-3 grid gap-1">
            {step.output.links.map((link) => (
              <li key={link}>
                <a href={link} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1.5 text-[12.5px] text-signal hover:underline">
                  <ExternalLink className="size-3 shrink-0" /> <span className="truncate">{link}</span>
                </a>
              </li>
            ))}
          </ul>
        )}

        {step.output.tools && step.output.tools.length > 0 && (
          <details className="mt-3 text-[12.5px]">
            <summary className="cursor-pointer text-subtle-foreground select-none hover:text-muted-foreground">
              {step.output.tools.length} action{step.output.tools.length === 1 ? "" : "s"} by {agent.label}
            </summary>
            <ToolSteps steps={step.output.tools} className="mt-2" />
          </details>
        )}

        {step.error && <p className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">{step.error}</p>}

        {mode !== "view" && (
          <div className="mt-3 grid gap-2">
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={mode === "feedback" ? 3 : 6}
              autoFocus
              aria-label={mode === "feedback" ? "What should change?" : mode === "edit" ? "Edit the result" : "Edit the instructions"}
              placeholder={mode === "feedback" ? "e.g. Make it brighter and more minimal; shorter caption" : undefined}
              className="text-[13.5px] leading-relaxed"
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={submit} disabled={(!draft.trim() && !(mode === "feedback" && step.status === "failed")) || busy !== null}>
                {busy === `step-${step.id}` && <Loader2 className="animate-spin" />}
                {mode === "feedback" ? "Regenerate" : mode === "edit" ? "Save & approve" : "Save instructions"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setMode("view")}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {mode === "view" && (awaiting || step.status === "failed" || editableInstructions || onPreview) && (
          <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
            {onPreview && (
              <Button size="sm" variant="outline" onClick={onPreview}>
                <Eye /> Preview post
              </Button>
            )}
            {awaiting && (
              <Button size="sm" onClick={() => act(`step-${step.id}`, { action: "approve_step", stepId: step.id }, preRun ? "Approved" : "Approved")} disabled={busy !== null}>
                {busy === `step-${step.id}` ? <Loader2 className="animate-spin" /> : <Check />}
                {preRun ? (step.agent === "publisher" ? "Approve & publish" : "Approve & run") : "Approve"}
              </Button>
            )}
            {awaiting && !preRun && step.output.text && (
              <Button size="sm" variant="outline" onClick={() => { setDraft(step.output.text ?? ""); setMode("edit"); }}>
                <Pencil /> Edit
              </Button>
            )}
            {editableInstructions && (
              <Button size="sm" variant="outline" onClick={() => (onEdit ? onEdit() : (setDraft(step.instructions), setMode("instructions")))}>
                <Pencil /> Edit step
              </Button>
            )}
            {((awaiting && !preRun) || step.status === "failed") && (
              <Button size="sm" variant="outline" onClick={() => { setDraft(""); setMode("feedback"); }}>
                <RefreshCw /> {step.status === "failed" ? "Try again" : "Regenerate"}
              </Button>
            )}
            {(awaiting || step.status === "failed") && (
              <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => act(`skip-${step.id}`, { action: "skip_step", stepId: step.id }, "Step skipped")} disabled={busy !== null}>
                <SkipForward /> Skip
              </Button>
            )}
          </div>
        )}
      </article>
    </li>
  );
}

function SaveTemplateDialog({
  open,
  onOpenChange,
  workflowId,
  defaultName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workflowId: string;
  defaultName: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(defaultName);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const template = await api.saveTemplate({ workflowId, name: name.trim(), description: description.trim() || undefined });
      toast.success("Saved to your templates", {
        action: { label: "View", onClick: () => router.push(`/workflows?tab=templates&use=${template.id}`) },
      });
      onOpenChange(false);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) void save();
          }}
        >
          <DialogHeader>
            <DialogTitle>Save as template</DialogTitle>
            <DialogDescription>Saves these steps and their instructions so you can reuse them from Templates, or ask Jarvis to use it by name.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="template-name">Name</Label>
            <Input id="template-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="template-description">
              Description <span className="font-normal text-subtle-foreground">· optional</span>
            </Label>
            <Input id="template-description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="What it does" />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || busy}>
              {busy && <Loader2 className="animate-spin" />} Save template
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
