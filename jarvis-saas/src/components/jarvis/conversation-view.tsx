"use client";

import { AudioLines, MessageSquareText, PanelRightClose, PanelRightOpen, PhoneOff } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useConversations } from "@/components/shell/conversations-provider";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useEnsureConversation } from "@/hooks/use-ensure-conversation";
import { useMessages } from "@/hooks/use-messages";
import { useWorkflowVoiceUpdates } from "@/hooks/use-workflow-voice-updates";
import { useAccountUpdates } from "@/hooks/use-account-updates";
import { useOpenPageTool } from "@/hooks/use-open-page-tool";
import { useLinkPrompt } from "@/hooks/use-link-prompt";
import { usePreview } from "@/components/preview/preview";
import { useRealtimeVoice, type VoiceSession, type VoiceStatus } from "@/hooks/use-realtime-voice";
import { useTextChat } from "@/hooks/use-text-chat";
import { api } from "@/lib/client-api";
import type { ConversationMode } from "@/lib/constants";
import { greetingForHour } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { BrowserView, Message, UserFile } from "@/types/api";
import { useUploads } from "@/hooks/use-uploads";
import { attachmentLine } from "@/lib/upload";
import { BrowserPanel } from "./browser-panel";
import { Composer } from "./composer";
import { Orb } from "./orb";
import { StatusIndicator } from "./status-indicator";
import { Transcript } from "./transcript";
import { VoiceControls } from "./voice-controls";

interface ConversationViewProps {
  conversationId: string | null;
  initialMessages: Message[];
  assistantName: string;
  userName: string | null;
  preferredMode: ConversationMode;
  features: { voice: boolean; text: boolean; browser: boolean; apps: boolean };
  /** Files to start the conversation with (e.g. from "Ask Jarvis" on the Files page). */
  initialAttachments?: UserFile[];
  maxUploadMb: number;
}

