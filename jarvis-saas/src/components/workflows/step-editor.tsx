"use client";

import { ArrowDown, ArrowLeft, ArrowUp, CalendarClock, ChevronRight, ExternalLink, FilePlus2, Loader2, Search, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, type WorkflowActionInput } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import type { AppIntegration, WorkflowStep } from "@/types/api";
import type { AgentKind } from "@/types/database";
import { AGENT_PRESETS, appPresets, SCHEDULE_PRESET, type NodePreset } from "./node-catalog";
import { copilotFriendly, useCopilotLive } from "./copilot/copilot-context";
import { AGENT_META } from "./workflow-meta";

/** What the editor is open for: an existing step, or a new one after a step (null = at the start). */
export type EditorTarget = { kind: "edit"; step: WorkflowStep } | { kind: "add"; afterStepId: string | null; afterLabel: string };

type Act = (key: string, input: WorkflowActionInput, success?: string) => Promise<boolean>;

const AGENT_HINTS: Record<AgentKind, string> = {
  research: "Searches the web and reads pages",
  image: "Creates or edits images",
  copywriter: "Writes posts, emails, articles",
  assistant: "Reads files and apps, analyses",
  publisher: "Posts, sends or saves to apps",
};

export const isEditableStep = (step: WorkflowStep) =>
  step.status === "pending" ||
  step.status === "failed" ||
  (step.status === "awaiting_approval" && step.approval === "confirm" && !step.startedAt);

/** A side panel to pick and add a node, or edit a step that hasn't run yet. */
export function StepEditor({ target, steps, busy, onClose, act }: { target: EditorTarget | null; steps: WorkflowStep[]; busy: string | null; onClose: () => void; act: Act }) {
  const { modal, onInteractOutside } = copilotFriendly(useCopilotLive());
  return (
    <Sheet modal={modal} open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" onInteractOutside={onInteractOutside} className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        {target?.kind === "edit" && <StepForm key={target.step.id} target={target} steps={steps} busy={busy} onClose={onClose} act={act} />}
        {target?.kind === "add" && <AddNode key={`add-${target.afterStepId}`} target={target} steps={steps} busy={busy} onClose={onClose} act={act} />}
      </SheetContent>
    </Sheet>
  );
}

type Group = { type: "agent"; agent: Exclude<AgentKind, "publisher"> } | { type: "app"; app: AppIntegration };
type View = { kind: "pick" } | { kind: "group"; group: Group } | { kind: "form"; preset: NodePreset | null; app: AppIntegration | null; back: View };

