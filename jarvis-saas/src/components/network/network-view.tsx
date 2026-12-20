"use client";

import { AlertCircle, ArrowUpRight, AudioLines, Brain, FolderOpen, Globe, ListTree, MessageSquareText, Mic, MicOff, PhoneOff, Share2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { agentNodes } from "@/lib/network-agents";
import { getSupabaseBrowserClient, subscribeAsUser } from "@/lib/supabase/browser";
import type { AgentKind } from "@/types/database";
import { toast } from "sonner";
import { BrowserPanel } from "@/components/jarvis/browser-panel";
import { Orb } from "@/components/jarvis/orb";
import { useConversations } from "@/components/shell/conversations-provider";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useEnsureConversation } from "@/hooks/use-ensure-conversation";
import { useLiveActivity } from "@/hooks/use-live-activity";
import { useMessages } from "@/hooks/use-messages";
import { useWorkflowVoiceUpdates } from "@/hooks/use-workflow-voice-updates";
import { useAccountUpdates } from "@/hooks/use-account-updates";
import { useOpenPageTool } from "@/hooks/use-open-page-tool";
import { useLinkPrompt } from "@/hooks/use-link-prompt";
import { usePreview } from "@/components/preview/preview";
import { useRealtimeVoice, type VoiceStatus } from "@/hooks/use-realtime-voice";
import { api } from "@/lib/client-api";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ActivityEvent, BrowserView, NetworkNode } from "@/types/api";
import { Composer } from "@/components/jarvis/composer";
import { WorkflowCard } from "@/components/workflows/workflow-card";
import { useTextChat } from "@/hooks/use-text-chat";
import { useUploads } from "@/hooks/use-uploads";
import { attachmentLine, parseAttachments } from "@/lib/upload";
import { NeuralWeb } from "./neural-web";

interface NetworkViewProps {
  userId: string;
  assistantName: string;
  nodes: NetworkNode[];
  recent: ActivityEvent[];
  /** Workflow steps whose agents are busy when the page loads. */
  agentSteps: AgentStep[];
  voiceEnabled: boolean;
  textEnabled: boolean;
  maxUploadMb: number;
  realtime: { url: string; anonKey: string };
}

const STATUS_COPY: Record<VoiceStatus, string> = {
  idle: "Tap Jarvis to talk, or type a task below",
  connecting: "Connecting…",
  listening: "Listening",
  thinking: "Thinking…",
  speaking: "Speaking. Talk to interrupt",
  disconnected: "Connection lost. Tap to reconnect",
};

interface AgentStep {
  id: string;
  agent: AgentKind;
  status: string;
  title: string;
}

const BUSY = new Set(["running", "awaiting_approval"]);

