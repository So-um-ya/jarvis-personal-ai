"use client";

import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bookmark,
  CalendarClock,
  ChevronRight,
  FilePlus2,
  GripVertical,
  Loader2,
  MessageSquareText,
  Play,
  Plus,
  Search,
  Settings2,
  Trash2,
  TriangleAlert,
  Wand2,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import { MAX_WORKFLOW_STEPS } from "@/lib/workflows/templates";
import type { AppIntegration } from "@/types/api";
import type { AgentKind, WorkflowMode } from "@/types/database";
import { AGENT_PRESETS, appPresets, SCHEDULE_PRESET, type NodePreset } from "./node-catalog";
import { ruleFromWhen, type WhenInput } from "@/lib/workflows/schedule-rules";
import { bestMatch, str, useCopilotController } from "./copilot/copilot-context";
import { ScheduleDialog } from "./schedule-dialog";
import { AgentIcon, AppIcon } from "./step-editor";
import { APP_NAMES } from "./template-flow";
import { AGENT_META, MODE_META } from "./workflow-meta";

/**
 * Drag-and-drop workflow builder: drag agents, apps and a schedule from the
 * palette onto the canvas, configure each node, and create the workflow.
 * Click (or Enter) on a palette item adds it too, so it works on touch
 * screens and with a keyboard.
 */

type BuilderAgent = Exclude<AgentKind, "publisher">;
type PaletteItem = { kind: "agent"; agent: BuilderAgent } | { kind: "app"; slug: string } | { kind: "schedule" };
type DragPayload = PaletteItem | { kind: "move"; key: string };

interface BuilderNode {
  key: string;
  agent: AgentKind;
  title: string;
  instructions: string;
  /** datetime-local value, in the user's time zone. */
  runAt: string;
  scheduled: boolean;
  source: PaletteItem;
  /** False until an action is picked (or a blank step is started). */
  configured: boolean;
}

interface Draft {
  title: string;
  mode: WorkflowMode;
  nodes: BuilderNode[];
}

const DRAG_TYPE = "application/x-jarvis-node";
const DRAFT_KEY = "jarvis-builder-draft";
const AGENT_HINTS: Record<AgentKind, string> = {
  research: "Searches the web and reads pages",
  image: "Creates or edits images",
  copywriter: "Writes posts, emails, articles",
  assistant: "Reads files and apps, analyses",
  publisher: "Posts, sends or saves to apps",
};
const BUILDER_AGENTS = Object.keys(AGENT_PRESETS) as BuilderAgent[];
const blanksIn = (text: string) => [...new Set(text.match(/<[^<>\n]{1,60}>/g) ?? [])];
const newKey = () => Math.random().toString(36).slice(2, 10);

function readDraft(): Draft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    const draft = raw ? (JSON.parse(raw) as Draft) : null;
    return draft && Array.isArray(draft.nodes) ? draft : null;
  } catch {
    return null;
  }
}

function writeDraft(draft: Draft) {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Storage may be unavailable (private mode); the builder still works.
  }
}

/** What's wrong with a node, if anything, before the workflow can be created. */
function nodeIssue(node: BuilderNode) {
  if (!node.configured) return "Choose an action";
  if (!node.title.trim()) return "Add a title";
  if (!node.instructions.trim()) return "Add instructions";
  const blanks = blanksIn(node.instructions);
  if (blanks.length) return `Fill in ${blanks.join(", ")}`;
  if (node.scheduled && !node.runAt) return "Pick a date and time";
  if (node.scheduled && new Date(node.runAt).getTime() < Date.now()) return "Pick a time in the future";
  return null;
}