export function ConversationView({
  conversationId: initialId,
  initialMessages,
  assistantName,
  userName,
  preferredMode,
  features,
  initialAttachments = [],
  maxUploadMb,
}: ConversationViewProps) {
  const conversations = useConversations();
  const store = useMessages(initialMessages);
  const [mode, setMode] = useState<ConversationMode>(
    !features.voice ? "text" : !features.text ? "voice" : preferredMode,
  );
  const [panelOpen, setPanelOpen] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);

  const { conversationId, ensureConversation } = useEnsureConversation(initialId, { syncUrl: true });
  const title = conversations.conversations.find((c) => c.id === conversationId)?.title;

  const onError = useCallback((message: string) => toast.error(message), []);

  // The user's live cloud browser, shown while Jarvis researches.
  const [browser, setBrowser] = useState<BrowserView | null>(null);
  const showBrowser = useCallback((view: BrowserView) => setBrowser(view), []);
  const closeBrowser = useCallback(() => {
    setBrowser(null);
    api.closeBrowser().catch((error: Error) => toast.error(error.message));
  }, []);

  // Pick up a browser that is still running (e.g. after a reload), then keep
  // checking so the window disappears when the session times out.
  const browserOpen = browser !== null;
  useEffect(() => {
    if (!features.browser) return;
    let cancelled = false;
    const sync = () =>
      api
        .getBrowser()
        .then((view) => {
          if (!cancelled) setBrowser((current) => (view ? { ...view, title: current?.title ?? null, pageUrl: view.pageUrl ?? current?.pageUrl ?? null } : null));
        })
        .catch(() => undefined);
    if (!browserOpen) void sync();
    const timer = browserOpen ? window.setInterval(sync, 20000) : undefined;
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [features.browser, browserOpen]);
  const refreshList = conversations.refresh;

  const openPage = useOpenPageTool();
  const onLink = useLinkPrompt();
  const preview = usePreview();
  const { attachAudio, ...voice } = useRealtimeVoice({
    onLink,
    onPreview: preview.openApp,
    clientTools: openPage,
    store,
    ensureConversation,
    onError,
    onBrowser: showBrowser,
    onPersisted: (turn) => {
      if (turn.role === "user" && !title) void refreshList();
    },
  });
  useWorkflowVoiceUpdates(voice.active, voice.notify);
  useAccountUpdates(voice.active, voice.notify);
  const text = useTextChat({
    onPreview: preview.openApp,
    store,
    ensureConversation,
    onError,
    onReplied: () => void refreshList(),
    onBrowser: showBrowser,
  });

  useEffect(() => {
    if (voice.error) toast.error(voice.error);
  }, [voice.error]);

  // "M" toggles the microphone during a call, unless the user is typing.
  const { active: voiceActive, toggleMic } = voice;
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, [contenteditable=true]")) return;
      if (event.key.toLowerCase() === "m" && !event.metaKey && !event.ctrlKey && voiceActive) {
        event.preventDefault();
        toggleMic();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [voiceActive, toggleMic]);

  // Files attached in the chat: uploaded straight away, referenced when sent.
  const uploads = useUploads({ maxBytes: maxUploadMb * 1024 * 1024, initial: initialAttachments });
  const [dragging, setDragging] = useState(false);
  const { add: addUploads, clear: clearUploads, ready: readyFiles } = uploads;

  const sendText = useCallback(
    (value: string) => {
      const content = [value, attachmentLine(readyFiles)].filter(Boolean).join("\n\n");
      if (!content) return;
      clearUploads();
      // While a call is live, typed messages go into the call so Jarvis answers aloud.
      if (voice.active && voice.status !== "connecting" && voice.sendText(content)) return;
      void text.send(content);
    },
    [voice, text, readyFiles, clearUploads],
  );

  const composer = features.text ? (
    <Composer
      onSend={sendText}
      onStop={text.cancel}
      busy={text.busy}
      placeholder={`Message ${assistantName}…`}
      attachments={uploads}
      hint={voice.active ? `${assistantName} will answer out loud while the call is live.` : undefined}
    />
  ) : null;

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => {
        if (!features.text || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!features.text) return;
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files.length) {
          addUploads([...e.dataTransfer.files]);
          if (mode === "voice") setPanelOpen(true);
        }
      }}
    >
      <audio ref={attachAudio} autoPlay hidden />
      {dragging && (
        <div className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-signal bg-background/80 backdrop-blur-sm">
          <p className="text-sm font-medium text-signal">Drop files to share them with {assistantName}</p>
        </div>
      )}

      <AnimatePresence>
        {browser && (
          <BrowserPanel
            key="browser"
            view={browser}
            busy={voice.activity !== null || text.busy}
            onClose={closeBrowser}
            className={cn(
              "fixed right-4 bottom-28 md:right-6",
              mode === "voice" && panelOpen && "lg:right-[404px]",
              mode === "text" && "bottom-32",
            )}
          />
        )}
      </AnimatePresence>

      <PageHeader title={title ?? (conversationId ? "Untitled conversation" : "New conversation")}>
        <StatusIndicator status={voice.status} className="max-sm:hidden" />
        {features.voice && features.text && <ModeToggle mode={mode} onChange={setMode} />}
        {mode === "voice" && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setPanelOpen((open) => !open)}
                aria-label={panelOpen ? "Hide transcript" : "Show transcript"}
                className="text-muted-foreground max-lg:hidden"
              >
                {panelOpen ? <PanelRightClose /> : <PanelRightOpen />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{panelOpen ? "Hide transcript" : "Show transcript"}</TooltipContent>
          </Tooltip>
        )}
      </PageHeader>

      {mode === "voice" ? (
        <div className="flex min-h-0 flex-1">
          <VoiceStage
            voice={voice}
            assistantName={assistantName}
            userName={userName}
            messages={store.messages}
            onShowTranscript={() => setSheetOpen(true)}
          />
          <AnimatePresence initial={false}>
            {panelOpen && (
              <motion.aside
                key="panel"
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: 380, opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={{ duration: 0.25, ease: [0.32, 0.72, 0, 1] }}
                className="hidden shrink-0 overflow-hidden border-l bg-surface-1 lg:block"
                aria-label="Transcript"
              >
                <div className="flex h-full w-[380px] flex-col">
                  <div className="flex h-11 items-center border-b px-4 font-mono text-[10.5px] tracking-[0.12em] text-subtle-foreground uppercase">
                    Transcript
                  </div>
                  <Transcript messages={store.messages} assistantName={assistantName} />
                  {composer && <div className="border-t p-3">{composer}</div>}
                </div>
              </motion.aside>
            )}
          </AnimatePresence>
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetContent side="bottom" className="h-[75dvh] gap-0 rounded-t-2xl p-0">
              <SheetHeader className="border-b">
                <SheetTitle className="font-mono text-[11px] font-normal tracking-[0.12em] text-subtle-foreground uppercase">
                  Transcript
                </SheetTitle>
              </SheetHeader>
              <Transcript messages={store.messages} assistantName={assistantName} />
              {composer && <div className="border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{composer}</div>}
            </SheetContent>
          </Sheet>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {voice.active && <LiveCallBar voice={voice} onOpenVoice={() => setMode("voice")} />}
          {store.messages.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
              <div data-theme="dark" className="w-28 rounded-full bg-background shadow-float">
                <Orb status={voice.status} readAudio={voice.readAudio} />
              </div>
              <Greeting userName={userName} />
              <p className="max-w-sm text-sm text-muted-foreground">
                Type a message to start. Switch to voice any time to keep talking in the same conversation.
              </p>
            </div>
          ) : (
            <Transcript messages={store.messages} assistantName={assistantName} variant="chat" />
          )}
          {composer && (
            <div className="mx-auto w-full max-w-3xl px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-6">
              {composer}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function VoiceStage({
  voice,
  assistantName,
  userName,
  messages,
  onShowTranscript,
}: {
  voice: VoiceSession;
  assistantName: string;
  userName: string | null;
  messages: { role: string; content: string; pending: boolean }[];
  onShowTranscript: () => void;
}) {
  // The latest line Jarvis is saying, shown as a live caption under the orb.
  const caption = voice.active
    ? [...messages].reverse().find((m) => m.role === "assistant" && m.content)?.content
    : undefined;

  return (
    <section
      data-theme="dark"
      className="bg-dots relative m-2 flex min-w-0 flex-1 flex-col items-center overflow-hidden rounded-2xl border px-6 text-foreground shadow-float sm:m-3"
      aria-label="Voice conversation"
    >
      <div className="flex w-full flex-1 flex-col items-center justify-center gap-6 pb-36">
        <div className="w-[min(72vw,22rem)] md:w-[min(42vh,26rem)]">
          <Orb status={voice.status} readAudio={voice.readAudio} />
        </div>
        <div className="flex max-w-xl flex-col items-center gap-2 text-center">
          {voice.status === "idle" ? (
            <Greeting userName={userName} />
          ) : (
            <p className="text-lg font-medium tracking-tight text-foreground">{assistantName}</p>
          )}
          <StatusLine voice={voice} />
          <AnimatePresence mode="wait">
            {caption && (
              <motion.p
                key={caption.slice(0, 24)}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="mt-2 line-clamp-3 max-w-lg text-[15px] leading-relaxed text-muted-foreground"
              >
                {caption.length > 240 ? `…${caption.slice(-240)}` : caption}
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 flex justify-center px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <VoiceControls voice={voice} onShowTranscript={onShowTranscript} />
      </div>
    </section>
  );
}

const STATUS_COPY: Record<VoiceStatus, string> = {
  idle: "Press the call button to start talking.",
  connecting: "Connecting securely…",
  listening: "Listening. Go ahead.",
  thinking: "Thinking…",
  speaking: "Speaking. Just talk to interrupt.",
  disconnected: "Connection lost. Press reconnect to continue.",
};

function StatusLine({ voice }: { voice: VoiceSession }) {
  let copy = STATUS_COPY[voice.status];
  if (voice.activity) copy = `${voice.activity}…`;
  else if (voice.status === "listening" && voice.micMuted) copy = "Your microphone is muted.";
  else if (voice.status === "listening" && voice.userSpeaking) copy = "Listening…";
  return (
    <p className={cn("text-sm text-muted-foreground", voice.status === "disconnected" && "text-destructive")}>
      {copy}
    </p>
  );
}

function Greeting({ userName }: { userName: string | null }) {
  return (
    <h1 className="text-2xl font-medium tracking-tight text-balance" suppressHydrationWarning>
      {greetingForHour(new Date().getHours())}
      {userName ? `, ${userName}` : ""}.
    </h1>
  );
}

function ModeToggle({ mode, onChange }: { mode: ConversationMode; onChange: (mode: ConversationMode) => void }) {
  return (
    <div role="radiogroup" aria-label="Conversation mode" className="flex h-8 items-center rounded-lg border bg-surface-1 p-0.5">
      {(
        [
          ["voice", "Voice", AudioLines],
          ["text", "Text", MessageSquareText],
        ] as const
      ).map(([value, label, Icon]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={mode === value}
          onClick={() => onChange(value)}
          className={cn(
            "relative flex h-full items-center gap-1.5 rounded-md px-2.5 text-[12.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            mode === value ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {mode === value && (
            <motion.span
              layoutId="mode-indicator"
              className="absolute inset-0 rounded-md bg-surface-3"
              transition={{ type: "spring", bounce: 0.15, duration: 0.35 }}
            />
          )}
          <Icon className="relative size-3.5" />
          <span className="relative max-sm:sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
}

function LiveCallBar({ voice, onOpenVoice }: { voice: VoiceSession; onOpenVoice: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b bg-signal-dim px-4 py-2 text-[13px] md:px-6">
      <button type="button" onClick={onOpenVoice} className="flex items-center gap-2 text-signal outline-none focus-visible:underline">
        <AudioLines className="size-4" />
        Voice call in progress
      </button>
      <Button size="sm" variant="ghost" onClick={voice.stop} className="text-muted-foreground">
        <PhoneOff /> End
      </Button>
    </div>
  );
}
