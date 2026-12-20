"use client";

import { createContext, use, useCallback, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/client-api";
import type { Conversation } from "@/types/api";

interface ConversationsContextValue {
  conversations: Conversation[];
  add: (conversation: Conversation) => void;
  replace: (conversation: Conversation) => void;
  remove: (id: string) => void;
  refresh: () => Promise<void>;
}

const ConversationsContext = createContext<ConversationsContextValue | null>(null);

export function ConversationsProvider({
  initial,
  children,
}: {
  initial: Conversation[];
  children: ReactNode;
}) {
  const [conversations, setConversations] = useState(initial);

  const add = useCallback((conversation: Conversation) => {
    setConversations((list) => [conversation, ...list.filter((c) => c.id !== conversation.id)]);
  }, []);

  const replace = useCallback((conversation: Conversation) => {
    setConversations((list) => list.map((c) => (c.id === conversation.id ? conversation : c)));
  }, []);

  const remove = useCallback((id: string) => {
    setConversations((list) => list.filter((c) => c.id !== id));
  }, []);

  const refresh = useCallback(async () => {
    try {
      setConversations(await api.listConversations());
    } catch {
      // Keep the current list; the next refresh will catch up.
    }
  }, []);

  const value = useMemo(
    () => ({ conversations, add, replace, remove, refresh }),
    [conversations, add, replace, remove, refresh],
  );

  return <ConversationsContext value={value}>{children}</ConversationsContext>;
}

export function useConversations() {
  const value = use(ConversationsContext);
  if (!value) throw new Error("useConversations must be used inside ConversationsProvider");
  return value;
}