/** n8n-style "what happens next?": agents, every available app, and scheduling, as icon tiles. */
function AddNode({ target, steps, busy, onClose, act }: { target: Extract<EditorTarget, { kind: "add" }>; steps: WorkflowStep[]; busy: string | null; onClose: () => void; act: Act }) {
  const [view, setView] = useState<View>({ kind: "pick" });
  const [apps, setApps] = useState<AppIntegration[] | null>(null);
  const [appsError, setAppsError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    api
      .listIntegrations()
      .then(setApps)
      .catch((error: Error) => {
        setApps([]);
        setAppsError(error.message);
      });
  }, []);

  if (view.kind === "form") {
    return <StepForm target={target} steps={steps} busy={busy} onClose={onClose} act={act} preset={view.preset} app={view.app} onBack={() => setView(view.back)} />;
  }

  if (view.kind === "group") {
    const { group } = view;
    const presets = group.type === "agent" ? AGENT_PRESETS[group.agent] : appPresets(group.app.slug, group.app.name);
    const name = group.type === "agent" ? AGENT_META[group.agent].label : group.app.name;
    const app = group.type === "app" ? group.app : null;
    return (
      <div className="flex h-full flex-col">
        <PanelHeader eyebrow={`Add ${target.afterLabel === "first" ? "first" : target.afterLabel}`} title={name} onBack={() => setView({ kind: "pick" })}>
          {group.type === "agent" ? <AgentIcon agent={group.agent} /> : <AppIcon app={group.app} />}
        </PanelHeader>
        <div className="scrollbar-thin grid flex-1 content-start gap-2 overflow-y-auto px-5 py-5">
          {app && app.status !== "connected" && (
            <p className="flex flex-wrap items-center gap-2 rounded-xl border border-warning/30 bg-warning/8 px-3 py-2.5 text-[12.5px] text-warning">
              {app.name} isn’t connected yet. You can add the step now and connect it before it runs.
              <a href="/connections" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-2">
                Connect <ExternalLink className="size-3" />
              </a>
            </p>
          )}
          <p className="label-mono px-1 text-[10px] text-subtle-foreground">Actions</p>
          {presets.map((preset) => (
            <PresetRow key={preset.id} preset={preset} onClick={() => setView({ kind: "form", preset, app, back: view })} />
          ))}
          <button
            type="button"
            onClick={() => setView({ kind: "form", preset: null, app, back: view })}
            className="flex items-center gap-3 rounded-xl border border-dashed px-3.5 py-3 text-left text-[13px] text-muted-foreground outline-none transition-colors hover:border-border-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <FilePlus2 className="size-4" /> Start from a blank step
          </button>
        </div>
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const matches = (...texts: string[]) => !q || texts.some((t) => t.toLowerCase().includes(q));
  const agentKinds = Object.keys(AGENT_PRESETS) as Exclude<AgentKind, "publisher">[];
  const visibleAgents = agentKinds.filter((a) => matches(AGENT_META[a].label, AGENT_HINTS[a], ...AGENT_PRESETS[a].map((p) => p.label)));
  const visibleApps = (apps ?? []).filter((a) => matches(a.name, a.slug, ...appPresets(a.slug, a.name).map((p) => p.label)));
  const sortedApps = [...visibleApps].sort((a, b) => Number(b.status === "connected") - Number(a.status === "connected") || a.name.localeCompare(b.name));
  // While searching, actions that match directly are offered too.
  const actionHits = q
    ? [
        ...agentKinds.flatMap((a) => AGENT_PRESETS[a].map((p) => ({ preset: p, app: null as AppIntegration | null }))),
        ...(apps ?? []).flatMap((app) => appPresets(app.slug, app.name).map((p) => ({ preset: p, app }))),
      ].filter(({ preset, app }) => matches(preset.label, `${app?.name ?? ""} ${preset.label}`))
    : [];

  return (
    <div className="flex h-full flex-col">
      <SheetHeader className="gap-1 border-b px-5 py-4">
        <p className="label-mono text-[10px] text-signal">Add {target.afterLabel === "first" ? "as the first step" : target.afterLabel}</p>
        <SheetTitle className="text-base font-medium">What happens next?</SheetTitle>
        <SheetDescription className="sr-only">Pick an agent, an app or a schedule to add as a step.</SheetDescription>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search nodes, apps and actions…" aria-label="Search nodes" className="h-10 pl-9" autoFocus />
        </div>
      </SheetHeader>

      <div className="scrollbar-thin grid flex-1 content-start gap-6 overflow-y-auto px-5 py-5">
        {actionHits.length > 0 && (
          <Section title="Actions">
            <div className="grid gap-2">
              {actionHits.slice(0, 8).map(({ preset, app }) => (
                <PresetRow key={`${app?.slug ?? "agent"}-${preset.id}`} preset={preset} app={app} onClick={() => setView({ kind: "form", preset, app, back: { kind: "pick" } })} />
              ))}
            </div>
          </Section>
        )}

        {visibleAgents.length > 0 && (
          <Section title="AI agents">
            <TileGrid>
              {visibleAgents.map((agent) => (
                <Tile key={agent} icon={<AgentIcon agent={agent} />} label={AGENT_META[agent].label.replace(" agent", "")} hint={AGENT_HINTS[agent]} onClick={() => setView({ kind: "group", group: { type: "agent", agent } })} />
              ))}
            </TileGrid>
          </Section>
        )}

        <Section title={`Apps${apps ? ` · ${apps.filter((a) => a.status === "connected").length} connected` : ""}`}>
          {apps === null ? (
            <TileGrid>
              {Array.from({ length: 6 }, (_, i) => (
                <span key={i} className="h-[92px] animate-pulse rounded-xl bg-surface-2" />
              ))}
            </TileGrid>
          ) : appsError ? (
            <p className="rounded-xl border border-dashed p-4 text-[12.5px] text-muted-foreground">{appsError}</p>
          ) : sortedApps.length === 0 ? (
            <p className="text-[12.5px] text-muted-foreground">{q ? "No apps match." : "No apps are available on this server."}</p>
          ) : (
            <TileGrid>
              {sortedApps.map((app) => (
                <Tile
                  key={app.slug}
                  icon={<AppIcon app={app} />}
                  label={app.name}
                  hint={app.status === "connected" ? "Connected" : "Not connected"}
                  dot={app.status === "connected" ? "success" : "muted"}
                  onClick={() => setView({ kind: "group", group: { type: "app", app } })}
                />
              ))}
            </TileGrid>
          )}
        </Section>

        {matches(SCHEDULE_PRESET.label, "schedule wait time later") && (
          <Section title="Flow">
            <TileGrid>
              <Tile
                icon={
                  <span className="flex size-9 items-center justify-center rounded-lg bg-warning/12 text-warning">
                    <CalendarClock className="size-[18px]" />
                  </span>
                }
                label="Schedule"
                hint="Run at a set time"
                onClick={() => setView({ kind: "form", preset: SCHEDULE_PRESET, app: null, back: { kind: "pick" } })}
              />
            </TileGrid>
          </Section>
        )}
      </div>
    </div>
  );
}

function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Edit an existing step, or fill in a new one from a preset. */
function StepForm({
  target,
  steps,
  busy,
  onClose,
  act,
  preset,
  app,
  onBack,
}: {
  target: EditorTarget;
  steps: WorkflowStep[];
  busy: string | null;
  onClose: () => void;
  act: Act;
  preset?: NodePreset | null;
  app?: AppIntegration | null;
  onBack?: () => void;
}) {
  const step = target.kind === "edit" ? target.step : null;
  const [agent, setAgent] = useState<AgentKind>(step?.agent ?? preset?.agent ?? (app ? "publisher" : "copywriter"));
  const [title, setTitle] = useState(step?.title ?? preset?.title ?? "");
  const [instructions, setInstructions] = useState(step?.instructions ?? preset?.instructions ?? (app ? `In the user's ${app.name} (${app.slug}), ` : ""));
  const [scheduled, setScheduled] = useState(Boolean(step?.runAt) || Boolean(preset?.schedule));
  const [runAt, setRunAt] = useState(toLocalInput(step?.runAt ?? null));
  const index = step ? steps.findIndex((s) => s.id === step.id) : -1;
  const canMoveUp = step !== null && index > 0 && isEditableStep(steps[index - 1]);
  const canMoveDown = step !== null && index >= 0 && index < steps.length - 1 && isEditableStep(steps[index + 1]);
  const runAtIso = scheduled && runAt ? new Date(runAt).toISOString() : null;
  const changed = step
    ? agent !== step.agent || title.trim() !== step.title || instructions.trim() !== step.instructions || runAtIso !== (step.runAt ? new Date(step.runAt).toISOString() : null)
    : true;
  const valid = title.trim().length > 0 && instructions.trim().length > 0 && (!scheduled || Boolean(runAt));
  const blanks = useMemo(() => [...new Set(instructions.match(/<[^<>\n]{1,60}>/g) ?? [])], [instructions]);

  async function save() {
    const ok =
      target.kind === "edit"
        ? await act("editor", { action: "update_step", stepId: target.step.id, agent, title: title.trim(), instructions: instructions.trim(), runAt: runAtIso }, "Step updated")
        : await act("editor", { action: "add_step", afterStepId: target.afterStepId, agent, title: title.trim(), instructions: instructions.trim(), runAt: runAtIso }, "Step added");
    if (ok) onClose();
  }

  return (
    <form
      className="flex h-full flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && changed) void save();
      }}
    >
      <PanelHeader
        eyebrow={step ? `Step ${index + 1}` : `Add ${target.kind === "add" && target.afterLabel !== "first" ? target.afterLabel : "as the first step"}`}
        title={step ? "Edit step" : (preset?.label ?? (app ? app.name : "New step"))}
        onBack={onBack}
      >
        {app ? <AppIcon app={app} /> : <AgentIcon agent={agent} />}
      </PanelHeader>

      <div className="scrollbar-thin grid flex-1 content-start gap-5 overflow-y-auto px-5 py-5">
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-[12.5px] font-medium">Agent</legend>
          <div role="radiogroup" aria-label="Agent" className="grid grid-cols-5 gap-1.5">
            {(Object.keys(AGENT_META) as AgentKind[]).map((kind) => {
              const Icon = AGENT_META[kind].icon;
              const active = agent === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={AGENT_META[kind].label}
                  title={`${AGENT_META[kind].label}: ${AGENT_HINTS[kind]}`}
                  onClick={() => setAgent(kind)}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-xl border px-1 py-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "border-signal/60 bg-signal-dim text-foreground" : "bg-surface-1 text-muted-foreground hover:border-border-strong hover:text-foreground",
                  )}
                >
                  <Icon className={cn("size-[18px]", active && "text-signal")} />
                  <span className="text-[10.5px] leading-tight">{AGENT_META[kind].label.replace(" agent", "")}</span>
                </button>
              );
            })}
          </div>
          <p className="text-[12px] text-muted-foreground">
            {AGENT_HINTS[agent]}.{agent === "publisher" && " It asks you before anything goes out, unless the workflow is fully automatic."}
          </p>
        </fieldset>

        <div className="grid gap-1.5">
          <Label htmlFor="step-title" className="text-[12.5px]">
            Title
          </Label>
          <Input id="step-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder={agent === "publisher" ? "e.g. Post to LinkedIn" : "e.g. Write the caption"} />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="step-instructions" className="text-[12.5px]">
            Instructions
          </Label>
          <Textarea
            id="step-instructions"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            rows={8}
            maxLength={8000}
            placeholder="Tell the agent exactly what to produce: platform, tone, length, which files to use…"
            className="text-[13px] leading-relaxed"
          />
          {blanks.length > 0 ? (
            <p className="text-[12px] text-warning">Fill in or remove: {blanks.join(", ")}</p>
          ) : (
            <p className="text-[12px] text-muted-foreground">The agent also sees the results of the steps before it.</p>
          )}
        </div>

        <div className="grid gap-2 rounded-xl border bg-surface-1 px-3.5 py-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="step-schedule" className="flex items-center gap-2 text-[12.5px]">
              <CalendarClock className="size-4 text-muted-foreground" /> Run at a set time
            </Label>
            <Switch id="step-schedule" checked={scheduled} onCheckedChange={setScheduled} />
          </div>
          {scheduled && (
            <>
              <Input type="datetime-local" value={runAt} onChange={(e) => setRunAt(e.target.value)} aria-label="Date and time" min={toLocalInput(new Date().toISOString())} />
              <p className="text-[12px] text-muted-foreground">The workflow waits here until then, in your local time.</p>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t bg-surface-2/50 px-5 py-4">
        {step && (
          <>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Move earlier" disabled={!canMoveUp || busy !== null} onClick={() => act("editor", { action: "move_step", stepId: step.id, direction: "up" }).then((ok) => ok && onClose())}>
              <ArrowUp />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Move later" disabled={!canMoveDown || busy !== null} onClick={() => act("editor", { action: "move_step", stepId: step.id, direction: "down" }).then((ok) => ok && onClose())}>
              <ArrowDown />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive"
              disabled={steps.length <= 1 || busy !== null}
              onClick={() => act("editor", { action: "remove_step", stepId: step.id }, "Step removed").then((ok) => ok && onClose())}
            >
              <Trash2 /> Remove
            </Button>
          </>
        )}
        <span className="flex-1" />
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!valid || !changed || busy !== null}>
          {busy === "editor" && <Loader2 className="animate-spin" />}
          {step ? "Save" : "Add step"}
        </Button>
      </div>
    </form>
  );
}