/** Agents appear while a workflow step is busy and leave shortly after. */
function useAgentSteps(initial: AgentStep[], userId: string, url: string, anonKey: string) {
  const [steps, setSteps] = useState(() => new Map(initial.map((s) => [s.id, s])));
  useEffect(() => {
    const timers = new Map<string, number>();
    const supabase = getSupabaseBrowserClient(url, anonKey);
    const channel = supabase
      .channel(`agents:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "workflow_steps", filter: `user_id=eq.${userId}` }, (payload) => {
        const row = payload.new as Partial<AgentStep> & { id?: string };
        if (!row?.id || !row.agent || !row.status) return;
        const step = { id: row.id, agent: row.agent, status: row.status, title: row.title ?? "" };
        window.clearTimeout(timers.get(step.id));
        if (BUSY.has(step.status)) {
          setSteps((map) => new Map(map).set(step.id, step));
        } else {
          // Linger briefly so the finishing pulse is visible.
          timers.set(
            step.id,
            window.setTimeout(() => setSteps((map) => {
              const next = new Map(map);
              next.delete(step.id);
              return next;
            }), 3000),
          );
        }
      });
    const unsubscribe = subscribeAsUser(supabase, channel);
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      unsubscribe();
    };
  }, [userId, url, anonKey]);
  return steps;
}

export function NetworkView({
  userId,
  assistantName,
  nodes: initialNodes,
  recent,
  agentSteps,
  voiceEnabled,
  textEnabled,
  maxUploadMb,
  realtime,
}: NetworkViewProps) {
  const [baseNodes, setNodes] = useState(initialNodes);
  const busySteps = useAgentSteps(agentSteps, userId, realtime.url, realtime.anonKey);
  const nodes = useMemo(() => {
    const core = baseNodes.filter((n) => n.ring === "core");
    const apps = baseNodes.filter((n) => n.ring === "app");
    return [...core, ...agentNodes([...busySteps.values()]), ...apps];
  }, [baseNodes, busySteps]);
  const [activity, setActivity] = useState(recent);
  const [feedOpen, setFeedOpen] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Real activity: update the node's counters and add it to the feed.
  const onEvent = useCallback((event: ActivityEvent) => {
    setActivity((list) => [event, ...list.filter((e) => e.id !== event.id)].slice(0, 30));
    setNodes((list) =>
      list.map((node) =>
        node.id === event.node || (node.id === "memory" && (event.node === "voice" || event.node === "text"))
          ? { ...node, usesToday: node.usesToday + 1, lastUsedAt: event.createdAt }
          : node,
      ),
    );
  }, []);
  const liveMode = useLiveActivity({ userId, supabaseUrl: realtime.url, supabaseAnonKey: realtime.anonKey, onEvent });

  // Talking to Jarvis from the centre of the web.
  const { refresh } = useConversations();
  const store = useMessages([]);
  const { conversationId, ensureConversation } = useEnsureConversation(null, { syncUrl: false });
  const [browser, setBrowser] = useState<BrowserView | null>(null);
  const openPage = useOpenPageTool();
  const onLink = useLinkPrompt();
  const preview = usePreview();
  const { attachAudio, ...voice } = useRealtimeVoice({
    onLink,
    onPreview: preview.openApp,
    clientTools: openPage,
    store,
    ensureConversation,
    onError: (message) => toast.error(message),
    onBrowser: setBrowser,
    onPersisted: (turn) => {
      if (turn.role === "user") void refresh();
    },
  });
  useWorkflowVoiceUpdates(voice.active, voice.notify);
  useAccountUpdates(voice.active, voice.notify);

  // Typed tasks: into the live call when one is running, otherwise as a text turn.
  const text = useTextChat({
    onPreview: preview.openApp,
    store,
    ensureConversation,
    onReplied: () => void refresh(),
    onBrowser: setBrowser,
    onError: (message) => toast.error(message),
  });
  const uploads = useUploads({ maxBytes: maxUploadMb * 1024 * 1024 });
  const { clear: clearUploads, ready: readyFiles } = uploads;
  const sendTask = useCallback(
    (value: string) => {
      const content = [value, attachmentLine(readyFiles)].filter(Boolean).join("\n\n");
      if (!content) return;
      clearUploads();
      if (voice.active && voice.status !== "connecting" && voice.sendText(content)) return;
      void text.send(content);
    },
    [voice, text, readyFiles, clearUploads],
  );

  // Live captions of the exchange and cards for tasks handed to the agents.
  const lastUser = [...store.messages].reverse().find((m) => m.role === "user" && m.content);
  const lastReply = [...store.messages].reverse().find((m) => m.role === "assistant" && m.content);
  const youSaid = lastUser ? parseAttachments(lastUser.content).text || "Shared files" : null;
  const caption = lastReply?.content;
  const workflowIds = Array.from(
    new Set(store.messages.flatMap((m) => (m.tools ?? []).flatMap((t) => (t.ref?.type === "workflow" ? [t.ref.id] : [])))),
  ).slice(-2);
  const idle = !voice.active && !text.busy;

  const connected = nodes.filter((n) => n.status === "active").length;

  return (
    <div className="relative flex min-h-0 flex-1">
      <audio ref={attachAudio} autoPlay hidden />

      <section
        data-theme="dark"
        aria-label={`${assistantName}'s network`}
        className="bg-dots relative m-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border text-foreground shadow-float sm:m-3"
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start justify-between gap-4 p-4 md:p-5">
          <div className="max-sm:invisible">
            <p className="label-mono text-[10.5px] text-subtle-foreground">Neural network</p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {connected} of {nodes.length} links active
            </p>
          </div>
          <div className="pointer-events-auto flex items-center gap-2">
            <LiveBadge mode={liveMode} />
            <Button
              size="sm"
              variant="outline"
              onClick={() => setFeedOpen((open) => !open)}
              aria-expanded={feedOpen}
              aria-controls="activity-panel"
              className="hidden rounded-full bg-surface-1/80 backdrop-blur lg:inline-flex"
            >
              <ListTree /> {feedOpen ? "Hide activity" : "Activity"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSheetOpen(true)}
              className="rounded-full bg-surface-1/80 backdrop-blur lg:hidden"
            >
              <ListTree /> Activity
            </Button>
          </div>
        </div>

        <div className="relative flex min-h-[360px] flex-1">
        <AnimatePresence>
          {workflowIds.length > 0 && (
            <motion.div
              key="tasks"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="absolute bottom-4 left-4 z-30 grid w-[min(22rem,calc(100%-2rem))] gap-2"
              aria-label="Tasks you assigned"
            >
              {workflowIds.map((id) => (
                <WorkflowCard key={id} id={id} className="bg-surface-1/95 shadow-float backdrop-blur" />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
        <NeuralWeb
          nodes={nodes}
          activity={activity}
          className="min-h-[360px] flex-1"
          center={
            <button
              type="button"
              disabled={!voiceEnabled}
              onClick={voice.active ? voice.stop : voice.start}
              aria-label={voice.active ? `End conversation with ${assistantName}` : `Talk to ${assistantName}`}
              className="group/orb relative size-full cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
            >
              {voiceEnabled && voice.status === "idle" && (
                <span aria-hidden className="pointer-events-none absolute inset-[22%] animate-ping rounded-full border border-signal/25 [animation-duration:2.8s]" />
              )}
              <span
                aria-hidden
                className="pointer-events-none absolute inset-[4%] rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--signal)_28%,transparent)_0%,color-mix(in_srgb,var(--signal)_10%,transparent)_45%,transparent_70%)] opacity-0 transition-opacity duration-300 group-hover/orb:opacity-100 group-focus-visible/orb:opacity-100"
              />
              <Orb status={voice.status} readAudio={voice.readAudio} className="pointer-events-none size-full transition-transform duration-300 group-hover/orb:scale-[1.04]" />
              {voiceEnabled && (
                <span className="pointer-events-none absolute bottom-[6%] left-1/2 -translate-x-1/2 rounded-full border border-border-strong bg-surface-1/90 px-2.5 py-1 text-[11px] whitespace-nowrap text-muted-foreground opacity-0 shadow-raised backdrop-blur transition-opacity duration-200 group-hover/orb:opacity-100 group-focus-visible/orb:opacity-100">
                  {voice.active ? "Tap to end" : "Tap to talk"}
                </span>
              )}
            </button>
          }
        />
        </div>

        <div className="relative z-30 flex min-h-16 shrink-0 flex-col items-center justify-center gap-2 border-t bg-surface-1/40 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {youSaid && !idle && (
            <p className="line-clamp-1 max-w-xl text-center text-[12.5px] text-muted-foreground">
              <span className="text-subtle-foreground">You: </span>
              {youSaid}
            </p>
          )}
          <AnimatePresence mode="wait">
            {caption && (voice.active || text.busy || store.messages.length > 0) && (
              <motion.p
                key={caption.slice(0, 20)}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="line-clamp-3 max-w-xl text-center text-[14px] leading-relaxed text-foreground/90"
              >
                {caption.length > 280 ? `…${caption.slice(-280)}` : caption}
              </motion.p>
            )}
          </AnimatePresence>
          <div className="flex items-center gap-2 rounded-full border bg-surface-1/85 py-1.5 pr-1.5 pl-4 shadow-raised backdrop-blur-md">
            <span className={cn("text-[12.5px]", voice.status === "disconnected" ? "text-destructive" : "text-muted-foreground")}>
              {text.busy && !voice.active
                ? `${assistantName} is working on it…`
                : voiceEnabled
                  ? voice.activity
                    ? `${voice.activity}…`
                    : STATUS_COPY[voice.status]
                  : "Voice is disabled"}
            </span>
            {voice.active && (
              <>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={voice.toggleMic}
                  aria-label={voice.micMuted ? "Unmute microphone" : "Mute microphone"}
                  aria-pressed={voice.micMuted}
                  className={cn("rounded-full", voice.micMuted && "text-warning")}
                >
                  {voice.micMuted ? <MicOff /> : <Mic />}
                </Button>
                <Button size="icon-sm" variant="destructive" onClick={voice.stop} aria-label="End conversation" className="rounded-full">
                  <PhoneOff />
                </Button>
              </>
            )}
            {!voice.active && conversationId && (
              <Button asChild size="sm" variant="ghost" className="rounded-full text-muted-foreground">
                <Link href={`/chat/${conversationId}`}>
                  Open conversation <ArrowUpRight />
                </Link>
              </Button>
            )}
          </div>
          {textEnabled && (
            <Composer
              onSend={sendTask}
              onStop={text.cancel}
              busy={text.busy}
              attachments={uploads}
              placeholder={voice.active ? `Type to ${assistantName} while you talk…` : `Ask ${assistantName} or assign a task…`}
              className="max-w-xl"
            />
          )}
        </div>
      </section>

      <AnimatePresence initial={false}>
        {feedOpen && (
          <motion.aside
            id="activity-panel"
            key="activity"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 340, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.32, 0.72, 0, 1] }}
            className="hidden shrink-0 overflow-hidden border-l bg-surface-1/40 lg:block"
          >
            <div className="flex h-full w-[340px] flex-col">
              <ActivityFeed activity={activity} nodes={nodes} />
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" className="h-[70dvh] gap-0 rounded-t-2xl p-0">
          <SheetTitle className="sr-only">Live activity</SheetTitle>
          <ActivityFeed activity={activity} nodes={nodes} />
        </SheetContent>
      </Sheet>

      <AnimatePresence>
        {browser && (
          <BrowserPanel
            key="browser"
            view={browser}
            busy={voice.activity !== null}
            onClose={() => {
              setBrowser(null);
              api.closeBrowser().catch(() => undefined);
            }}
            className={cn("fixed right-4 bottom-24 md:right-6", feedOpen && "lg:right-[364px]")}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function LiveBadge({ mode }: { mode: "connecting" | "live" | "polling" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-full border bg-surface-1/80 px-2.5 py-1 font-mono text-[10.5px] tracking-[0.12em] uppercase backdrop-blur",
        mode === "live" ? "border-signal/30 text-signal" : "text-muted-foreground",
      )}
      title={mode === "polling" ? "Realtime unavailable; checking for activity every few seconds" : undefined}
    >
      <span className="relative flex size-1.5">
        {mode === "live" && <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-60" />}
        <span className="relative size-1.5 rounded-full bg-current" />
      </span>
      {mode === "live" ? "Live" : mode === "polling" ? "Updating" : "Connecting"}
    </span>
  );
}

const NODE_ICONS: Record<string, typeof Globe> = {
  voice: AudioLines,
  text: MessageSquareText,
  memory: Brain,
  files: FolderOpen,
  browser: Globe,
};

function ActivityFeed({ activity, nodes }: { activity: ActivityEvent[]; nodes: NetworkNode[] }) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return (
    <section aria-labelledby="activity-heading" className="flex min-h-0 flex-1 flex-col">
      <div className="border-b px-5 py-4">
        <h2 id="activity-heading" className="text-sm font-medium">
          Live activity
        </h2>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">Every action Jarvis takes, as it happens.</p>
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-3">
      {activity.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-[13px] text-muted-foreground">
          Nothing yet. Ask Jarvis to search the web, read a file or check your email and watch the network light up.
        </p>
      ) : (
        <ol className="grid gap-1" aria-live="polite">
          <AnimatePresence initial={false}>
            {activity.slice(0, 30).map((event) => {
              const node = byId.get(event.node);
              const Icon = NODE_ICONS[event.node] ?? Share2;
              return (
                <motion.li
                  key={event.id}
                  layout="position"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-center gap-3 rounded-lg px-2 py-2 text-[13px]"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-surface-2">
                    {node?.logo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={node.logo} alt="" className="size-4 rounded-sm bg-white object-contain" />
                    ) : event.status === "error" ? (
                      <AlertCircle className="size-3.5 text-warning" />
                    ) : (
                      <Icon className="size-3.5 text-signal" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    <span className={cn(event.status === "error" && "text-warning")}>{event.label}</span>
                    {node && <span className="ml-2 text-subtle-foreground">{node.label}</span>}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-subtle-foreground" suppressHydrationWarning>
                    {formatRelative(event.createdAt)}
                  </span>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ol>
      )}
      </div>
    </section>
  );
}
