import { NextResponse } from "next/server";
import { ApiError, handler, parseBody } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { requireConversation } from "@/lib/db/conversations";
import { firstName, getProfile } from "@/lib/db/profiles";
import { getAssistantSettings } from "@/lib/db/settings";
import { getIntegrationStatus, getServerEnv } from "@/lib/env/server";
import { loadAccountContext } from "@/lib/context/account-context";
import { loadConversationMemory } from "@/lib/memory";
import { buildGreeting, buildInstructions } from "@/lib/openai/instructions";
import { loadConnectedApps, loadRecentFiles } from "@/lib/tools";
import { createRealtimeClientSecret } from "@/lib/openai/realtime";
import { realtimeSessionSchema } from "@/lib/validation";
import { COPILOT_INSTRUCTIONS, COPILOT_TOOLS } from "@/lib/workflows/copilot-tools";
import type { RealtimeSessionResponse } from "@/types/api";

export const runtime = "nodejs";

export const POST = handler(async (request: Request) => {
  const { supabase, user } = await requireApiUser();
  if (!getServerEnv().APP_ENABLE_VOICE) {
    throw new ApiError(403, "voice_disabled", "Voice conversations are disabled.");
  }

  const { conversationId, mode } = await parseBody(request, realtimeSessionSchema);
  const workflowsMode = mode === "workflows" && getIntegrationStatus().workflows;
  await requireConversation(supabase, user.id, conversationId);

  const [settings, memory, profile] = await Promise.all([
    getAssistantSettings(supabase, user.id),
    loadConversationMemory(supabase, user.id, conversationId),
    getProfile(supabase, user),
  ]);
  const userName = firstName(profile);
  const [connectedApps, recentFiles, accountContext] = await Promise.all([
    loadConnectedApps(user.id, settings),
    loadRecentFiles(supabase, user.id),
    settings.appsEnabled ? loadAccountContext(supabase, user.id) : Promise.resolve(""),
  ]);

  const base = buildInstructions({
    settings,
    memory,
    modality: "voice",
    userName,
    connectedApps,
    recentFiles,
    accountContext,
  });
  const instructions = workflowsMode ? `${base}\n\n${COPILOT_INSTRUCTIONS}` : base;
  // Response-level instructions replace the session's for that response,
  // so the greeting carries the full persona plus the greeting directive.
  const greeting = !settings.autoGreet
    ? null
    : workflowsMode
      ? `${instructions}\n\nGreet ${userName ?? "the user"} in one short sentence as their workflow assistant and ask what they'd like to build or open. Don't list features.`
      : `${instructions}\n\n${buildGreeting(memory.recent.length > 0, userName)}`;

  const session = await createRealtimeClientSecret(settings, instructions, greeting, workflowsMode ? COPILOT_TOOLS : []);
  return NextResponse.json<RealtimeSessionResponse>(session, {
    headers: { "Cache-Control": "no-store" },
  });
});
