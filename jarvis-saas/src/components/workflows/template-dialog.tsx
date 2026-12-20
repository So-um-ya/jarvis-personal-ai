"use client";

import { AlertTriangle, CalendarClock, Loader2, Play, Trash2, Upload, Wand2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useUploads } from "@/hooks/use-uploads";
import { api } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import type { TemplateInput, WorkflowTemplate } from "@/lib/workflows/templates";
import type { UserFile } from "@/types/api";
import type { WorkflowMode } from "@/types/database";
import { copilotFriendly, str, useCopilotController, useCopilotLive } from "./copilot/copilot-context";
import { ScheduleDialog } from "./schedule-dialog";
import { appName, TemplateFlow } from "./template-flow";
import { ModePicker } from "./workflow-meta";

interface Props {
  template: WorkflowTemplate | null;
  connected: Set<string> | null;
  maxUploadMb: number;
  enabled: boolean;
  onClose: () => void;
  onDeleted: (id: string) => void;
}

/** Fill in a template's details, then set it up as a draft (or run it). */
export function TemplateDialog(props: Props) {
  const { modal, onInteractOutside } = copilotFriendly(useCopilotLive());
  return (
    <Dialog modal={modal} open={props.template !== null} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent onInteractOutside={onInteractOutside} className="scrollbar-thin max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto rounded-2xl p-0 sm:max-w-2xl">
        {props.template && <TemplateForm key={props.template.id} {...props} template={props.template} />}
      </DialogContent>
    </Dialog>
  );
}

