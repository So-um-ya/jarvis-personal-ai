"use client";

import { ChevronDown, Loader2, Mic, MicOff, Phone, PhoneOff, SendHorizontal, Sparkles } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Orb } from "@/components/jarvis/orb";
import { useConversations } from "@/components/shell/conversations-provider";
import { useEnsureConversation } from "@/hooks/use-ensure-conversation";
import { useMessages } from "@/hooks/use-messages";
import { useOpenPageTool } from "@/hooks/use-open-page-tool";
import { useLinkPrompt } from "@/hooks/use-link-prompt";
import { usePreview } from "@/components/preview/preview";
import { useRealtimeVoice, type ClientTools } from "@/hooks/use-realtime-voice";
import { useWorkflowVoiceUpdates } from "@/hooks/use-workflow-voice-updates";
import { useAccountUpdates } from "@/hooks/use-account-updates";
import { api } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import { COPILOT_TOOLS, COPILOT_TOOL_NAMES } from "@/lib/workflows/copilot-tools";
import { rankTemplates } from "@/lib/workflows/templates";
import { CopilotContext, CopilotLiveContext, str, type Controller, type ControllerKind, type CopilotRegistry } from "./copilot-context";

const LABELS = new Map<string, string>(COPILOT_TOOLS.map((t) => [t.name, `${t.label}…`]));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Lets React render and run effects, so the next tool call sees the updated page. */
const settle = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0))));

const STATUS_TEXT: Record<string, string> = {
  idle: "Tap to talk",
  connecting: "Connecting…",
  listening: "Listening",
  thinking: "Working…",
  speaking: "Speaking",
  disconnected: "Disconnected. Tap to reconnect",
};

/**
 * The workflow assistant: Jarvis docked on every Workflows page. It talks by
 * voice and acts on the page itself (opening sections and templates, placing
 * and editing builder nodes), as well as on the user's workflows through
 * Jarvis's usual tools. The call stays up while moving between sections.
 */
export function WorkflowCopilotProvider({ children }: { children: React.ReactNode }) {
  const controllers = useRef(new Map<ControllerKind, Controller>());
  const registry = useMemo<CopilotRegistry>(
    () => ({
      register: (kind, controller) => {
        controllers.current.set(kind, controller);
        return () => {
          if (controllers.current.get(kind) === controller) controllers.current.delete(kind);
        };
      },
      get: (kind) => controllers.current.get(kind),
    }),
    [],
  );
  const [live, setLive] = useState(false);
  return (
    <CopilotContext.Provider value={registry}>
      <CopilotLiveContext.Provider value={live}>
        {children}
        <WorkflowCopilot registry={registry} onLive={setLive} />
      </CopilotLiveContext.Provider>
    </CopilotContext.Provider>
  );
}

function sectionOf(pathname: string, tab: string | null) {
  if (pathname.startsWith("/workflows/builder")) return "builder";
  if (/^\/workflows\/[0-9a-f-]{36}/i.test(pathname)) return "workflow";
  return tab === "templates" ? "templates" : "workflows";
}