export function WorkflowBuilder({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<WorkflowMode>("ask_publish");
  const [nodes, setNodes] = useState<BuilderNode[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [apps, setApps] = useState<AppIntegration[] | null>(null);
  const [appsError, setAppsError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<"create" | "run" | "template" | null>(null);
  const [paletteAt, setPaletteAt] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [showIssues, setShowIssues] = useState(false);
  const loaded = useRef(false);
  const [ready, setReady] = useState(false);
  const wide = useWide();

  const appsBySlug = useMemo(() => new Map((apps ?? []).map((a) => [a.slug, a])), [apps]);
  const selectedNode = nodes.find((n) => n.key === selected) ?? null;
  const issues = nodes.map(nodeIssue);

  // Restore the draft (or start from a template), then load the app list.
  useEffect(() => {
    const templateId = params.get("template");
    const timer = window.setTimeout(() => {
      if (templateId) {
        api
          .listTemplates()
          .then((templates) => {
            const template = templates.find((t) => t.id === templateId);
            if (!template) return;
            const label = (key: string) => `<${template.inputs.find((i) => i.key === key)?.label.toLowerCase() ?? key}>`;
            const fill = (text: string) => text.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_, key: string) => label(key));
            setTitle(template.name);
            setMode(template.mode);
            setNodes(
              template.steps.map((step) => ({
                key: newKey(),
                agent: step.agent,
                title: fill(step.title),
                instructions: fill(step.instructions),
                runAt: "",
                scheduled: false,
                source: sourceFor(step.agent, `${step.title} ${step.instructions}`, template.apps),
                configured: true,
              })),
            );
          })
          .catch(() => undefined)
          .finally(() => {
            loaded.current = true;
            setReady(true);
          });
        return;
      }
      const draft = readDraft();
      if (draft) {
        setTitle(draft.title);
        setMode(draft.mode);
        setNodes(draft.nodes);
      }
      loaded.current = true;
      setReady(true);
    }, 0);
    api
      .listIntegrations()
      .then(setApps)
      .catch((error: Error) => {
        setApps([]);
        setAppsError(error.message);
      });
    return () => window.clearTimeout(timer);
  }, [params]);

  // Keep the work-in-progress in this browser.
  useEffect(() => {
    if (loaded.current) writeDraft({ title, mode, nodes });
  }, [title, mode, nodes]);

  const insert = useCallback(
    (item: PaletteItem, index: number) => {
      if (nodes.length >= MAX_WORKFLOW_STEPS) {
        toast.error(`A workflow can have at most ${MAX_WORKFLOW_STEPS} steps.`);
        return;
      }
      const node = makeNode(item, item.kind === "app" ? appsBySlug.get(item.slug) : null);
      setNodes((list) => [...list.slice(0, index), node, ...list.slice(index)]);
      setSelected(node.key);
      setPaletteAt(null);
    },
    [nodes.length, appsBySlug],
  );

  const move = (key: string, index: number) => {
    setNodes((list) => {
      const from = list.findIndex((n) => n.key === key);
      if (from < 0) return list;
      const next = [...list];
      const [node] = next.splice(from, 1);
      next.splice(index > from ? index - 1 : index, 0, node);
      return next;
    });
  };

  const update = (key: string, patch: Partial<BuilderNode>) => setNodes((list) => list.map((n) => (n.key === key ? { ...n, ...patch } : n)));
  const remove = (key: string) => {
    setNodes((list) => list.filter((n) => n.key !== key));
    setSelected(null);
  };

  function onDrop(event: React.DragEvent, index: number) {
    event.preventDefault();
    setDragging(false);
    const raw = event.dataTransfer.getData(DRAG_TYPE);
    if (!raw) return;
    const payload = JSON.parse(raw) as DragPayload;
    if (payload.kind === "move") move(payload.key, index);
    else insert(payload, index);
  }

  /** Shows the first problem on the canvas; returns it (null when ready). */
  function validate(list: BuilderNode[] = nodes) {
    const problem = firstProblem(list);
    if (!problem) return null;
    if (problem.index >= 0) {
      setShowIssues(true);
      setSelected(list[problem.index].key);
    }
    toast.error(problem.message);
    return problem.message;
  }

  async function create(run: boolean, list: BuilderNode[] = nodes) {
    const problem = validate(list);
    if (problem) return { error: problem };
    setBusy(run ? "run" : "create");
    try {
      const workflow = await api.createCustomWorkflow({
        title: title.trim(),
        mode: mode,
        run,
        steps: list.map((n) => ({
          agent: n.agent,
          title: n.title.trim(),
          instructions: n.instructions.trim(),
          runAt: n.scheduled && n.runAt ? new Date(n.runAt).toISOString() : null,
        })),
      });
      try {
        window.localStorage.removeItem(DRAFT_KEY);
      } catch {
        // Storage unavailable; nothing to clear.
      }
      toast.success(run ? "Workflow started" : "Workflow created. Review it, then run it.");
      router.push(`/workflows/${workflow.id}`);
      return { created: true, workflow_id: workflow.id, status: run ? "running" : "draft, waiting for the user to review and run it" };
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(null);
      return { error: (error as Error).message };
    }
  }

  async function saveAsTemplate(name: string, description: string) {
    setBusy("template");
    try {
      await api.saveTemplate({
        name,
        description,
        mode: mode,
        steps: nodes.map((n) => ({ agent: n.agent, title: n.title.trim(), instructions: n.instructions.trim() })),
      });
      toast.success("Saved to your templates");
      setSaveOpen(false);
      return { saved: true, name };
    } catch (error) {
      toast.error((error as Error).message);
      return { error: (error as Error).message };
    } finally {
      setBusy(null);
    }
  }

  function clear() {
    setNodes([]);
    setTitle("");
    setMode("ask_publish");
    setSelected(null);
    setShowIssues(false);
  }

  // ---- The workflow assistant drives the builder through this controller. ----
  // The assistant waits for a re-render between calls, so this closure is current.
  const commit = (next: BuilderNode[]) => setNodes(next);
  const appOf = (node: BuilderNode) => {
    const source = node.source;
    return source.kind === "app" ? (apps?.find((a) => a.slug === source.slug) ?? null) : null;
  };
  const presetsFor = (node: BuilderNode): NodePreset[] => {
    const source = node.source;
    if (source.kind === "agent") return AGENT_PRESETS[source.agent];
    if (source.kind === "schedule") return [SCHEDULE_PRESET];
    return appPresets(source.slug, appOf(node)?.name ?? source.slug);
  };
  const describeNodes = (list: BuilderNode[]) =>
    list.map((node, index) => {
      const issue = nodeIssue(node);
      return {
        step: index + 1,
        node: appOf(node)?.name ?? (node.source.kind === "schedule" ? "Schedule" : AGENT_META[node.agent].label),
        agent: node.agent,
        title: node.title,
        instructions: node.instructions.length > 400 ? `${node.instructions.slice(0, 400)}…` : node.instructions,
        ...(node.scheduled ? { run_at: node.runAt || "not set" } : {}),
        ready: !issue,
        ...(issue ? { problem: issue } : {}),
        ...(!node.configured ? { actions: presetsFor(node).map((p) => p.label) } : {}),
      };
    });
  const stepAt = (value: unknown) => {
    const n = Number(value);
    const node = nodes[n - 1];
    if (!Number.isInteger(n) || !node) throw new Error(`There's no step ${String(value)}; the canvas has ${nodes.length}.`);
    return node;
  };
  const resolveNode = async (raw: string): Promise<PaletteItem> => {
    const q = raw.toLowerCase().trim();
    if (/^(schedule|wait|timer|delay|later)\b/.test(q)) return { kind: "schedule" };
    const agent = AGENT_ALIASES[q] ?? AGENT_ALIASES[q.replace(/ agent$/, "")];
    if (agent) return { kind: "agent", agent };
    const list = apps ?? (await api.listIntegrations().catch(() => []));
    const norm = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
    const target = norm(APP_ALIASES[q] ?? q);
    const app =
      list.find((a) => norm(a.slug) === target || norm(a.name) === target) ??
      list.find((a) => target.length > 2 && (norm(a.name).includes(target) || target.includes(norm(a.name)) || norm(a.slug).includes(target)));
    if (app) return { kind: "app", slug: app.slug };
    throw new Error(`There's no "${raw}" node. Apps: ${list.map((a) => a.name).join(", ") || "none"}. Agents: research, image, copywriter, assistant. Or schedule.`);
  };
  const localTime = (value: string) => {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return value;
    const at = Date.parse(value);
    if (!Number.isFinite(at)) throw new Error(`"${value}" isn't a date and time. Use YYYY-MM-DDTHH:mm.`);
    return toLocalInput(new Date(at));
  };
  const applyPreset = (node: BuilderNode, preset: NodePreset): BuilderNode => ({
    ...node,
    agent: preset.agent,
    title: preset.title,
    instructions: preset.instructions,
    scheduled: Boolean(preset.schedule) || node.scheduled,
    configured: true,
  });

  /** One node from Jarvis's description: which agent or app, which action, its title and instructions. */
  const buildNode = async (spec: Record<string, unknown>) => {
    const source = await resolveNode(str(spec.node));
    let node = makeNode(source, source.kind === "app" ? (apps?.find((a) => a.slug === source.slug) ?? null) : null);
    const presets = presetsFor(node);
    const action = str(spec.action);
    const preset = action ? bestMatch(action, presets, (p) => `${p.label} ${p.title} ${p.description}`) : source.kind === "schedule" ? presets[0] : null;
    if (preset) node = applyPreset(node, preset);
    if (str(spec.instructions)) node = { ...node, instructions: str(spec.instructions), configured: true };
    if (str(spec.title)) node = { ...node, title: str(spec.title) };
    // An app node with instructions but no action is a publish step for that app.
    if (!node.configured && source.kind === "app" && presets[0]) node = applyPreset(node, presets[0]);
    if (str(spec.instructions)) node = { ...node, instructions: str(spec.instructions) };
    if (str(spec.title)) node = { ...node, title: str(spec.title) };
    return { node, source, presets, action, preset };
  };

  useCopilotController(
    "builder",
    {
      describe: () => ({
        section: "builder",
        name: title || "(untitled)",
        approvals: mode,
        steps: describeNodes(nodes),
        max_steps: MAX_WORKFLOW_STEPS,
        apps: (apps ?? []).map((a) => `${a.name}${a.status === "connected" ? "" : " (not connected)"}`),
      }),
      handle: async (tool, args) => {
        const list = nodes;
        switch (tool) {
          case "builder_add_nodes": {
            // A whole workflow in one go: every node appears at once.
            const specs = Array.isArray(args.nodes) ? (args.nodes as Record<string, unknown>[]) : [];
            if (!specs.length) throw new Error("Give the steps to add, in order.");
            if (list.length + specs.length > MAX_WORKFLOW_STEPS) throw new Error(`That would make ${list.length + specs.length} steps; the limit is ${MAX_WORKFLOW_STEPS}.`);
            const built: BuilderNode[] = [];
            const problems: string[] = [];
            for (const [i, spec] of specs.entries()) {
              try {
                built.push((await buildNode(spec)).node);
              } catch (error) {
                problems.push(`Step ${i + 1} (“${str(spec.node)}”): ${(error as Error).message}`);
              }
            }
            const position = Number(args.position);
            const index = Number.isInteger(position) && position >= 1 ? Math.min(position - 1, list.length) : list.length;
            const next = [...list.slice(0, index), ...built, ...list.slice(index)];
            commit(next);
            if (built[0]) setSelected(built[0].key);
            const notConnected = [
              ...new Set(
                built.flatMap((n) => {
                  const source = n.source;
                  const app = source.kind === "app" ? apps?.find((a) => a.slug === source.slug) : null;
                  return app && app.status !== "connected" ? [app.name] : [];
                }),
              ),
            ];
            return {
              added: built.length,
              ...(problems.length ? { not_added: problems } : {}),
              ...(notConnected.length ? { apps_not_connected: notConnected } : {}),
              canvas: describeNodes(next),
            };
          }
          case "builder_add_node": {
            if (list.length >= MAX_WORKFLOW_STEPS) throw new Error(`The canvas is full (${MAX_WORKFLOW_STEPS} steps).`);
            const { node, source, presets, action, preset } = await buildNode(args);
            const position = Number(args.position);
            const index = Number.isInteger(position) && position >= 1 ? Math.min(position - 1, list.length) : list.length;
            commit([...list.slice(0, index), node, ...list.slice(index)]);
            setSelected(node.key);
            const app = source.kind === "app" ? apps?.find((a) => a.slug === source.slug) : null;
            return {
              added_as_step: index + 1,
              ...(app ? { app: app.name, app_connected: app.status === "connected" } : {}),
              ...(action && !preset ? { note: `No action matched "${action}".` } : {}),
              ...(!node.configured ? { needs_action: `Ask which one, then builder_update_node with action: ${presets.map((p) => p.label).join("; ")}. Or give instructions.` } : {}),
              canvas: describeNodes([...list.slice(0, index), node, ...list.slice(index)]),
            };
          }
          case "builder_update_node": {
            const target = stepAt(args.step_number);
            let node = target;
            if (str(args.action)) {
              const preset = bestMatch(str(args.action), presetsFor(node), (p) => `${p.label} ${p.title} ${p.description}`);
              if (!preset) throw new Error(`No action like "${str(args.action)}". Options: ${presetsFor(node).map((p) => p.label).join("; ")}.`);
              node = applyPreset(node, preset);
            }
            if (str(args.title)) node = { ...node, title: str(args.title) };
            if (str(args.instructions)) node = { ...node, instructions: str(args.instructions), configured: true };
            if (str(args.agent)) node = { ...node, agent: str(args.agent) as AgentKind };
            if (typeof args.schedule === "boolean") node = { ...node, scheduled: args.schedule };
            if (str(args.run_at)) node = { ...node, scheduled: true, runAt: localTime(str(args.run_at)) };
            const next = list.map((n) => (n.key === target.key ? node : n));
            commit(next);
            setSelected(node.key);
            return { updated_step: list.indexOf(target) + 1, canvas: describeNodes(next) };
          }
          case "builder_remove_node": {
            const target = stepAt(args.step_number);
            const next = list.filter((n) => n.key !== target.key);
            commit(next);
            setSelected(null);
            return { removed: target.title, canvas: describeNodes(next) };
          }
          case "builder_move_node": {
            const target = stepAt(args.step_number);
            const to = Math.max(1, Math.min(Number(args.to_position) || 1, list.length));
            const next = list.filter((n) => n.key !== target.key);
            next.splice(to - 1, 0, target);
            commit(next);
            setSelected(target.key);
            return { moved: target.title, now_step: to, canvas: describeNodes(next) };
          }
          case "builder_select_node": {
            const target = stepAt(args.step_number);
            setSelected(target.key);
            return { selected: list.indexOf(target) + 1 };
          }
          case "builder_set_workflow": {
            const name = typeof args.name === "string" ? args.name.trim() : title;
            const approvals = args.approvals === "ask_publish" || args.approvals === "ask_each" || args.approvals === "auto" ? args.approvals : mode;
            setTitle(name);
            setMode(approvals);
            return { name, approvals };
          }
          case "builder_clear":
            commit([]);
            setTitle("");
            setSelected(null);
            return { cleared: true };
          case "builder_create":
            return create(args.run === true);
          case "builder_schedule": {
            const problem = validate();
            if (problem) return { error: problem };
            const rule = ruleFromWhen(args.when as WhenInput);
            const approvals = args.approvals === "auto" || args.approvals === "ask_each" ? args.approvals : "ask_publish";
            try {
              const schedule = await api.createSchedule({
                name: str(args.name) || title.trim() || nodes[0]?.title || "My workflow",
                rule,
                mode: approvals,
                source: { steps: nodes.map((n) => ({ agent: n.agent, title: n.title.trim(), instructions: n.instructions.trim() })) },
              });
              toast.success(`Scheduled: ${schedule.description}`, { action: { label: "View", onClick: () => router.push("/workflows?tab=schedules") } });
              return { scheduled: true, name: schedule.name, when: schedule.description, next_run: schedule.nextRunAt, approvals };
            } catch (error) {
              return { error: (error as Error).message };
            }
          }
          case "builder_save_template": {
            const problem = validate();
            if (problem) return { error: problem };
            return saveAsTemplate(str(args.name) || title || "My workflow", str(args.description));
          }
          default:
            throw new Error(`The builder can't do ${tool}.`);
        }
      },
    },
    ready,
  );

  const palette = (onPick: (item: PaletteItem) => void) => (
    <Palette apps={apps} appsError={appsError} onPick={onPick} onDragState={setDragging} />
  );

  const inspector = selectedNode ? (
    <NodeInspector
      key={selectedNode.key}
      node={selectedNode}
      index={nodes.indexOf(selectedNode)}
      count={nodes.length}
      app={selectedNode.source.kind === "app" ? (appsBySlug.get(selectedNode.source.slug) ?? null) : null}
      issue={showIssues ? issues[nodes.indexOf(selectedNode)] : null}
      onChange={(patch) => update(selectedNode.key, patch)}
      onMove={(delta) => move(selectedNode.key, nodes.indexOf(selectedNode) + (delta > 0 ? 2 : -1))}
      onRemove={() => remove(selectedNode.key)}
      onClose={() => setSelected(null)}
    />
  ) : (
    <WorkflowSettings title={title} mode={mode} count={nodes.length} onTitle={setTitle} onMode={setMode} />
  );

  return (
    <div className="flex min-h-0 flex-1">
      {/* Palette */}
      <aside aria-label="Nodes" className="hidden w-72 shrink-0 flex-col border-r bg-surface-1/70 lg:flex">
        {palette((item) => insert(item, nodes.length))}
      </aside>

      {/* Canvas */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b bg-background/80 px-4 py-2.5 backdrop-blur-md">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Untitled workflow" aria-label="Workflow name" maxLength={200} className="h-9 w-full max-w-xs bg-surface-1 sm:w-64" />
          <span className="label-mono hidden text-[10px] text-subtle-foreground md:inline">
            {nodes.length} step{nodes.length === 1 ? "" : "s"} · {MODE_META[mode].short}
          </span>
          <span className="flex-1" />
          <Button variant="ghost" size="sm" className="lg:hidden" onClick={() => setSettingsOpen(true)}>
            <Settings2 /> Settings
          </Button>
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clear} disabled={!nodes.length && !title}>
            <Trash2 /> Clear
          </Button>
          <Button variant="ghost" size="sm" onClick={() => !validate() && setSaveOpen(true)} disabled={!nodes.length || busy !== null}>
            <Bookmark /> Save as template
          </Button>
          <Button variant="outline" size="sm" onClick={() => !validate() && setScheduleOpen(true)} disabled={!enabled || !nodes.length || busy !== null}>
            <CalendarClock /> Schedule
          </Button>
          <Button variant="outline" size="sm" onClick={() => create(true)} disabled={!enabled || !nodes.length || busy !== null}>
            {busy === "run" ? <Loader2 className="animate-spin" /> : <Play />} Create & run
          </Button>
          <Button size="sm" onClick={() => create(false)} disabled={!enabled || !nodes.length || busy !== null}>
            {busy === "create" ? <Loader2 className="animate-spin" /> : <Wand2 />} Create workflow
          </Button>
        </div>

        <div
          className="bg-dots scrollbar-thin relative flex-1 overflow-auto"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault();
          }}
          onDrop={(e) => onDrop(e, nodes.length)}
          onClick={(e) => e.target === e.currentTarget && setSelected(null)}
        >
          <ol className="mx-auto flex w-full max-w-md flex-col items-center px-4 pt-10 pb-28" aria-label="Workflow steps">
            <li className="w-full">
              <div className="flex items-center gap-3 rounded-l-[2rem] rounded-r-2xl border-2 border-border-strong bg-surface-1 px-4 py-3 shadow-raised">
                <span className="flex size-10 items-center justify-center rounded-full bg-signal-dim text-signal">
                  <MessageSquareText className="size-5" />
                </span>
                <span className="grid">
                  <span className="text-[13.5px] font-medium">Start</span>
                  <span className="label-mono text-[9.5px] text-subtle-foreground">Trigger · when you run it</span>
                </span>
              </div>
            </li>
            {nodes.map((node, index) => (
              <li key={node.key} className="flex w-full flex-col items-center">
                <DropZone index={index} dragging={dragging} onDrop={onDrop} onAdd={() => setPaletteAt(index)} />
                <NodeCard
                  node={node}
                  index={index}
                  app={node.source.kind === "app" ? (appsBySlug.get(node.source.slug) ?? null) : null}
                  selected={selected === node.key}
                  issue={showIssues || !node.configured ? issues[index] : null}
                  onSelect={() => setSelected(node.key)}
                  onDragState={setDragging}
                />
              </li>
            ))}
            <li className="flex w-full flex-col items-center">
              <DropZone index={nodes.length} dragging={dragging} onDrop={onDrop} onAdd={() => setPaletteAt(nodes.length)} last empty={!nodes.length} />
            </li>
          </ol>
        </div>
      </section>

      {/* Inspector */}
      <aside aria-label="Settings" className="hidden w-[22rem] shrink-0 flex-col border-l bg-surface-1/70 xl:flex">
        {inspector}
      </aside>

      {/* Smaller screens: the palette and inspector open as sheets. */}
      <Sheet open={paletteAt !== null} onOpenChange={(open) => !open && setPaletteAt(null)}>
        <SheetContent side="left" className="gap-0 p-0 data-[side=left]:w-full data-[side=left]:sm:max-w-sm">
          <SheetHeader className="sr-only">
            <SheetTitle>Add a node</SheetTitle>
            <SheetDescription>Pick an agent, an app or a schedule.</SheetDescription>
          </SheetHeader>
          {palette((item) => insert(item, paletteAt ?? nodes.length))}
        </SheetContent>
      </Sheet>
      <Sheet
        open={(selectedNode !== null || settingsOpen) && !wide}
        onOpenChange={(open) => {
          if (!open) {
            setSelected(null);
            setSettingsOpen(false);
          }
        }}
      >
        <SheetContent side="right" className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md xl:hidden">
          <SheetHeader className="sr-only">
            <SheetTitle>Settings</SheetTitle>
            <SheetDescription>Configure the selected node or the workflow.</SheetDescription>
          </SheetHeader>
          {inspector}
        </SheetContent>
      </Sheet>

      <ScheduleDialog
        open={scheduleOpen}
        onOpenChange={setScheduleOpen}
        defaultName={title.trim() || nodes[0]?.title || "My workflow"}
        defaultMode={mode}
        source={{ steps: nodes.map((n) => ({ agent: n.agent, title: n.title.trim(), instructions: n.instructions.trim() })) }}
      />

      <SaveTemplate
        open={saveOpen}
        onOpenChange={setSaveOpen}
        defaultName={title}
        busy={busy === "template"}
        onSave={(name, description) => void saveAsTemplate(name, description)}
      />
    </div>
  );
}

