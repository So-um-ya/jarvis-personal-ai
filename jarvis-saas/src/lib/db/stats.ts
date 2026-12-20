import "server-only";
import { ApiError } from "@/lib/api";
import type { SupabaseServerClient } from "@/lib/supabase/server";

export interface UsageStats {
  conversations: number;
  messages: number;
  voiceMessages: number;
  textMessages: number;
  /** One entry per day, oldest first, in UTC. */
  daily: { date: string; voice: number; text: number }[];
}

const DAYS = 14;

export async function getUsageStats(
  supabase: SupabaseServerClient,
  userId: string,
): Promise<UsageStats> {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (DAYS - 1));

  const countMessages = (source?: "voice" | "text") => {
    let query = supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .neq("role", "system");
    if (source) query = query.eq("source", source);
    return query;
  };

  const [conversations, messages, voice, text, recent] = await Promise.all([
    supabase.from("conversations").select("id", { count: "exact", head: true }).eq("user_id", userId),
    countMessages(),
    countMessages("voice"),
    countMessages("text"),
    supabase
      .from("messages")
      .select("created_at, source")
      .eq("user_id", userId)
      .neq("role", "system")
      .gte("created_at", since.toISOString())
      .limit(10000),
  ]);

  const failed = [conversations, messages, voice, text, recent].find((r) => r.error);
  if (failed?.error) {
    console.error("[db] stats", failed.error.message);
    throw new ApiError(500, "database_error", "Could not load usage.");
  }

  const daily = Array.from({ length: DAYS }, (_, i) => {
    const day = new Date(since);
    day.setUTCDate(since.getUTCDate() + i);
    return { date: day.toISOString().slice(0, 10), voice: 0, text: 0 };
  });
  const byDate = new Map(daily.map((d) => [d.date, d]));
  for (const row of recent.data ?? []) {
    const bucket = byDate.get(row.created_at.slice(0, 10));
    if (bucket) bucket[row.source] += 1;
  }

  return {
    conversations: conversations.count ?? 0,
    messages: messages.count ?? 0,
    voiceMessages: voice.count ?? 0,
    textMessages: text.count ?? 0,
    daily,
  };
}
