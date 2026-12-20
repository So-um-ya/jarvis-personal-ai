"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client-api";
import {
  RealtimeConnection,
  type ConnectionState,
} from "@/lib/realtime/connection";
import type { RealtimeServerEvent } from "@/lib/realtime/events";
import { TurnTracker, type Turn } from "@/lib/realtime/turns";
import type { BrowserView, ToolStep, PreviewRef } from "@/types/api";
import type { MessageStore } from "./use-messages";

export type VoiceStatus =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "disconnected";

export interface AudioSnapshot {
  input: number;
  output: number;
  /** Spectrum of whichever side is currently active, if any. */
  spectrum: Uint8Array | null;
}

// Present-tense labels while a tool runs; the server returns the final label.
const RUNNING_LABELS: Record<string, { label: string; kind: ToolStep["kind"] }> = {
  web_search: { label: "Searching the web", kind: "search" },
  browser_open: { label: "Opening a page", kind: "browse" },
  browser_read: { label: "Reading the page", kind: "browse" },
  browser_click: { label: "Clicking through", kind: "browse" },
  browser_back: { label: "Going back", kind: "browse" },
  list_connected_apps: { label: "Checking your connected apps", kind: "apps" },
  list_files: { label: "Checking your files", kind: "files" },
  search_files: { label: "Searching your files", kind: "files" },
  read_file: { label: "Reading a file", kind: "files" },
  create_file: { label: "Saving a file", kind: "files" },
  start_workflow: { label: "Starting a workflow", kind: "workflow" },
  workflow_status: { label: "Checking workflows", kind: "workflow" },
  respond_to_workflow: { label: "Updating the workflow", kind: "workflow" },
  find_app_actions: { label: "Looking up app actions", kind: "apps" },
  get_app_action: { label: "Checking how to do that", kind: "apps" },
  run_app_action: { label: "Working in your app", kind: "apps" },
};

// Errors the client triggers harmlessly (e.g. interrupting when nothing plays).
const BENIGN_ERROR_CODES = new Set(["response_cancel_not_active", "conversation_already_has_active_response"]);

/** Tools the page runs itself (e.g. the workflow assistant's screen tools). */
export interface ClientTools {
  has: (name: string) => boolean;
  /** Returns the result for the model; throwing reports an error. */
  run: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  label: (name: string) => string;
}

interface Options {
  store: MessageStore;
  /** "workflows" starts the assistant docked on the Workflows pages. */
  sessionMode?: "default" | "workflows";
  clientTools?: ClientTools;
  ensureConversation: () => Promise<string>;
  onPersisted: (turn: Turn) => void;
  onBrowser: (view: BrowserView) => void;
  onError: (message: string) => void;
  /** A link the user has to open themselves (e.g. an app's sign-in), from a voice call. */
  onLink?: (link: { label: string; url: string }) => void;
  /** Something Jarvis wrote in an app, to show in the preview window. */
  onPreview?: (ref: PreviewRef) => void;
}