function PanelHeader({ eyebrow, title, onBack, children }: { eyebrow: string; title: string; onBack?: () => void; children?: React.ReactNode }) {
  return (
    <SheetHeader className="flex-row items-center gap-3 border-b px-5 py-4">
      {onBack && (
        <Button type="button" variant="ghost" size="icon-sm" onClick={onBack} aria-label="Back">
          <ArrowLeft />
        </Button>
      )}
      {children}
      <div className="min-w-0">
        <p className="label-mono truncate text-[10px] text-signal">{eyebrow}</p>
        <SheetTitle className="truncate text-base font-medium">{title}</SheetTitle>
        <SheetDescription className="sr-only">Configure the step, then add it to the workflow.</SheetDescription>
      </div>
    </SheetHeader>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-2.5">
      <h3 className="label-mono text-[10px] text-subtle-foreground">{title}</h3>
      {children}
    </section>
  );
}

function TileGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{children}</div>;
}

function Tile({ icon, label, hint, dot, onClick }: { icon: React.ReactNode; label: string; hint: string; dot?: "success" | "muted"; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex min-h-[92px] flex-col items-start gap-2 rounded-xl border bg-surface-1 p-3 text-left outline-none transition-all hover:-translate-y-0.5 hover:border-signal/50 hover:shadow-raised focus-visible:ring-2 focus-visible:ring-ring"
    >
      {icon}
      <span className="grid min-w-0 gap-0.5">
        <span className="line-clamp-2 text-[12.5px] leading-snug font-medium">{label}</span>
        <span className="flex items-center gap-1.5 text-[11px] leading-snug text-muted-foreground">
          {dot && <span className={cn("size-1.5 shrink-0 rounded-full", dot === "success" ? "bg-success" : "bg-border-strong")} />}
          <span className="line-clamp-2">{hint}</span>
        </span>
      </span>
    </button>
  );
}

