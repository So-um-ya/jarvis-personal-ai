import "server-only";
import { ApiError, notFound } from "@/lib/api";
import { LIMITS } from "@/lib/constants";
import type { SupabaseServerClient } from "@/lib/supabase/server";
import type { Conversation, ConversationWithMessages } from "@/types/api";
import type { ConversationRow } from "@/types/database";
import { listMessages } from "./messages";

// Every query filters by user_id in addition to RLS, so a misconfigured
// policy can never leak another user's data through this layer.

function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function dbError(error: { message: string }): never {
  console.error("[db] conversations", error.message);
  throw new ApiError(500, "database_error", "Could not reach the database.");
}

export async function listConversations(
  supabase: SupabaseServerClient,
  userId: string,
  limit = 100,
): Promise<Conversation[]> {
  const { data, error } = await supabase
    .from("conversations")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (error) dbError(error);
  return data.map(toConversation);
}

async function getConversation(
  supabase: SupabaseServerClient,
  userId: string,
  id: string,
): Promise<Conversation | null> {
  const { data, error } = await supabase
    .from("conversations")
    .select("*")
    .eq("user_id", userId)
    .eq("id", id)
    .maybeSingle();
  if (error) dbError(error);
  return data ? toConversation(data) : null;
}

export async function requireConversation(
  supabase: SupabaseServerClient,
  userId: string,
  id: string,
) {
  const conversation = await getConversation(supabase, userId, id);
  if (!conversation) throw notFound("Conversation");
  return conversation;
}

export async function getConversationWithMessages(
  supabase: SupabaseServerClient,
  userId: string,
  id: string,
): Promise<ConversationWithMessages | null> {
  const conversation = await getConversation(supabase, userId, id);
  if (!conversation) return null;
  const messages = await listMessages(supabase, userId, id);
  return { ...conversation, messages };
}

export async function createConversation(
  supabase: SupabaseServerClient,
  userId: string,
  title?: string,
): Promise<Conversation> {
  const { data, error } = await supabase
    .from("conversations")
    .insert({ user_id: userId, title: title ?? null })
    .select("*")
    .single();
  if (error) dbError(error);
  return toConversation(data);
}

export async function updateConversationTitle(
  supabase: SupabaseServerClient,
  userId: string,
  id: string,
  title: string,
): Promise<Conversation> {
  const { data, error } = await supabase
    .from("conversations")
    .update({ title })
    .eq("user_id", userId)
    .eq("id", id)
    .select("*")
    .maybeSingle();
  if (error) dbError(error);
  if (!data) throw notFound("Conversation");
  return toConversation(data);
}

/** Names an untitled conversation after its first user message. */
export async function ensureConversationTitle(
  supabase: SupabaseServerClient,
  userId: string,
  id: string,
  firstUserMessage: string,
) {
  const title = deriveTitle(firstUserMessage);
  if (!title) return;
  const { error } = await supabase
    .from("conversations")
    .update({ title })
    .eq("user_id", userId)
    .eq("id", id)
    .is("title", null);
  if (error) console.error("[db] title", error.message);
}

function deriveTitle(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return null;
  const max = Math.min(60, LIMITS.conversationTitle);
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 30 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export async function deleteConversation(
  supabase: SupabaseServerClient,
  userId: string,
  id: string,
) {
  const { data, error } = await supabase
    .from("conversations")
    .delete()
    .eq("user_id", userId)
    .eq("id", id)
    .select("id");
  if (error) dbError(error);
  if (!data.length) throw notFound("Conversation");
}