function TemplateForm({ template, connected, maxUploadMb, enabled, onDeleted }: Props & { template: WorkflowTemplate }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<WorkflowMode>(template.mode);
  const [busy, setBusy] = useState<"draft" | "run" | "delete" | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const missingApps = connected ? template.apps.filter((a) => !connected.has(a)) : [];
  const missingFor = (current: Record<string, string>) => template.inputs.filter((i) => i.required && !current[i.key]?.trim());

  // Latest values for the workflow assistant, which may set and submit in one go.
  const valuesRef = useRef(values);
  const modeRef = useRef(mode);
  useEffect(() => {
    valuesRef.current = values;
    modeRef.current = mode;
  });

  async function submit(run: boolean) {
    const current = valuesRef.current;
    const missing = missingFor(current);
    if (missing.length) {
      setShowErrors(true);
      return { error: `Missing: ${missing.map((m) => m.label).join(", ")}` };
    }
    setBusy(run ? "run" : "draft");
    try {
      const workflow = await api.createFromTemplate(template.id, { inputs: current, mode: modeRef.current, run });
      toast.success(run ? "Workflow started" : "Workflow set up. Review and edit the steps, then run it.");
      router.push(`/workflows/${workflow.id}`);
      return { created: true, workflow_id: workflow.id, status: run ? "running" : "draft, waiting for the user to review and run it" };
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(null);
      return { error: (error as Error).message };
    }
  }

  const describe = () => ({
    section: "template",
    template_id: template.id,
    name: template.name,
    what_it_does: template.description,
    steps: template.steps.map((s, i) => `${i + 1}. ${s.title} (${s.agent})`),
    apps_not_connected: missingApps,
    approvals: modeRef.current,
    inputs: template.inputs.map((i) => ({
      key: i.key,
      label: i.label,
      required: i.required,
      ...(i.kind === "file" ? { type: "file id from the user's Files (list_files)" } : {}),
      ...(i.options ? { options: i.options } : {}),
      value: valuesRef.current[i.key] ?? "",
    })),
    missing_required: missingFor(valuesRef.current).map((i) => i.label),
  });

  useCopilotController("template", {
    describe,
    handle: async (tool, args) => {
      if (tool === "template_set") {
        const inputs = (args.inputs && typeof args.inputs === "object" ? args.inputs : {}) as Record<string, unknown>;
        const keys = new Set(template.inputs.map((i) => i.key));
        const unknown = Object.keys(inputs).filter((k) => !keys.has(k));
        const next = { ...valuesRef.current };
        for (const [key, value] of Object.entries(inputs)) if (keys.has(key)) next[key] = str(value);
        valuesRef.current = next;
        setValues(next);
        if (args.approvals === "ask_publish" || args.approvals === "ask_each" || args.approvals === "auto") {
          modeRef.current = args.approvals;
          setMode(args.approvals);
        }
        return { ...describe(), ...(unknown.length ? { ignored_unknown_inputs: unknown } : {}) };
      }
      if (tool === "template_submit") return submit(args.run === true);
      if (tool === "template_to_builder") {
        router.push(`/workflows/builder?template=${encodeURIComponent(template.id)}`);
        return { opened: "builder", template: template.name };
      }
      throw new Error(`The template form can't do ${tool}.`);
    },
  });

  async function remove() {
    setBusy("delete");
    try {
      await api.deleteTemplate(template.id);
      toast.success("Template deleted");
      onDeleted(template.id);
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(null);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit(false);
      }}
      className="grid"
    >
      <DialogHeader className="gap-1 px-5 pt-5 pb-4 sm:px-6">
        <p className="label-mono text-[10px] text-signal">{template.custom ? "Your template" : "Template"}</p>
        <DialogTitle className="text-lg font-medium tracking-tight">{template.name}</DialogTitle>
        <DialogDescription className="text-[13px] leading-relaxed">{template.description}</DialogDescription>
      </DialogHeader>

      <div className="bg-dots scrollbar-thin mx-5 overflow-x-auto rounded-xl border px-4 py-4 sm:mx-6">
        <TemplateFlow steps={template.steps} size="md" labels />
      </div>

      <div className="grid gap-4 px-5 py-5 sm:px-6">
        {missingApps.length > 0 && (
          <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/8 px-3 py-2.5 text-[12.5px] text-warning">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>
              Connect {missingApps.map(appName).join(" and ")} on the{" "}
              <Link href="/connections" className="underline underline-offset-2">
                Connections
              </Link>{" "}
              page so the publishing steps can run. You can still set it up now.
            </span>
          </p>
        )}

        {template.inputs.map((field) => (
          <Field
            key={field.key}
            field={field}
            value={values[field.key] ?? ""}
            invalid={showErrors && field.required && !values[field.key]?.trim()}
            maxUploadMb={maxUploadMb}
            onChange={(value) => setValues((v) => ({ ...v, [field.key]: value }))}
          />
        ))}

        <div className="grid gap-2">
          <span className="text-[12.5px] font-medium">Approvals</span>
          <ModePicker value={mode} onChange={setMode} disabled={busy !== null} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t bg-surface-2/50 px-5 py-4 sm:px-6">
        {template.custom && (
          <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={remove} disabled={busy !== null}>
            {busy === "delete" ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete
          </Button>
        )}
        <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
          <Link href={`/workflows/builder?template=${encodeURIComponent(template.id)}`}>Open in builder</Link>
        </Button>
        <span className="flex-1" />
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            if (missingFor(valuesRef.current).length) setShowErrors(true);
            else setScheduling(true);
          }}
          disabled={!enabled || busy !== null}
        >
          <CalendarClock /> Schedule
        </Button>
        <Button type="button" variant="outline" onClick={() => submit(true)} disabled={!enabled || busy !== null}>
          {busy === "run" ? <Loader2 className="animate-spin" /> : <Play />} Set up & run
        </Button>
        <Button type="submit" disabled={!enabled || busy !== null}>
          {busy === "draft" ? <Loader2 className="animate-spin" /> : <Wand2 />} Set up workflow
        </Button>
      </div>
      <ScheduleDialog
        open={scheduling}
        onOpenChange={setScheduling}
        defaultName={template.name}
        defaultMode={mode}
        source={{ templateId: template.id, inputs: values }}
      />
    </form>
  );
}

