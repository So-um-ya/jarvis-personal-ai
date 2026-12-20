import { NextResponse } from "next/server";
import { handler } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { getAssistantSettings } from "@/lib/db/settings";
import { getIntegrationStatus } from "@/lib/env/server";
import { AGENTS, availableAgents } from "@/lib/workflows/agents";
import type { OverviewResponse } from "@/types/api";
import type { AgentKind } from "@/types/database";

export const runtime = "nodejs";

/** Everything the post-login overview shows: Jarvis, its agents and their live state. */
export const GET = handler(async () => {
  const { supabase, user } = await requireApiUser();
  const settings = await getAssistantSettings(supabase, user.id);
  const status = getIntegrationStatus();
  const available = new Set(availableAgents(settings).map((a) => a.kind));

  const [steps, workflows] = await Promise.all([
    supabase.from("workflow_steps").select("agent, status, title").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(2000),
    supabase.from("workflows").select("status").eq("user_id", user.id).limit(2000),
  ]);
  const stepRows = steps.data ?? [];
  const workflowRows = workflows.data ?? [];

  const reasonFor = (kind: AgentKind) => {
    if (available.has(kind)) return null;
    if (kind === "research") return status.browser ? "Web browsing is turned off in Assistant settings" : "Web browsing isn't set up on this server";
    if (kind === "publisher") return status.apps ? "Connected apps are turned off in Assistant settings" : "Connected apps aren't set up on this server";
    return "Unavailable";
  };

  const body: OverviewResponse = {
    assistant: {
      name: settings.assistantName,
      voice: settings.voice,
      model: settings.realtimeModel,
      voiceEnabled: true,
      webEnabled: status.browser && settings.browserEnabled,
      appsEnabled: status.apps && settings.appsEnabled,
    },
    agents: (Object.keys(AGENTS) as AgentKind[]).map((kind) => ({
      kind,
      label: AGENTS[kind].label,
      role: AGENTS[kind].role,
      available: available.has(kind),
      reason: reasonFor(kind),
      working: stepRows.filter((s) => s.agent === kind && (s.status === "running" || s.status === "awaiting_approval")).map((s) => s.title).slice(0, 3),
      done: stepRows.filter((s) => s.agent === kind && s.status === "completed").length,
    })),
    workflows: {
      running: workflowRows.filter((w) => ["queued", "running", "planning", "waiting"].includes(w.status)).length,
      needsYou: workflowRows.filter((w) => w.status === "awaiting_approval" || w.status === "awaiting_plan_approval").length,
      completed: workflowRows.filter((w) => w.status === "completed").length,
      total: workflowRows.length,
    },
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
});
