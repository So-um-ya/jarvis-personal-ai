import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import type { ActivityEvent } from "@/types/api";

export const runtime = "nodejs";

/**
 * Activity since a timestamp. The network view uses this only when Supabase
 * Realtime is unavailable, as a polling fallback.
 */
export const GET = handler(async (request: NextRequest) => {
  const { supabase, user } = await requireApiUser();
  const sinceParam = request.nextUrl.searchParams.get("since");
  const since = sinceParam && !Number.isNaN(Date.parse(sinceParam)) ? sinceParam : new Date(Date.now() - 60000).toISOString();

  const [events, messages] = await Promise.all([
    supabase
      .from("tool_events")
      .select("id, node, label, status, created_at")
      .eq("user_id", user.id)
      .gt("created_at", since)
      .order("created_at", { ascending: true })
      .limit(100),
    supabase
      .from("messages")
      .select("id, source, created_at")
      .eq("user_id", user.id)
      .eq("role", "user")
      .gt("created_at", since)
      .order("created_at", { ascending: true })
      .limit(100),
  ]);

  const activity: ActivityEvent[] = [
    ...(events.error ? [] : events.data).map((e) => ({
      id: e.id,
      node: e.node,
      label: e.label ?? e.node,
      status: e.status,
      createdAt: e.created_at,
    })),
    ...(messages.error ? [] : messages.data).map((m) => ({
      id: m.id,
      node: m.source === "voice" ? "voice" : "text",
      label: m.source === "voice" ? "You spoke to Jarvis" : "You messaged Jarvis",
      status: "done" as const,
      createdAt: m.created_at,
    })),
  ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return NextResponse.json({ activity }, { headers: { "Cache-Control": "no-store" } });
});