function WorkflowCopilot({ registry, onLive }: { registry: CopilotRegistry; onLive: (live: boolean) => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const section = sectionOf(pathname, params.get("tab"));
  const locationRef = useRef({ pathname, section });
  useEffect(() => {
    locationRef.current = { pathname, section };
  });

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [log, setLog] = useState<{ id: number; text: string; ok: boolean }[]>([]);
  const { refresh } = useConversations();
  const store = useMessages([]);
  const { ensureConversation } = useEnsureConversation(null, { syncUrl: false });

  const note = useCallback((text: string, ok = true) => {
    setLog((list) => [...list.slice(-4), { id: Date.now() + Math.random(), text, ok }]);
  }, []);

  /** Waits for a page to mount and register its controller (after navigating). */
  const waitFor = useCallback(
    async (kind: ControllerKind, accept: (c: Controller) => boolean = () => true) => {
      for (let i = 0; i < 80; i++) {
        const controller = registry.get(kind);
        if (controller && accept(controller)) return controller;
        await sleep(100);
      }
      throw new Error(`The ${kind} didn't open in time. Try again.`);
    },
    [registry],
  );

  const runTool = useCallback(
    async (name: string, args: Record<string, unknown>): Promise<unknown> => {
      const here = () => locationRef.current.section;
      switch (name) {
        case "ui_get_page": {
          const kind = here() === "builder" ? "builder" : here() === "workflow" ? "workflow" : here() === "templates" ? "template" : null;
          const state = kind ? registry.get(kind)?.describe() : null;
          return { section: here(), path: locationRef.current.pathname, ...(state ? { on_screen: state } : here() === "templates" ? { on_screen: "The templates gallery (no template open)." } : {}) };
        }
        case "ui_navigate": {
          const target = str(args.section);
          const href =
            target === "templates"
              ? "/workflows?tab=templates"
              : target === "builder"
                ? "/workflows/builder"
                : target === "workflow" && str(args.workflow_id)
                  ? `/workflows/${str(args.workflow_id)}`
                  : "/workflows";
          router.push(href);
          note(`Opened ${target === "workflow" ? "the workflow" : target}`);
          return { opened: target };
        }
        case "template_open": {
          const query = str(args.template);
          const templates = await api.listTemplates();
          const exact = templates.find((t) => t.id === query || t.name.toLowerCase() === query.toLowerCase());
          const ranked = rankTemplates(query, templates);
          const template = exact ?? (ranked[0] && (!ranked[1] || ranked[0].score >= ranked[1].score * 1.25) ? ranked[0].template : null);
          if (!template) {
            return { error: `No template clearly matches "${query}". Ask which one.`, closest: ranked.slice(0, 5).map((r) => r.template.name) };
          }
          router.push(`/workflows?tab=templates&use=${encodeURIComponent(template.id)}`);
          const form = await waitFor("template", (c) => (c.describe() as { template_id?: string }).template_id === template.id);
          note(`Opened “${template.name}”`);
          if (args.inputs && typeof args.inputs === "object" && Object.keys(args.inputs).length) {
            return form.handle?.("template_set", { inputs: args.inputs });
          }
          return form.describe();
        }
        case "template_set":
        case "template_submit":
        case "template_to_builder": {
          const form = registry.get("template");
          if (!form) return { error: "No template is open on screen. Use template_open first." };
          const result = await form.handle?.(name, args);
          note(name === "template_set" ? "Filled in the template" : name === "template_submit" ? "Set up the workflow" : "Opened it in the builder");
          return result;
        }
        default: {
          if (!name.startsWith("builder_")) throw new Error(`Unknown tool ${name}.`);
          if (here() !== "builder") router.push("/workflows/builder");
          const builder = await waitFor("builder");
          const result = (await builder.handle?.(name, args)) as Record<string, unknown> | undefined;
          const step = result?.added_as_step ?? result?.updated_step ?? result?.now_step;
          const canvas = (result?.canvas ?? []) as { step: number; node: string }[];
          const placed = canvas.find((n) => n.step === step)?.node ?? str(args.node);
          note(
            name === "builder_add_nodes"
              ? `Placed ${String(result?.added ?? 0)} step${result?.added === 1 ? "" : "s"} on the canvas`
              : name === "builder_add_node"
              ? `Added ${placed}${step ? ` as step ${String(step)}` : ""}`
              : name === "builder_update_node"
                ? `Updated step ${String(args.step_number)}`
                : (LABELS.get(name) ?? name).replace(/…$/, ""),
            !result?.error,
          );
          return result;
        }
      }
    },
    [registry, router, waitFor, note],
  );

  const clientTools = useMemo<ClientTools>(
    () => ({
      has: (name) => COPILOT_TOOL_NAMES.has(name),
      run: async (name, args) => {
        const result = await runTool(name, args);
        await settle();
        return result;
      },
      label: (name) => LABELS.get(name) ?? "Working…",
    }),
    [runTool],
  );

  const withPages = useOpenPageTool(clientTools);
  const onLink = useLinkPrompt();
  const preview = usePreview();
  const { attachAudio, ...voice } = useRealtimeVoice({
    onLink,
    onPreview: preview.openApp,
    store,
    ensureConversation,
    sessionMode: "workflows",
    clientTools: withPages,
    onError: (message) => toast.error(message),
    onBrowser: () => undefined,
    onPersisted: (turn) => {
      if (turn.role === "user") void refresh();
    },
  });
  useWorkflowVoiceUpdates(voice.active, voice.notify);
  useAccountUpdates(voice.active, voice.notify);

  const lastUser = [...store.messages].reverse().find((m) => m.role === "user" && m.content)?.content;
  const lastReply = [...store.messages].reverse().find((m) => m.role === "assistant" && m.content)?.content;
  const live = voice.active;
  // In the builder, the assistant sits over the node palette, compact, so the canvas stays clear.
  const compact = section === "builder";
  useEffect(() => onLive(live), [live, onLive]);

  const toggleCall = () => {
    setOpen(true);
    if (live) voice.stop();
    else void voice.start();
  };

  const send = () => {
    const text = draft.trim();
    if (!text || !live || voice.status === "connecting") return;
    if (voice.sendText(text)) setDraft("");
  };

  return (
    <div
      data-copilot
      className={cn(
        "pointer-events-none fixed right-4 bottom-4 z-[60] flex flex-col items-end gap-3 sm:right-6 sm:bottom-6",
        compact && "lg:right-auto lg:bottom-4 lg:left-[16.5rem] lg:items-start",
      )}
    >
      <audio ref={attachAudio} autoPlay hidden />
      <AnimatePresence>
        {open && (
          <motion.section
            aria-label="Workflow assistant"
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: 0.18 }}
            className={cn(
              "pointer-events-auto w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border bg-surface-1 shadow-float",
              compact && "lg:w-[17rem]",
            )}
          >
            <header className="flex items-center gap-2 border-b px-4 py-3">
              {compact ? (
                <button
                  type="button"
                  onClick={toggleCall}
                  aria-label={live ? "End the call" : "Talk to Jarvis"}
                  data-theme="dark"
                  className="relative size-9 shrink-0 overflow-hidden rounded-full bg-[#141414] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Orb status={voice.status} readAudio={voice.readAudio} className="pointer-events-none size-full" />
                </button>
              ) : (
                <Sparkles className="size-4 text-signal" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-medium">Workflow Jarvis</p>
                <p className="label-mono text-[9.5px] text-subtle-foreground">{STATUS_TEXT[voice.status] ?? voice.status}</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Minimise"
                className="rounded-full p-1.5 text-muted-foreground outline-none hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronDown className="size-4" />
              </button>
            </header>

            {compact && voice.activity && (
              <p className="flex items-center gap-1.5 border-b bg-surface-2/60 px-4 py-1.5 text-[11.5px] text-muted-foreground">
                <Loader2 className="size-3 animate-spin text-signal" /> {voice.activity}
              </p>
            )}
            <div data-theme="dark" className={cn("bg-dots relative flex h-40 items-center justify-center", compact && "hidden")}>
              <button
                type="button"
                onClick={toggleCall}
                aria-label={live ? "End the call" : "Talk to Jarvis"}
                className="group/orb relative size-36 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Orb status={voice.status} readAudio={voice.readAudio} className="pointer-events-none size-full transition-transform group-hover/orb:scale-[1.04]" />
              </button>
              {voice.activity && (
                <span className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/50 px-2.5 py-1 text-[11px] text-white/90 backdrop-blur">
                  <Loader2 className="size-3 animate-spin" /> {voice.activity}
                </span>
              )}
            </div>

            <div className={cn("grid max-h-56 gap-2 overflow-y-auto px-4 py-3 text-[12.5px] leading-relaxed", compact && "max-h-72")}>
              {!lastUser && !lastReply && !log.length ? (
                <p className="text-muted-foreground">
                  {live
                    ? "Try: “Open the LinkedIn news template about fintech”, or “Build a workflow: research AI news, write a LinkedIn post, then email it to me.”"
                    : "Talk to me to open templates, build workflows node by node, or change and run them. Tap the orb to start."}
                </p>
              ) : (
                <>
                  {lastUser && (
                    <p className="text-muted-foreground">
                      <span className="label-mono mr-1.5 text-[9.5px] text-subtle-foreground">You</span>
                      {lastUser.length > 160 ? `…${lastUser.slice(-160)}` : lastUser}
                    </p>
                  )}
                  {lastReply && (
                    <p>
                      <span className="label-mono mr-1.5 text-[9.5px] text-signal">Jarvis</span>
                      {lastReply.length > 240 ? `…${lastReply.slice(-240)}` : lastReply}
                    </p>
                  )}
                  {log.length > 0 && (
                    <ul className="mt-1 grid gap-1 border-t pt-2" aria-label="What Jarvis did on screen">
                      {log.map((entry) => (
                        <li key={entry.id} className={cn("flex items-center gap-1.5 text-[11.5px]", entry.ok ? "text-muted-foreground" : "text-warning")}>
                          <span className={cn("size-1.5 shrink-0 rounded-full", entry.ok ? "bg-success" : "bg-warning")} />
                          {entry.text}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>

            <footer className="flex items-center gap-2 border-t px-3 py-2.5">
              <button
                type="button"
                onClick={voice.toggleMic}
                disabled={!live}
                aria-label={voice.micMuted ? "Unmute microphone" : "Mute microphone"}
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
                  voice.micMuted ? "bg-warning/12 text-warning" : "text-muted-foreground hover:bg-surface-2 hover:text-foreground",
                )}
              >
                {voice.micMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
              </button>
              <form
                className="relative min-w-0 flex-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  send();
                }}
              >
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  disabled={!live}
                  placeholder={live ? "Or type to Jarvis…" : "Start a call to type too"}
                  aria-label="Message the workflow assistant"
                  className="h-9 w-full rounded-full border bg-surface-1 pr-9 pl-3.5 text-[12.5px] outline-none placeholder:text-subtle-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                />
                <button type="submit" disabled={!live || !draft.trim()} aria-label="Send" className="absolute top-1/2 right-1 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-signal disabled:opacity-30">
                  <SendHorizontal className="size-3.5" />
                </button>
              </form>
              <button
                type="button"
                onClick={toggleCall}
                aria-label={live ? "End the call" : "Start talking"}
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  live ? "bg-destructive text-white hover:bg-destructive/90" : "bg-primary text-primary-foreground hover:bg-primary/85",
                )}
              >
                {voice.status === "connecting" ? <Loader2 className="size-4 animate-spin" /> : live ? <PhoneOff className="size-4" /> : <Phone className="size-4" />}
              </button>
            </footer>
          </motion.section>
        )}
      </AnimatePresence>

      <button
        type="button"
        onClick={() => (open ? setOpen(false) : setOpen(true))}
        aria-label={open ? "Hide the workflow assistant" : "Open the workflow assistant"}
        aria-expanded={open}
        className="group pointer-events-auto flex items-center gap-2.5 rounded-full border bg-surface-1 py-1.5 pr-4 pl-1.5 shadow-float outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span data-theme="dark" className="relative size-9 overflow-hidden rounded-full bg-[#141414]">
          <Orb status={voice.status} readAudio={voice.readAudio} className="pointer-events-none size-full" />
          {live && <span className="absolute inset-0 animate-ping rounded-full border-2 border-signal/50" />}
        </span>
        <span className="grid text-left">
          <span className="text-[12.5px] leading-tight font-medium">Workflow Jarvis</span>
          <span className="label-mono text-[9px] leading-tight text-subtle-foreground">{live ? STATUS_TEXT[voice.status] : "Build by voice"}</span>
        </span>
      </button>
    </div>
  );
}