function makeNode(item: PaletteItem, app: AppIntegration | null | undefined): BuilderNode {
  if (item.kind === "schedule") {
    return { key: newKey(), agent: SCHEDULE_PRESET.agent, title: SCHEDULE_PRESET.title, instructions: SCHEDULE_PRESET.instructions, runAt: "", scheduled: true, source: item, configured: true };
  }
  return {
    key: newKey(),
    agent: item.kind === "agent" ? item.agent : "publisher",
    title: item.kind === "agent" ? AGENT_META[item.agent].label : (app?.name ?? item.slug),
    instructions: "",
    runAt: "",
    scheduled: false,
    source: item,
    configured: false,
  };
}

function firstProblem(list: BuilderNode[]) {
  if (!list.length) return { index: -1, message: "Add at least one node to the canvas." };
  const index = list.findIndex((n) => nodeIssue(n));
  return index >= 0 ? { index, message: `Step ${index + 1}: ${nodeIssue(list[index])}` } : null;
}

const AGENT_ALIASES: Record<string, BuilderAgent> = {
  research: "research",
  researcher: "research",
  "web search": "research",
  search: "research",
  web: "research",
  browse: "research",
  image: "image",
  images: "image",
  picture: "image",
  photo: "image",
  design: "image",
  copywriter: "copywriter",
  writer: "copywriter",
  copy: "copywriter",
  write: "copywriter",
  assistant: "assistant",
  analyse: "assistant",
  analyze: "assistant",
  summarise: "assistant",
  summarize: "assistant",
};