function Field({
  field,
  value,
  invalid,
  maxUploadMb,
  onChange,
}: {
  field: TemplateInput;
  value: string;
  invalid: boolean;
  maxUploadMb: number;
  onChange: (value: string) => void;
}) {
  const id = `template-${field.key}`;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-[12.5px]">
        {field.label}
        {!field.required && <span className="font-normal text-subtle-foreground"> · optional</span>}
      </Label>
      {field.kind === "text" && (
        <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={field.placeholder} aria-invalid={invalid} maxLength={2000} />
      )}
      {field.kind === "long" && (
        <Textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={field.placeholder} aria-invalid={invalid} rows={3} maxLength={2000} />
      )}
      {field.kind === "choice" && (
        <div role="radiogroup" id={id} aria-label={field.label} className="flex flex-wrap gap-1.5">
          {field.options?.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={value === option}
              onClick={() => onChange(value === option ? "" : option)}
              className={cn(
                "h-8 rounded-full border px-3 text-[12px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                value === option ? "border-signal/50 bg-signal-dim text-foreground" : "bg-surface-1 text-muted-foreground hover:text-foreground",
              )}
            >
              {option}
            </button>
          ))}
        </div>
      )}
      {field.kind === "file" && <FilePicker id={id} field={field} value={value} invalid={invalid} maxUploadMb={maxUploadMb} onChange={onChange} />}
      {invalid ? (
        <p className="text-[12px] text-destructive">{field.kind === "file" ? "Choose or upload a file." : "This is needed."}</p>
      ) : (
        field.help && <p className="text-[12px] text-muted-foreground">{field.help}</p>
      )}
      {!field.required && field.fallback && !value && field.kind !== "file" && (
        <p className="text-[11.5px] text-subtle-foreground">Left empty: {field.fallback.charAt(0).toLowerCase() + field.fallback.slice(1)}.</p>
      )}
    </div>
  );
}

function FilePicker({
  id,
  field,
  value,
  invalid,
  maxUploadMb,
  onChange,
}: {
  id: string;
  field: TemplateInput;
  value: string;
  invalid: boolean;
  maxUploadMb: number;
  onChange: (value: string) => void;
}) {
  const [files, setFiles] = useState<UserFile[] | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const uploads = useUploads({
    maxBytes: maxUploadMb * 1024 * 1024,
    onUploaded: (file) => {
      setFiles((list) => [file, ...(list ?? []).filter((f) => f.id !== file.id)]);
      if (file.status === "ready") onChange(file.id);
    },
  });
  const uploading = uploads.items.find((item) => item.phase !== "ready" && item.phase !== "failed");
  const failed = uploads.items.at(-1)?.phase === "failed" ? uploads.items.at(-1) : undefined;

  useEffect(() => {
    api
      .listFiles()
      .then(setFiles)
      .catch(() => setFiles([]));
  }, []);

  const options = (files ?? []).filter((f) => f.status === "ready" && (field.accept !== "image" || f.kind === "image"));

  return (
    <div className="flex flex-wrap gap-2">
      <Select value={value || undefined} onValueChange={onChange} disabled={files === null}>
        <SelectTrigger id={id} aria-invalid={invalid} className="h-9 min-w-0 flex-1 rounded-xl bg-surface-1">
          <SelectValue placeholder={files === null ? "Loading your files…" : options.length ? `Choose ${field.accept === "image" ? "an image" : "a file"}` : "No files yet. Upload one"} />
        </SelectTrigger>
        <SelectContent>
          {options.map((file) => (
            <SelectItem key={file.id} value={file.id}>
              <span className="max-w-[18rem] truncate">{file.name}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <input
        ref={input}
        type="file"
        hidden
        accept={field.accept === "image" ? "image/*" : undefined}
        onChange={(e) => {
          if (e.target.files) uploads.add(e.target.files);
          e.target.value = "";
        }}
      />
      <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => input.current?.click()} disabled={Boolean(uploading)}>
        {uploading ? <Loader2 className="animate-spin" /> : <Upload />} {uploading ? `${Math.round(uploading.progress * 100)}%` : "Upload"}
      </Button>
      {failed && <p className="w-full text-[12px] text-destructive">{failed.name}: {failed.error}</p>}
    </div>
  );
}
