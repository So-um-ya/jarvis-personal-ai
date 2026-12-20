"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readError } from "@/lib/client-api";
import type { BrowserView, ReplyEvent, PreviewRef } from "@/types/api";
import type { MessageStore } from "./use-messages";

interface Options {
  store: MessageStore;
  ensureConversation: () => Promise<string>;
  onReplied: () => void;
  onBrowser: (view: BrowserView) => void;
  onError: (message: string) => void;
  /** Something Jarvis wrote in an app, to show in the preview window. */
  onPreview?: (ref: PreviewRef) => void;
}

/** Text turns over the streaming reply endpoint (NDJSON events). */
export function useTextChat(options: Options) {
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  const send = useCallback(async (content: string) => {
    if (abortRef.current) return;
    const { store, ensureConversation, onReplied, onBrowser, onError } = optionsRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);

    const now = new Date().toISOString();
    const userId = `local-user-${crypto.randomUUID()}`;
    const replyId = `local-reply-${crypto.randomUUID()}`;
    store.upsert({ id: userId, role: "user", content, source: "text", createdAt: now, pending: false });
    store.upsert({ id: replyId, role: "assistant", content: "", source: "text", createdAt: now, pending: true });

    let received = "";
    let streamError: string | null = null;
    const handle = (event: ReplyEvent) => {
      switch (event.type) {
        case "text":
          received += event.delta;
          store.append(replyId, event.delta);
          break;
        case "tool":
          store.step(replyId, event.step);
          if (event.step.status === "done" && event.step.ref?.type === "preview") optionsRef.current.onPreview?.(event.step.ref);
          break;
        case "browser":
          onBrowser(event.view);
          break;
        case "error":
          streamError = event.message;
          break;
      }
    };

    try {
      const conversationId = await ensureConversation();
      const response = await fetch(`/api/conversations/${conversationId}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-timezone": Intl.DateTimeFormat().resolvedOptions().timeZone },
        body: JSON.stringify({ content }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) throw await readError(response);

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (line.trim()) handle(JSON.parse(line) as ReplyEvent);
        }
        if (done) break;
      }
      if (streamError) throw new Error(streamError);
      store.patch(replyId, { pending: false });
    } catch (err) {
      const aborted = controller.signal.aborted;
      if (received.trim()) {
        store.patch(replyId, { pending: false, interrupted: true });
      } else {
        store.remove(replyId);
      }
      if (!aborted) {
        onError(err instanceof Error ? err.message : "Jarvis could not reply.");
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      onReplied();
    }
  }, []);

  const cancel = useCallback(() => abortRef.current?.abort(), []);

  useEffect(() => () => abortRef.current?.abort(), []);

  return { busy, send, cancel };
}
