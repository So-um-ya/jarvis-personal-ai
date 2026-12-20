import "server-only";
import { getAppSnapshot, syncsApp } from "@/lib/context/account-context";
import { getIntegrationStatus } from "@/lib/env/server";
import { appActions, listIntegrations } from "@/lib/integrations/composio";
import type { SupabaseServerClient } from "@/lib/supabase/server";
import { listSchedules } from "@/lib/workflows/schedules";
import { listWorkflows } from "@/lib/workflows/store";
import { listTemplates } from "@/lib/workflows/template-store";
import type { AppPageData, AppActivityItem, ToolStep } from "@/types/api";
import { actionTitle, appInfo, appKeywords, mentionsApp } from "./app-info";

const DAYS = 30;

/** Did this tool step act on the app? */
function stepIsFor(step: ToolStep, slug: string) {
  if (step.ref?.type === "preview" && step.ref.app === slug) return true;
  return step.name === "run_app_action" && new RegExp(`\\b${slug.toUpperCase()}_`).test(step.label);
}

/**
 * Everything the app's page shows, from real state: the connection, what
 * Jarvis has read from the account, what it has done there (in chats and in
 * workflows), the actions it can take, and the workflows that use the app.
 * Returns null for an app this server doesn't offer.
 */
export async function getAppPage(supabase: SupabaseServerClient, userId: string, rawSlug: string): Promise<AppPageData | null> {
  const slug = rawSlug.toLowerCase();
  if (!getIntegrationStatus().apps) return null;
  // Throws (shown as an error on the page) when Composio can't be reached.
  const app = (await listIntegrations(userId)).find((a) => a.slug === slug);
  if (!app) return null;

  const keywords = appKeywords(slug, app.name);
  const since = new Date(Date.now() - DAYS * 86400_000).toISOString();
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [snapshot, messages, stepRows, usesToday, workflows, templates, schedules, actions] = await Promise.all([
    getAppSnapshot(supabase, userId, slug).catch(() => null),
    supabase
      .from("messages")
      .select("id, conversation_id, metadata, created_at")
      .eq("user_id", userId)
      .eq("role", "assistant")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(400),
    supabase
      .from("workflow_steps")
      .select("id, workflow_id, title, instructions, output, completed_at, updated_at")
      .eq("user_id", userId)
      .gte("updated_at", since)
      .order("updated_at", { ascending: false })
      .limit(400),
    supabase
      .from("tool_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("node", slug)
      .gte("created_at", startOfDay.toISOString()),
    listWorkflows(supabase, userId, 100).catch(() => []),
    listTemplates(supabase, userId).catch(() => []),
    listSchedules(supabase, userId).catch(() => []),
    app.status === "connected" ? appActions(slug).catch(() => []) : Promise.resolve([]),
  ]);

  // What Jarvis did in the app, from chats and calls...
  const activity: AppActivityItem[] = [];
  for (const message of messages.data ?? []) {
    const tools = ((message.metadata as { tools?: ToolStep[] } | null)?.tools ?? []).filter((t) => stepIsFor(t, slug));
    for (const t of tools) {
      activity.push({
        id: `${message.id}:${t.id}`,
        at: message.created_at,
        title: actionTitle(t.label, slug),
        detail: t.detail ?? null,
        status: t.status === "error" ? "error" : "done",
        source: { kind: "chat", href: `/chat/${message.conversation_id}` },
        ref: t.ref?.type === "preview" ? t.ref : null,
      });
    }
  }
  // ...and from workflow steps.
  const workflowIds = new Set<string>();
  for (const row of stepRows.data ?? []) {
    const output = (row.output ?? {}) as { tools?: ToolStep[] };
    const tools = (output.tools ?? []).filter((t) => stepIsFor(t, slug));
    if (tools.length || mentionsApp(`${row.title} ${row.instructions}`, keywords)) workflowIds.add(row.workflow_id);
    for (const t of tools) {
      activity.push({
        id: `${row.id}:${t.id}`,
        at: row.completed_at ?? row.updated_at,
        title: actionTitle(t.label, slug),
        detail: t.detail ?? null,
        status: t.status === "error" ? "error" : "done",
        source: { kind: "workflow", href: `/workflows/${row.workflow_id}`, title: row.title },
        ref: t.ref?.type === "preview" ? t.ref : null,
      });
    }
  }
  activity.sort((a, b) => b.at.localeCompare(a.at));

  return {
    app,
    snapshot,
    syncs: syncsApp(slug),
    usesToday: usesToday.count ?? 0,
    activity: activity.slice(0, 60),
    workflows: workflows.filter((w) => workflowIds.has(w.id) || mentionsApp(`${w.title} ${w.request}`, keywords)).slice(0, 20),
    templates: templates
      .filter((t) => t.apps.includes(slug) || mentionsApp([t.name, t.description, ...t.steps.map((s) => `${s.title} ${s.instructions}`)].join(" "), keywords))
      .map(({ id, name, description, steps, custom }) => ({ id, name, description, custom: Boolean(custom), steps: steps.map((s) => ({ agent: s.agent, title: s.title })) })),
    schedules: schedules.filter((s) => mentionsApp([s.name, s.request ?? "", ...(s.steps ?? []).map((x) => x.title)].join(" "), keywords)),
    actions,
    quick: appInfo(slug, app.name).quick,
  };
}
