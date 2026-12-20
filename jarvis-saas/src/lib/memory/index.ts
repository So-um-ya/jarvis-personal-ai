import "server-only";
import { listRecentMessages } from "@/lib/db/messages";
import { getServerEnv } from "@/lib/env/server";
import type { SupabaseServerClient } from "@/lib/supabase/server";
import type { Message } from "@/types/api";

/**
 * Conversation memory. Version 1 is a sliding window of recent messages.
 * Long-term recall (e.g. pgvector similarity search over `messages`) can be
 * added here by filling `recalled` without changing any caller.
 */
export interface ConversationMemory {
  recent: Message[];
  recalled: Message[];
}

export async function loadConversationMemory(
  supabase: SupabaseServerClient,
  userId: string,
  conversationId: string,
): Promise<ConversationMemory> {
  const { APP_MAX_CONVERSATION_HISTORY } = getServerEnv();
  const recent = await listRecentMessages(
    supabase,
    userId,
    conversationId,
    APP_MAX_CONVERSATION_HISTORY,
  );
  return { recent, recalled: [] };
}

/** Plain-text transcript, used where the model takes context as instructions. */
export function formatTranscript(messages: Message[], assistantName: string) {
  return messages
    .map((m) => `${m.role === "user" ? "User" : assistantName}: ${m.content}`)
    .join("\n");
}