const APP_ALIASES: Record<string, string> = {
  x: "twitter",
  tweet: "twitter",
  email: "gmail",
  mail: "gmail",
  "google mail": "gmail",
  calendar: "googlecalendar",
  drive: "googledrive",
  docs: "googledocs",
  "google doc": "googledocs",
  sheets: "googlesheets",
  "google sheet": "googlesheets",
  spreadsheet: "googlesheets",
  insta: "instagram",
  ig: "instagram",
};

/** The inspector shows in the side column from xl up, and as a sheet below that. */
const WIDE = "(min-width: 1280px)";
function useWide() {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}

/** Which palette item a template step came from, so it shows the right icon. */
function sourceFor(agent: AgentKind, text: string, apps: string[]): PaletteItem {
  if (agent !== "publisher") return { kind: "agent", agent };
  const named = Object.entries(APP_NAMES).find(([, name]) => new RegExp(`\\b${name}\\b`, "i").test(text))?.[0];
  return { kind: "app", slug: named ?? apps[0] ?? "" };
}

function DropZone({
  index,
  dragging,
  onDrop,
  onAdd,
  last,
  empty,
}: {
  index: number;
  dragging: boolean;
  onDrop: (event: React.DragEvent, index: number) => void;
  onAdd: () => void;
  last?: boolean;
  empty?: boolean;
}) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={cn("relative flex w-full flex-col items-center", last ? "pt-0" : "")}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.stopPropagation();
        setOver(false);
        onDrop(e, index);
      }}
    >
      <span aria-hidden className="size-2 rounded-full bg-success" />
      <span aria-hidden className={cn("w-[2px] bg-border-strong transition-all", dragging ? "h-4" : "h-3")} />
      {empty ? (
        <button
          type="button"
          onClick={onAdd}
          className={cn(
            "flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-10 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            over ? "border-signal bg-signal-dim" : "border-border-strong bg-surface-1/60 hover:border-signal/60",
          )}
        >
          <Plus className="size-6 text-signal" />
          <span className="text-[13.5px] font-medium">Drag your first node here</span>
          <span className="max-w-64 text-[12.5px] text-muted-foreground">Drop an agent or an app from the left, or tap to choose one.</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={onAdd}
          aria-label={last ? "Add a step at the end" : `Insert a step before step ${index + 1}`}
          className={cn(
            "flex items-center justify-center rounded-full border bg-surface-1 text-muted-foreground shadow-raised outline-none transition-all focus-visible:ring-2 focus-visible:ring-ring",
            over
              ? "h-12 w-full border-2 border-dashed border-signal bg-signal-dim text-signal"
              : dragging
                ? "h-10 w-full border-2 border-dashed border-signal/50 text-signal"
                : last
                  ? "h-10 w-full border-dashed hover:border-signal hover:text-signal"
                  : "size-6 hover:scale-110 hover:border-signal hover:text-signal",
          )}
        >
          <Plus className={cn(over || dragging || last ? "size-4" : "size-3")} />
          {(over || dragging || last) && <span className="ml-1.5 text-[12px]">{over ? "Drop here" : dragging ? "Drop here" : "Add step"}</span>}
        </button>
      )}
      {!last && <span aria-hidden className={cn("w-[2px] bg-border-strong transition-all", dragging ? "h-4" : "h-3")} />}
      {!last && <span aria-hidden className="size-2 rounded-full bg-success" />}
    </div>
  );
}

