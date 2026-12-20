"use client";

import { useCallback, useRef, useState } from "react";
import { useConversations } from "@/components/shell/conversations-provider";
import { api } from "@/lib/client-api";

/**
 * Creates the conversation on first use so empty chats are never stored.
 * With `syncUrl`, the address bar moves to /chat/<id> once it exists.
 */
export function useEnsureConversation(initialId: string | null, options: { syncUrl: boolean }) {
  const { add } = useConversations();
  const idRef = useRef(initialId);
  const pendingRef = useRef<Promise<string> | null>(null);
  const [conversationId, setConversationId] = useState(initialId);
  const { syncUrl } = options;

  const ensureConversation = useCallback(() => {
    if (idRef.current) return Promise.resolve(idRef.current);
    pendingRef.current ??= api
      .createConversation()
      .then((conversation) => {
        idRef.current = conversation.id;
        setConversationId(conversation.id);
        add(conversation);
        if (syncUrl) window.history.replaceState(null, "", `/chat/${conversation.id}`);
        return conversation.id;
      })
      .finally(() => {
        pendingRef.current = null;
      });
    return pendingRef.current;
  }, [add, syncUrl]);

  return { conversationId, ensureConversation };
}