export function useRealtimeVoice(options: Options) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [userSpeaking, setUserSpeaking] = useState(false);
  /** What Jarvis is doing with its tools right now, e.g. "Searching the web". */
  const [activity, setActivity] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const connectionRef = useRef<RealtimeConnection | null>(null);
  const trackerRef = useRef<TurnTracker | null>(null);
  const conversationIdRef = useRef<string | null>(null);
  const persistChainRef = useRef<Promise<void>>(Promise.resolve());
  const speakingRef = useRef(false);
  // Tool steps wait here until the answer they led to starts, then travel with it.
  const pendingStepsRef = useRef<ToolStep[]>([]);
  const activityIdRef = useRef<string | null>(null);
  const turnStepsRef = useRef(new Map<string, ToolStep[]>());
  const runningCallsRef = useRef(new Set<string>());
  // A response is being generated; announcements wait until it finishes.
  const respondingRef = useRef(false);
  const announcePendingRef = useRef(false);
  const micMutedRef = useRef(micMuted);
  const speakerMutedRef = useRef(speakerMuted);

  // Keep the newest callbacks reachable from long-lived connection handlers.
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  const persist = useCallback((turn: Turn) => {
    const conversationId = conversationIdRef.current;
    if (!conversationId) return;
    persistChainRef.current = persistChainRef.current
      .then(() =>
        api.saveMessage(conversationId, {
          role: turn.role,
          content: turn.text.trim(),
          source: turn.source,
          interrupted: turn.interrupted || undefined,
          tools: turnStepsRef.current.get(turn.id),
        }),
      )
      .then(() => optionsRef.current.onPersisted(turn))
      .catch((err: Error) =>
        optionsRef.current.onError(`A message could not be saved: ${err.message}`),
      );
  }, []);

  const newTracker = useCallback(() => {
    const { store } = optionsRef.current;
    return new TurnTracker({
      update: (turn) =>
        store.upsert({
          id: turn.id,
          role: turn.role,
          content: turn.text,
          source: turn.source,
          createdAt: turn.createdAt,
          pending: !turn.final,
          interrupted: turn.interrupted,
          tools: turnStepsRef.current.get(turn.id),
        }),
      discard: (id) => store.remove(id),
      commit: persist,
    });
  }, [persist]);

  const teardown = useCallback((next: VoiceStatus) => {
    trackerRef.current?.completeAll();
    trackerRef.current = null;
    const connection = connectionRef.current;
    connectionRef.current = null;
    connection?.close();
    speakingRef.current = false;
    pendingStepsRef.current = [];
    activityIdRef.current = null;
    runningCallsRef.current.clear();
    respondingRef.current = false;
    announcePendingRef.current = false;
    setUserSpeaking(false);
    setActivity(null);
    setStatus(next);
  }, []);

  /** Shows a tool step in the transcript before Jarvis's answer exists. */
  const showStep = useCallback((step: ToolStep) => {
    const { store } = optionsRef.current;
    const steps = pendingStepsRef.current;
    const index = steps.findIndex((s) => s.id === step.id);
    pendingStepsRef.current = index === -1 ? [...steps, step] : steps.map((s, i) => (i === index ? step : s));
    activityIdRef.current ??= `activity-${crypto.randomUUID()}`;
    store.upsert({
      id: activityIdRef.current,
      role: "assistant",
      content: "",
      source: "voice",
      createdAt: new Date().toISOString(),
      pending: false,
      tools: pendingStepsRef.current,
    });
  }, []);

  /** Runs the model's function calls on the server and returns the results to the call. */
  const runToolCalls = useCallback(
    async (calls: { call_id: string; name: string; arguments: string }[]) => {
      const connection = connectionRef.current;
      const conversationId = conversationIdRef.current;
      if (!connection || !conversationId) return;

      setStatus("thinking");
      for (const call of calls) {
        const id = call.call_id;
        const local = optionsRef.current.clientTools;
        const running = local?.has(call.name)
          ? { label: local.label(call.name), kind: "workflow" as const }
          : (RUNNING_LABELS[call.name] ?? { label: "Working", kind: "apps" as const });
        setActivity(running.label);
        showStep({ id, name: call.name, kind: running.kind, label: running.label, status: "running" });
        let output: string;
        if (local?.has(call.name)) {
          // Screen tools run here, on the page the user is looking at.
          try {
            let args: Record<string, unknown> = {};
            try {
              args = JSON.parse(call.arguments || "{}");
            } catch {
              // Treat unparseable arguments as empty; the tool explains what it needs.
            }
            const result = await local.run(call.name, args);
            output = JSON.stringify(result ?? { done: true });
            showStep({ id, name: call.name, kind: "workflow", label: running.label.replace(/…$/, ""), status: "done" });
          } catch (err) {
            const message = err instanceof Error ? err.message : "That didn't work";
            output = JSON.stringify({ error: message });
            showStep({ id, name: call.name, kind: "workflow", label: running.label, detail: message, status: "error" });
          }
          runningCallsRef.current.delete(call.call_id);
          if (connectionRef.current !== connection) return;
          connection.send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: call.call_id, output } });
          continue;
        }
        try {
          const result = await api.executeTool(conversationId, call.name, call.arguments);
          showStep({ ...result.step, id });
          if (result.step.ref?.type === "preview") optionsRef.current.onPreview?.(result.step.ref);
          if (call.name === "connect_app") {
            try {
              const out = JSON.parse(result.output) as { link?: string; app?: string };
              if (out.link) optionsRef.current.onLink?.({ label: `Sign in to ${out.app ?? "the app"}`, url: out.link });
            } catch {
              // No link in the result.
            }
          }
          if (result.browser) optionsRef.current.onBrowser(result.browser);
          output = result.output;
        } catch (err) {
          const message = err instanceof Error ? err.message : "Tool failed";
          showStep({ id, name: call.name, kind: "apps", label: `${call.name} failed`, detail: message, status: "error" });
          output = JSON.stringify({ error: message });
        }
        runningCallsRef.current.delete(call.call_id);
        if (connectionRef.current !== connection) return;
        connection.send({
          type: "conversation.item.create",
          item: { type: "function_call_output", call_id: call.call_id, output },
        });
      }
      setActivity(null);
      connection.send({ type: "response.create" });
    },
    [showStep],
  );

  const handleEvent = useCallback(
    (event: RealtimeServerEvent) => {
      const tracker = trackerRef.current;
      if (!tracker) return;

      switch (event.type) {
        case "input_audio_buffer.speech_started":
          setUserSpeaking(true);
          if (!speakingRef.current) setStatus("listening");
          break;
        case "input_audio_buffer.speech_stopped":
          setUserSpeaking(false);
          setStatus("thinking");
          break;
        case "conversation.item.added": {
          const { item } = event;
          if (item.type !== "message" || (item.role !== "user" && item.role !== "assistant")) break;
          const typed = item.content?.find((c) => c.type === "input_text")?.text;
          if (item.role === "user" && typed) {
            tracker.add(item.id, "user", "text", typed, true);
          } else if (item.role === "assistant" && pendingStepsRef.current.length) {
            // The answer the tool steps led to: move the steps onto it.
            turnStepsRef.current.set(item.id, pendingStepsRef.current);
            pendingStepsRef.current = [];
            if (activityIdRef.current) optionsRef.current.store.remove(activityIdRef.current);
            activityIdRef.current = null;
            tracker.add(item.id, item.role, "voice");
          } else {
            tracker.add(item.id, item.role, "voice");
          }
          break;
        }
        case "conversation.item.input_audio_transcription.delta":
          tracker.append(event.item_id, event.delta, "user");
          break;
        case "conversation.item.input_audio_transcription.completed":
          tracker.complete(event.item_id, event.transcript);
          break;
        case "conversation.item.input_audio_transcription.failed":
          tracker.complete(event.item_id, "");
          break;
        case "response.created":
          respondingRef.current = true;
          if (!speakingRef.current) setStatus("thinking");
          break;
        case "response.output_audio_transcript.delta":
        case "response.output_text.delta":
          tracker.append(event.item_id, event.delta);
          break;
        case "response.output_audio_transcript.done":
          tracker.complete(event.item_id, event.transcript);
          break;
        case "response.output_text.done":
          tracker.complete(event.item_id, event.text);
          break;
        case "response.done": {
          respondingRef.current = false;
          const interrupted = event.response.status === "cancelled";
          const calls: { call_id: string; name: string; arguments: string }[] = [];
          for (const item of event.response.output ?? []) {
            if (item.type === "message") tracker.complete(item.id, undefined, interrupted);
            if (
              item.type === "function_call" &&
              item.call_id &&
              item.name &&
              !interrupted &&
              !runningCallsRef.current.has(item.call_id)
            ) {
              runningCallsRef.current.add(item.call_id);
              calls.push({ call_id: item.call_id, name: item.name, arguments: item.arguments ?? "{}" });
            }
          }
          if (calls.length) {
            void runToolCalls(calls);
            break;
          }
          if (event.response.status === "failed") {
            optionsRef.current.onError(
              event.response.status_details?.error?.message ?? "Jarvis could not respond.",
            );
          }
          if (!speakingRef.current) setStatus("listening");
          break;
        }
        case "output_audio_buffer.started":
          speakingRef.current = true;
          setStatus("speaking");
          break;
        case "output_audio_buffer.stopped":
        case "output_audio_buffer.cleared":
          speakingRef.current = false;
          setStatus("listening");
          // Something happened while Jarvis was talking: say it now.
          if (announcePendingRef.current && !respondingRef.current) {
            announcePendingRef.current = false;
            connectionRef.current?.send({ type: "response.create" });
          }
          break;
        case "error":
          if (!BENIGN_ERROR_CODES.has(event.error.code ?? "")) {
            optionsRef.current.onError(event.error.message);
          }
          break;
      }
    },
    [runToolCalls],
  );

  const start = useCallback(async () => {
    if (connectionRef.current || !audioRef.current) return;
    setError(null);
    setStatus("connecting");

    let greeting: string | null = null;
    const connection = new RealtimeConnection(audioRef.current, {
      onEvent: handleEvent,
      onStateChange: (state: ConnectionState) => {
        if (state === "lost" && connectionRef.current === connection) {
          setError("The connection to Jarvis was lost.");
          teardown("disconnected");
        }
      },
    });
    connectionRef.current = connection;
    trackerRef.current = newTracker();
    connection.setSpeakerMuted(speakerMutedRef.current);

    try {
      await connection.connect(async () => {
        const conversationId = await optionsRef.current.ensureConversation();
        conversationIdRef.current = conversationId;
        const session = await api.createRealtimeSession(conversationId, optionsRef.current.sessionMode ?? "default");
        greeting = session.greeting;
        return session;
      });
      if (connectionRef.current !== connection) return;
      connection.setMicrophoneEnabled(!micMutedRef.current);
      setStatus("listening");
      if (greeting) {
        connection.send({ type: "response.create", response: { instructions: greeting } });
      }
    } catch (err) {
      if (connectionRef.current !== connection) return;
      setError(err instanceof Error ? err.message : "Could not start the conversation.");
      teardown("idle");
    }
  }, [handleEvent, newTracker, teardown]);

  const stop = useCallback(() => teardown("idle"), [teardown]);

  const toggleMic = useCallback(() => {
    setMicMuted((muted) => {
      const next = !muted;
      micMutedRef.current = next;
      connectionRef.current?.setMicrophoneEnabled(!next);
      return next;
    });
  }, []);

  const toggleSpeaker = useCallback(() => {
    setSpeakerMuted((muted) => {
      const next = !muted;
      speakerMutedRef.current = next;
      connectionRef.current?.setSpeakerMuted(next);
      return next;
    });
  }, []);

  /** Stops the assistant mid-sentence (barge-in also does this automatically). */
  const interrupt = useCallback(() => {
    const connection = connectionRef.current;
    if (!connection) return;
    connection.send({ type: "response.cancel" });
    connection.send({ type: "output_audio_buffer.clear" });
  }, []);

  /** Sends a typed message into the live voice session. */
  const sendText = useCallback((text: string) => {
    const connection = connectionRef.current;
    if (!connection) return false;
    if (speakingRef.current) {
      connection.send({ type: "response.cancel" });
      connection.send({ type: "output_audio_buffer.clear" });
    }
    const sent = connection.send({
      type: "conversation.item.create",
      item: { type: "message", role: "user", content: [{ type: "input_text", text }] },
    });
    if (sent) connection.send({ type: "response.create" });
    return sent;
  }, []);

  /**
   * Gives the model a fact it didn't ask for (e.g. a workflow now needs
   * approval). With `speak`, Jarvis tells the user, after finishing any
   * sentence in progress.
   */
  const notify = useCallback((text: string, speak: boolean) => {
    const connection = connectionRef.current;
    if (!connection) return;
    connection.send({
      type: "conversation.item.create",
      item: { type: "message", role: "system", content: [{ type: "input_text", text }] },
    });
    if (!speak) return;
    if (speakingRef.current || respondingRef.current) {
      announcePendingRef.current = true;
    } else {
      connection.send({ type: "response.create" });
    }
  }, []);

  /** Live levels for the orb; called every animation frame, never re-renders. */
  const readAudio = useCallback((): AudioSnapshot => {
    const connection = connectionRef.current;
    if (!connection) return { input: 0, output: 0, spectrum: null };
    const input = micMutedRef.current ? 0 : (connection.inputMeter?.level() ?? 0);
    const output = connection.outputMeter?.level() ?? 0;
    const meter = speakingRef.current ? connection.outputMeter : connection.inputMeter;
    return { input, output, spectrum: meter?.spectrum() ?? null };
  }, []);

  useEffect(() => () => teardown("idle"), [teardown]);

  /** Callback ref for the hidden <audio> element that plays the assistant. */
  const attachAudio = useCallback((element: HTMLAudioElement | null) => {
    audioRef.current = element;
  }, []);

  const active = status !== "idle" && status !== "disconnected";

  return {
    status,
    error,
    active,
    micMuted,
    speakerMuted,
    userSpeaking,
    activity,
    attachAudio,
    start,
    stop,
    toggleMic,
    toggleSpeaker,
    interrupt,
    sendText,
    notify,
    readAudio,
  };
}

export type VoiceSession = Omit<ReturnType<typeof useRealtimeVoice>, "attachAudio">;