function NodeCard({
  node,
  index,
  app,
  selected,
  issue,
  onSelect,
  onDragState,
}: {
  node: BuilderNode;
  index: number;
  app: AppIntegration | null;
  selected: boolean;
  issue: string | null;
  onSelect: () => void;
  onDragState: (dragging: boolean) => void;
}) {
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ kind: "move", key: node.key } satisfies DragPayload));
        e.dataTransfer.effectAllowed = "copyMove";
        onDragState(true);
      }}
      onDragEnd={() => onDragState(false)}
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "group flex w-full cursor-grab items-center gap-3 rounded-2xl border-2 bg-surface-1 px-3 py-3 text-left shadow-raised outline-none transition-all active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-signal shadow-[0_0_0_5px_color-mix(in_srgb,var(--signal)_14%,transparent)]" : issue ? "border-warning/60" : "border-border-strong hover:border-signal/50",
      )}
    >
      <GripVertical className="size-4 shrink-0 text-subtle-foreground opacity-50 group-hover:opacity-100" aria-hidden />
      {app ? <AppIcon app={app} /> : <AgentIcon agent={node.agent} />}
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate text-[13.5px] font-medium">{node.title || "Untitled step"}</span>
        <span className="label-mono truncate text-[9.5px] text-subtle-foreground">
          Step {index + 1} · {app ? `${app.name} · ` : ""}
          {AGENT_META[node.agent].label}
        </span>
        {(issue || node.scheduled) && (
          <span className={cn("flex items-center gap-1 text-[11.5px]", issue ? "text-warning" : "text-muted-foreground")}>
            {issue ? <TriangleAlert className="size-3" /> : <CalendarClock className="size-3" />}
            {issue ?? (node.runAt ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(node.runAt)) : "Scheduled")}
          </span>
        )}
      </span>
    </button>
  );
}

