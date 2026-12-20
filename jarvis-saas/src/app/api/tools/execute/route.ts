import { NextResponse } from "next/server";
import { handler, parseBody, requestTimezone } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { requireConversation } from "@/lib/db/conversations";
import { getAssistantSettings } from "@/lib/db/settings";
import { executeTool } from "@/lib/tools";
import { executeToolSchema } from "@/lib/validation";
import type { ToolExecutionResponse } from "@/types/api";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * Executes a tool call requested by the Realtime model during a voice call.
 * The browser relays the call here; identity and permissions come from the
 * session, and the tool re-validates its own arguments.
 */
export const POST = handler(async (request: Request) => {
  const { supabase, user } = await requireApiUser();
  const body = await parseBody(request, executeToolSchema);
  await requireConversation(supabase, user.id, body.conversationId);
  const settings = await getAssistantSettings(supabase, user.id);

  const result = await executeTool(
    { userId: user.id, settings, supabase, conversationId: body.conversationId, timezone: requestTimezone(request) },
    { id: crypto.randomUUID(), name: body.name, arguments: body.arguments },
  );
  return NextResponse.json<ToolExecutionResponse>(result, {
    headers: { "Cache-Control": "no-store" },
  });
});
