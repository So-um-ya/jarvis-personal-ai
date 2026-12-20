"use client";

import { AudioLines, Sparkles, Zap } from "lucide-react";
import Link from "next/link";
import { useCallback, useImperativeHandle, useState, type Ref } from "react";
import { toast } from "sonner";
import { Composer } from "@/components/jarvis/composer";
import { Transcript } from "@/components/jarvis/transcript";
import { usePreview } from "@/components/preview/preview";
import { useConversations } from "@/components/shell/conversations-provider";
import { useEnsureConversation } from "@/hooks/use-ensure-conversation";
import { useMessages } from "@/hooks/use-messages";
import { useTextChat } from "@/hooks/use-text-chat";
import type { AppIntegration } from "@/types/api";

export interface AskHandle {
  /** Puts a request in the box (to finish typing), or sends it straight away. */
  ask: (text: string, send?: boolean) => void;
}

/**
 * A conversation with Jarvis about one app, right on its page. It's a normal
 * conversation (it appears in History and can continue by voice in Talk);
 * requests are tagged with the app so Jarvis acts in the right account.
 */
export function AskJarvis({
  ref,
  app,
  assistantName,
  quick,
}: {
  ref: Ref<AskHandle>;
  app: AppIntegration;
  assistantName: string;
  quick: string[];
}) {
  const store = useMessages([]);
  const { conversationId, ensureConversation } = useEnsureConversation(null, { syncUrl: false });
  const { refresh } = useConversations();
  const preview = usePreview();
  const onError = useCallback((message: string) => toast.error(message), []);
  const chat = useTextChat({
    store,
    ensureConversation,
    onError,
    onPreview: preview.openApp,
    onReplied: () => void refresh(),
    // The cloud browser has its own window on the Talk page.
    onBrowser: () => undefined,
  });
  const [draft, setDraft] = useState({ text: "", key: 0 });

  const send = useCallback(
    (text: string) => {
      const value = text.trim();
      if (!value) return;
      const mentions = value.toLowerCase().includes(app.name.toLowerCase()) || value.toLowerCase().includes(app.slug);
      void chat.send(mentions ? value : `In my ${app.name}: ${value}`);
    },
    [chat, app.name, app.slug],
  );

  useImperativeHandle(
    ref,
    () => ({
      ask: (text, now) => {
        if (now) send(text);
        else setDraft((d) => ({ text, key: d.key + 1 }));
      },
    }),
    [send],
  );

  return (
    <section aria-labelledby="ask-jarvis" className="flex h-[32rem] flex-col overflow-hidden rounded-2xl border bg-surface-1 shadow-raised lg:h-full">
      <header className="flex items-center gap-2 border-b px-4 py-3">
        <Sparkles className="size-4 text-signal" />
        <h2 id="ask-jarvis" className="min-w-0 flex-1 truncate text-[13px] font-medium">
          Ask {assistantName} about {app.name}
        </h2>
        {conversationId && (
          <Link
            href={`/chat/${conversationId}`}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] text-muted-foreground hover:bg-surface-2 hover:text-foreground"
            title="Continue this conversation in Talk (voice or text)"
          >
            <AudioLines className="size-3" /> Continue in Talk
          </Link>
        )}
      </header>

      {store.messages.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col justify-end gap-2 overflow-y-auto p-4">
          <p className="mb-1 text-[12.5px] text-muted-foreground">
            Anything you ask here happens in your {app.name} account. You’ll see a preview of whatever {assistantName} writes, and nothing is posted or sent without your yes.
          </p>
          {quick.slice(0, 4).map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => (q.endsWith("…") ? setDraft((d) => ({ text: q.replace(/…$/, " "), key: d.key + 1 })) : send(q))}
              className="flex items-center gap-2 rounded-xl border bg-surface-2/40 px-3 py-2 text-left text-[12.5px] outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Zap className="size-3.5 shrink-0 text-signal" /> {q}
            </button>
          ))}
        </div>
      ) : (
        <Transcript messages={store.messages} assistantName={assistantName} variant="panel" />
      )}

      <div className="border-t p-3">
        <Composer
          key={draft.key}
          defaultValue={draft.text}
          autoFocus={draft.key > 0}
          onSend={send}
          onStop={chat.cancel}
          busy={chat.busy}
          placeholder={`Ask about ${app.name}…`}
        />
      </div>
    </section>
  );
}