function Palette({
  apps,
  appsError,
  onPick,
  onDragState,
}: {
  apps: AppIntegration[] | null;
  appsError: string | null;
  onPick: (item: PaletteItem) => void;
  onDragState: (dragging: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const match = (...texts: string[]) => !q || texts.some((t) => t.toLowerCase().includes(q));
  const agents = BUILDER_AGENTS.filter((a) => match(AGENT_META[a].label, AGENT_HINTS[a], ...AGENT_PRESETS[a].map((p) => p.label)));
  const appList = [...(apps ?? [])]
    .filter((a) => match(a.name, a.slug, ...appPresets(a.slug, a.name).map((p) => p.label)))
    .sort((a, b) => Number(b.status === "connected") - Number(a.status === "connected") || a.name.localeCompare(b.name));

  const item = (payload: PaletteItem, icon: React.ReactNode, label: string, hint: string, dot?: boolean) => (
    <li key={payload.kind === "app" ? payload.slug : payload.kind === "agent" ? payload.agent : "schedule"}>
      <button
        type="button"
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload));
          e.dataTransfer.effectAllowed = "copyMove";
          onDragState(true);
        }}
        onDragEnd={() => onDragState(false)}
        onClick={() => onPick(payload)}
        title={`Drag onto the canvas, or click to add ${label}`}
        className="group flex w-full cursor-grab items-center gap-2.5 rounded-xl border border-transparent px-2 py-2 text-left outline-none transition-colors hover:border-border hover:bg-surface-1 active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-ring"
      >
        {icon}
        <span className="grid min-w-0 flex-1">
          <span className="truncate text-[13px] font-medium">{label}</span>
          <span className="flex items-center gap-1.5 truncate text-[11.5px] text-muted-foreground">
            {dot !== undefined && <span className={cn("size-1.5 shrink-0 rounded-full", dot ? "bg-success" : "bg-border-strong")} />}
            {hint}
          </span>
        </span>
        <GripVertical className="size-4 shrink-0 text-subtle-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </button>
    </li>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b px-4 py-3">
        <p className="label-mono text-[10px] text-signal">Nodes</p>
        <p className="mt-0.5 text-[12px] text-muted-foreground">Drag onto the canvas, or click to add.</p>
        <div className="relative mt-2.5">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search apps and agents" aria-label="Search nodes" className="h-9 pl-9" />
        </div>
      </div>
      <div className="scrollbar-thin grid flex-1 content-start gap-5 overflow-y-auto px-2.5 py-4">
        {agents.length > 0 && (
          <PaletteGroup title="AI agents">
            {agents.map((agent) => item({ kind: "agent", agent }, <AgentIcon agent={agent} small />, AGENT_META[agent].label.replace(" agent", ""), AGENT_HINTS[agent]))}
          </PaletteGroup>
        )}
        <PaletteGroup title={`Apps${apps ? ` · ${apps.filter((a) => a.status === "connected").length} connected` : ""}`}>
          {apps === null ? (
            Array.from({ length: 6 }, (_, i) => <li key={i} className="mx-2 h-11 animate-pulse rounded-xl bg-surface-2" />)
          ) : appsError ? (
            <li className="mx-2 rounded-xl border border-dashed p-3 text-[12px] text-muted-foreground">{appsError}</li>
          ) : appList.length ? (
            appList.map((app) => item({ kind: "app", slug: app.slug }, <AppIcon app={app} small />, app.name, app.status === "connected" ? "Connected" : "Not connected", app.status === "connected"))
          ) : (
            <li className="px-2 text-[12px] text-muted-foreground">{q ? "No apps match." : "No apps on this server."}</li>
          )}
        </PaletteGroup>
        {match("schedule", "wait", "time", "later") && (
          <PaletteGroup title="Flow">
            {item(
              { kind: "schedule" },
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-warning/12 text-warning">
                <CalendarClock className="size-4" />
              </span>,
              "Schedule",
              "Run a step at a set time",
            )}
          </PaletteGroup>
        )}
      </div>
    </div>
  );
}

function PaletteGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-1">
      <h3 className="label-mono px-2 text-[10px] text-subtle-foreground">{title}</h3>
      <ul className="grid gap-0.5">{children}</ul>
    </section>
  );
}

function toLocalInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function NodeInspector({
  node,
  index,
  count,
  app,
  issue,
  onChange,
  onMove,
  onRemove,
  onClose,
}: {
  node: BuilderNode;
  index: number;
  count: number;
  app: AppIntegration | null;
  issue: string | null;
  onChange: (patch: Partial<BuilderNode>) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const presets: NodePreset[] =
    node.source.kind === "agent" ? AGENT_PRESETS[node.source.agent] : node.source.kind === "app" ? appPresets(node.source.slug, app?.name ?? node.source.slug) : [SCHEDULE_PRESET];
  const name = app?.name ?? (node.source.kind === "agent" ? AGENT_META[node.source.agent].label : "Schedule");
  const blanks = blanksIn(node.instructions);

  const header = (
    <div className="flex items-center gap-3 border-b px-4 py-3.5">
      <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Back to workflow settings" className="xl:inline-flex">
        <ArrowLeft />
      </Button>
      {app ? <AppIcon app={app} /> : <AgentIcon agent={node.agent} />}
      <div className="min-w-0">
        <p className="label-mono text-[10px] text-signal">Step {index + 1}</p>
        <p className="truncate text-[14px] font-medium">{node.configured ? node.title || name : name}</p>
      </div>
    </div>
  );

  if (!node.configured) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {header}
        <div className="scrollbar-thin grid flex-1 content-start gap-2 overflow-y-auto px-4 py-4">
          {app && app.status !== "connected" && (
            <p className="rounded-xl border border-warning/30 bg-warning/8 px-3 py-2.5 text-[12px] text-warning">
              {app.name} isn’t connected. Connect it on the{" "}
              <a href="/connections" target="_blank" rel="noreferrer" className="underline underline-offset-2">
                Connections
              </a>{" "}
              page before running.
            </p>
          )}
          <p className="label-mono px-1 text-[10px] text-subtle-foreground">Choose an action</p>
          {presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onChange({ agent: preset.agent, title: preset.title, instructions: preset.instructions, scheduled: Boolean(preset.schedule) || node.scheduled, configured: true })}
              className="group flex items-center gap-3 rounded-xl border bg-surface-1 px-3 py-2.5 text-left outline-none transition-colors hover:border-signal/50 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <AgentIcon agent={preset.agent} small />
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-[13px] font-medium">{preset.label}</span>
                <span className="truncate text-[11.5px] text-muted-foreground">{preset.description}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-subtle-foreground" />
            </button>
          ))}
          <button
            type="button"
            onClick={() => onChange({ configured: true, instructions: app ? `In the user's ${app.name} (${app.slug}), ` : "" })}
            className="flex items-center gap-3 rounded-xl border border-dashed px-3 py-2.5 text-left text-[13px] text-muted-foreground outline-none hover:border-border-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <FilePlus2 className="size-4" /> Start from a blank step
          </button>
          <Button variant="ghost" size="sm" className="mt-2 justify-self-start text-destructive hover:text-destructive" onClick={onRemove}>
            <Trash2 /> Remove node
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {header}
      <div className="scrollbar-thin grid flex-1 content-start gap-4 overflow-y-auto px-4 py-4">
        {issue && (
          <p className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/8 px-3 py-2 text-[12px] text-warning">
            <TriangleAlert className="size-3.5 shrink-0" /> {issue}
          </p>
        )}
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-[12.5px] font-medium">Agent</legend>
          <div role="radiogroup" aria-label="Agent" className="grid grid-cols-5 gap-1">
            {(Object.keys(AGENT_META) as AgentKind[]).map((kind) => {
              const Icon = AGENT_META[kind].icon;
              const active = node.agent === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={AGENT_META[kind].label}
                  title={`${AGENT_META[kind].label}: ${AGENT_HINTS[kind]}`}
                  onClick={() => onChange({ agent: kind })}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-xl border px-0.5 py-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "border-signal/60 bg-signal-dim" : "bg-surface-1 text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className={cn("size-4", active && "text-signal")} />
                  <span className="text-[9.5px] leading-tight">{AGENT_META[kind].label.replace(" agent", "")}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
        <div className="grid gap-1.5">
          <Label htmlFor="node-title" className="text-[12.5px]">
            Title
          </Label>
          <Input id="node-title" value={node.title} onChange={(e) => onChange({ title: e.target.value })} maxLength={200} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="node-instructions" className="text-[12.5px]">
            Instructions
          </Label>
          <Textarea
            id="node-instructions"
            value={node.instructions}
            onChange={(e) => onChange({ instructions: e.target.value })}
            rows={8}
            maxLength={8000}
            placeholder="Tell the agent exactly what to do…"
            className="text-[13px] leading-relaxed"
          />
          {blanks.length > 0 ? (
            <p className="text-[12px] text-warning">Fill in or remove: {blanks.join(", ")}</p>
          ) : (
            <p className="text-[12px] text-muted-foreground">Each step sees the results of the steps above it.</p>
          )}
        </div>
        <div className="grid gap-2 rounded-xl border bg-surface-1 px-3 py-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="node-schedule" className="flex items-center gap-2 text-[12.5px]">
              <CalendarClock className="size-4 text-muted-foreground" /> Run at a set time
            </Label>
            <Switch id="node-schedule" checked={node.scheduled} onCheckedChange={(scheduled) => onChange({ scheduled })} />
          </div>
          {node.scheduled && (
            <Input type="datetime-local" value={node.runAt} min={toLocalInput(new Date())} onChange={(e) => onChange({ runAt: e.target.value })} aria-label="Date and time" />
          )}
        </div>
        <Button variant="ghost" size="sm" className="justify-self-start text-muted-foreground" onClick={() => onChange({ configured: false })}>
          <ArrowLeft /> Choose a different action
        </Button>
      </div>
      <div className="flex items-center gap-1 border-t px-4 py-3">
        <Button variant="ghost" size="icon-sm" aria-label="Move up" disabled={index === 0} onClick={() => onMove(-1)}>
          <ArrowUp />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Move down" disabled={index >= count - 1} onClick={() => onMove(1)}>
          <ArrowDown />
        </Button>
        <span className="flex-1" />
        <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={onRemove}>
          <Trash2 /> Remove
        </Button>
      </div>
    </div>
  );
}

function WorkflowSettings({
  title,
  mode,
  count,
  onTitle,
  onMode,
}: {
  title: string;
  mode: WorkflowMode;
  count: number;
  onTitle: (title: string) => void;
  onMode: (mode: WorkflowMode) => void;
}) {
  return (
    <div className="scrollbar-thin flex h-full min-h-0 flex-col gap-5 overflow-y-auto px-4 py-4">
      <div>
        <p className="label-mono text-[10px] text-signal">Workflow</p>
        <p className="mt-0.5 text-[14px] font-medium">Settings</p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="builder-name" className="text-[12.5px]">
          Name
        </Label>
        <Input id="builder-name" value={title} onChange={(e) => onTitle(e.target.value)} placeholder="Untitled workflow" maxLength={200} />
      </div>
      <div role="radiogroup" aria-label="Approvals" className="grid gap-2">
        <span className="text-[12.5px] font-medium">Approvals</span>
        {(Object.keys(MODE_META) as WorkflowMode[]).map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            onClick={() => onMode(value)}
            className={cn(
              "rounded-xl border px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              mode === value ? "border-signal/50 bg-signal-dim" : "bg-surface-1 hover:border-border-strong",
            )}
          >
            <span className="block text-[12.5px] font-medium">{MODE_META[value].label}</span>
            <span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">{MODE_META[value].description}</span>
          </button>
        ))}
      </div>
      <div className="grid gap-2 rounded-xl border border-dashed p-3 text-[12px] leading-relaxed text-muted-foreground">
        <p className="font-medium text-foreground">How to build</p>
        <p>1. Drag agents and apps from the left onto the canvas, or tap “+”.</p>
        <p>2. Click a node to choose its action and fill in the details.</p>
        <p>3. Drag nodes to reorder them. Steps run top to bottom, and each one sees the results of the steps above it.</p>
        <p className="label-mono pt-1 text-[9.5px]">
          {count}/{MAX_WORKFLOW_STEPS} steps
        </p>
      </div>
    </div>
  );
}

function SaveTemplate({
  open,
  onOpenChange,
  defaultName,
  busy,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultName: string;
  busy: boolean;
  onSave: (name: string, description: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form
          key={String(open)}
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const name = String(data.get("name") ?? "").trim();
            if (name) onSave(name, String(data.get("description") ?? "").trim());
          }}
        >
          <DialogHeader>
            <DialogTitle>Save as template</DialogTitle>
            <DialogDescription>Reuse this workflow from Templates, or ask Jarvis to use it by name.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="builder-template-name">Name</Label>
            <Input id="builder-template-name" name="name" defaultValue={defaultName} maxLength={120} required autoFocus />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="builder-template-description">
              Description <span className="font-normal text-subtle-foreground">· optional</span>
            </Label>
            <Input id="builder-template-description" name="description" maxLength={500} placeholder="What it does" />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />} Save template
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