function PresetRow({ preset, app, onClick }: { preset: NodePreset; app?: AppIntegration | null; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex items-center gap-3 rounded-xl border bg-surface-1 px-3.5 py-3 text-left outline-none transition-colors hover:border-signal/50 focus-visible:ring-2 focus-visible:ring-ring"
    >
      {app ? <AppIcon app={app} small /> : <AgentIcon agent={preset.agent} small />}
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate text-[13px] font-medium">
          {app && <span className="text-muted-foreground">{app.name} · </span>}
          {preset.label}
        </span>
        <span className="truncate text-[11.5px] text-muted-foreground">
          {preset.description} · {AGENT_META[preset.agent].label}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-subtle-foreground transition-transform group-hover:translate-x-0.5" />
    </button>
  );
}

export function AgentIcon({ agent, small }: { agent: AgentKind; small?: boolean }) {
  const Icon = AGENT_META[agent].icon;
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-lg border-2 bg-surface-1", small ? "size-8" : "size-9", agent === "publisher" ? "border-signal/50 text-signal" : "border-border-strong text-foreground/80")}>
      <Icon className="size-4" />
    </span>
  );
}

export function AppIcon({ app, small }: { app: AppIntegration; small?: boolean }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white p-1.5", small ? "size-8" : "size-9")}>
      {app.logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={app.logo} alt="" className="size-full object-contain" loading="lazy" />
      ) : (
        <span className="text-[13px] font-semibold text-neutral-700">{app.name.charAt(0)}</span>
      )}
    </span>
  );
}
