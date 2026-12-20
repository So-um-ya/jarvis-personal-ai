import "server-only";
import { getAssistantSettings } from "@/lib/db/settings";
import { getClientFeatures, getIntegrationStatus } from "@/lib/env/server";
import { listIntegrations } from "@/lib/integrations/composio";
import type { SupabaseServerClient } from "@/lib/supabase/server";
import { activeAgents } from "@/lib/workflows/store";
import type { ActivityEvent, NetworkNode } from "@/types/api";

/**
 * Everything the network view shows, built from real state: which
 * capabilities are configured and enabled, which apps are connected, and
 * how each one has actually been used.
 */
export async function getNetwork(supabase: SupabaseServerClient, userId: string) {
  const features = getClientFeatures();
  const integrationStatus = getIntegrationStatus();
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();

  const [settings, events, messagesToday, conversations, files, integrations, busyAgents] = await Promise.all([
    getAssistantSettings(supabase, userId),
    supabase
      .from("tool_events")
      .select("id, node, label, status, created_at")
      .eq("user_id", userId)
      .gte("created_at", weekAgo)
      .order("created_at", { ascending: false })
      .limit(3000),
    supabase
      .from("messages")
      .select("source, created_at")
      .eq("user_id", userId)
      .eq("role", "user")
      .gte("created_at", startOfDay.toISOString())
      .limit(5000),
    supabase.from("conversations").select("id", { count: "exact", head: true }).eq("user_id", userId),
    supabase.from("files").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "ready"),
    integrationStatus.apps ? listIntegrations(userId).catch(() => null) : Promise.resolve(null),
    activeAgents(supabase, userId),
  ]);

  // Missing tables (schema not applied yet) simply mean "no activity".
  const eventRows = events.error ? [] : events.data;
  const usage = new Map<string, { today: number; last: string | null }>();
  const bump = (node: string, at: string) => {
    const entry = usage.get(node) ?? { today: 0, last: null };
    if (new Date(at) >= startOfDay) entry.today += 1;
    if (!entry.last || at > entry.last) entry.last = at;
    usage.set(node, entry);
  };
  for (const e of eventRows) bump(e.node, e.created_at);
  for (const m of messagesToday.error ? [] : messagesToday.data) {
    bump(m.source === "voice" ? "voice" : "text", m.created_at);
    bump("memory", m.created_at);
  }
  const stats = (id: string) => ({ usesToday: usage.get(id)?.today ?? 0, lastUsedAt: usage.get(id)?.last ?? null });

  const fileCount = files.error ? null : (files.count ?? 0);
  const conversationCount = conversations.count ?? 0;

  const core: NetworkNode[] = [
    {
      id: "voice",
      label: "Voice",
      ring: "core",
      icon: "voice",
      logo: null,
      status: features.voice ? "active" : "off",
      detail: features.voice ? "Real-time calls" : "Disabled",
      href: "/chat",
      ...stats("voice"),
    },
    {
      id: "text",
      label: "Chat",
      ring: "core",
      icon: "text",
      logo: null,
      status: features.text ? "active" : "off",
      detail: features.text ? "Text conversations" : "Disabled",
      href: "/chat",
      ...stats("text"),
    },
    {
      id: "memory",
      label: "Memory",
      ring: "core",
      icon: "memory",
      logo: null,
      status: "active",
      detail: `${conversationCount} conversation${conversationCount === 1 ? "" : "s"}`,
      href: "/chat",
      ...stats("memory"),
    },
    {
      id: "files",
      label: "Files",
      ring: "core",
      icon: "files",
      logo: null,
      status: fileCount === null ? "off" : "active",
      detail: fileCount === null ? "Run supabase/schema.sql" : `${fileCount} file${fileCount === 1 ? "" : "s"}`,
      href: "/files",
      ...stats("files"),
    },
    {
      id: "browser",
      label: "Web",
      ring: "core",
      icon: "browser",
      logo: null,
      status: !integrationStatus.browser ? "off" : settings.browserEnabled ? "active" : "off",
      detail: !integrationStatus.browser ? "Not configured" : settings.browserEnabled ? "Search & browse" : "Turned off",
      href: "/connections",
      ...stats("browser"),
    },
  ];

  const appsOn = integrationStatus.apps && settings.appsEnabled;
  const apps: NetworkNode[] = (integrations ?? []).map((app) => ({
    id: app.slug,
    label: app.name,
    ring: "app",
    icon: "app",
    logo: app.logo,
    status: !appsOn ? "off" : app.status === "connected" ? "active" : "available",
    detail: !appsOn
      ? "Apps turned off"
      : app.status === "connected"
        ? "Connected"
        : app.status === "expired"
          ? "Needs reconnecting"
          : "Not connected",
    // Each app has its own page (connected or not: it offers to connect).
    href: `/apps/${app.slug}`,
    ...stats(app.slug),
  }));

  const recent: ActivityEvent[] = eventRows.slice(0, 12).map((e) => ({
    id: e.id,
    node: e.node,
    label: e.label ?? e.node,
    status: e.status,
    createdAt: e.created_at,
  }));

  // Agents are added on the client so they can come and go live.
  return { nodes: [...core, ...apps], recent, agentSteps: busyAgents };
}


