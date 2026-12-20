"use client";

import { useCallback, useReducer } from "react";
import type { MessageSource } from "@/lib/constants";
import type { Message, ToolStep } from "@/types/api";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  source: MessageSource;
  createdAt: string;
  pending: boolean;
  interrupted?: boolean;
  tools?: ToolStep[];
}

type Action =
  | { type: "upsert"; message: ChatMessage }
  | { type: "append"; id: string; delta: string }
  | { type: "patch"; id: string; patch: Partial<ChatMessage> }
  | { type: "step"; id: string; step: ToolStep }
  | { type: "remove"; id: string };

function reducer(state: ChatMessage[], action: Action): ChatMessage[] {
  switch (action.type) {
    case "upsert": {
      const index = state.findIndex((m) => m.id === action.message.id);
      if (index === -1) return [...state, action.message];
      const next = state.slice();
      next[index] = action.message;
      return next;
    }
    case "append":
      return state.map((m) =>
        m.id === action.id ? { ...m, content: m.content + action.delta } : m,
      );
    case "patch":
      return state.map((m) => (m.id === action.id ? { ...m, ...action.patch } : m));
    case "step":
      return state.map((m) => {
        if (m.id !== action.id) return m;
        const tools = m.tools ?? [];
        const index = tools.findIndex((t) => t.id === action.step.id);
        return {
          ...m,
          tools: index === -1 ? [...tools, action.step] : tools.map((t, i) => (i === index ? action.step : t)),
        };
      });
    case "remove":
      return state.filter((m) => m.id !== action.id);
  }
}

const fromStored = (m: Message): ChatMessage => ({
  id: m.id,
  role: m.role === "assistant" ? "assistant" : "user",
  content: m.content,
  source: m.source,
  createdAt: m.createdAt,
  pending: false,
  tools: m.tools,
});

export function useMessages(initial: Message[]) {
  const [messages, dispatch] = useReducer(
    reducer,
    initial,
    (stored) => stored.filter((m) => m.role !== "system").map(fromStored),
  );

  const upsert = useCallback((message: ChatMessage) => dispatch({ type: "upsert", message }), []);
  const append = useCallback((id: string, delta: string) => dispatch({ type: "append", id, delta }), []);
  const patch = useCallback(
    (id: string, value: Partial<ChatMessage>) => dispatch({ type: "patch", id, patch: value }),
    [],
  );
  const step = useCallback((id: string, value: ToolStep) => dispatch({ type: "step", id, step: value }), []);
  const remove = useCallback((id: string) => dispatch({ type: "remove", id }), []);

  return { messages, upsert, append, patch, step, remove };
}

export type MessageStore = ReturnType<typeof useMessages>;
