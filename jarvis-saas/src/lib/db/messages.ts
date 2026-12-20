import "server-only";
import { ApiError } from "@/lib/api";
import type { MessageRole, MessageSource } from "@/lib/constants";
import type { SupabaseServerClient } from "@/lib/supabase/server";
import type { Message, ToolStep } from "@/types/api";
import type { MessageRow } from "@/types/database";
import { ensureConversationTitle } from "./conversations";

function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    source: row.source,
    createdAt: row.created_at,
    ...(toolsOf(row.metadata) ? { tools: toolsOf(row.metadata) } : {}),
  };
}

function toolsOf(metadata: MessageRow["metadata"]): ToolStep[] | undefined {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return undefined;
  const tools = (metadata as { tools?: unknown }).tools;
  return Array.isArray(tools) && tools.length ? (tools as ToolStep[]) : undefined;
}

function dbError(error: { message: string }): never {
  console.error("[db] messages", error.message);
  throw new ApiError(500, "database_error", "Could not reach the database.");
}

export async function listMessages(
  supabase: SupabaseServerClient,
  userId: string,
  conversationId: string,
  limit = 500,
): Promise<Message[]> {
  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) dbError(error);
  return data.map(toMessage);
}

/** The most recent `limit` messages, returned oldest-first. */
export async function listRecentMessages(
  supabase: SupabaseServerClient,
  userId: string,
  conversationId: string,
  limit: number,
): Promise<Message[]> {
  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .in("role", ["user", "assistant"])
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) dbError(error);
  return data.reverse().map(toMessage);
}

export async function insertMessage(
  supabase: SupabaseServerClient,
  input: {
    userId: string;
    conversationId: string;
    role: MessageRole;
    content: string;
    source: MessageSource;
    metadata?: { interrupted?: boolean; tools?: ToolStep[] };
  },
): Promise<Message> {
  const { data, error } = await supabase
    .from("messages")
    .insert({
      user_id: input.userId,
      conversation_id: input.conversationId,
      role: input.role,
      content: input.content,
      source: input.source,
      metadata: (input.metadata ?? {}) as MessageRow["metadata"],
    })
    .select("*")
    .single();
  if (error) dbError(error);

  if (input.role === "user") {
    await ensureConversationTitle(
      supabase,
      input.userId,
      input.conversationId,
      input.content,
    );
  }
  return toMessage(data);
}
