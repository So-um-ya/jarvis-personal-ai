import { ApiError, handler, parseBody, parseId, requestTimezone } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { requireConversation } from "@/lib/db/conversations";
import { insertMessage } from "@/lib/db/messages";
import { firstName, getProfile } from "@/lib/db/profiles";
import { getAssistantSettings } from "@/lib/db/settings";
import { getServerEnv } from "@/lib/env/server";
import { loadAccountContext } from "@/lib/context/account-context";
import { loadConversationMemory } from "@/lib/memory";
import { runTextReply } from "@/lib/openai/chat";
import { buildInstructions } from "@/lib/openai/instructions";
import { loadConnectedApps, loadRecentFiles } from "@/lib/tools";
import { replySchema } from "@/lib/validation";
import type { ReplyEvent, ToolStep } from "@/types/api";

export const runtime = "nodejs";
// Research with several page visits can take a while.
export const maxDuration = 300;

/**
 * Text conversation turn: stores the user's message, streams the reply as
 * NDJSON events (text deltas, tool steps, browser updates), then stores the
 * reply with its tool activity (including partial replies when the client
 * stops early).
 */
export const POST = handler(
  async (request: Request, ctx: RouteContext<"/api/conversations/[id]/reply">) => {
    const conversationId = parseId((await ctx.params).id);
    const { supabase, user } = await requireApiUser();
    if (!getServerEnv().APP_ENABLE_TEXT_CHAT) {
      throw new ApiError(403, "text_disabled", "Text conversations are disabled.");
    }
    const { content } = await parseBody(request, replySchema);
    await requireConversation(supabase, user.id, conversationId);

    const userMessage = await insertMessage(supabase, {
      userId: user.id,
      conversationId,
      role: "user",
      content,
      source: "text",
    });

    const [settings, memory, profile] = await Promise.all([
      getAssistantSettings(supabase, user.id),
      loadConversationMemory(supabase, user.id, conversationId),
      getProfile(supabase, user),
    ]);
    const instructions = buildInstructions({
      settings,
      memory,
      modality: "text",
      userName: firstName(profile),
      connectedApps: await loadConnectedApps(user.id, settings),
      recentFiles: await loadRecentFiles(supabase, user.id),
      // Respect the user's switch: no account data when apps are turned off.
      accountContext: settings.appsEnabled ? await loadAccountContext(supabase, user.id) : "",
    });

    const encoder = new TextEncoder();
    const upstream = new AbortController();
    request.signal.addEventListener("abort", () => upstream.abort());

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: ReplyEvent) => {
          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
          } catch {
            // Client went away; keep going so the reply is still saved.
          }
        };

        let text = "";
        const steps = new Map<string, ToolStep>();
        let failed = false;
        try {
          for await (const event of runTextReply({
            instructions,
            history: [...memory.recalled, ...memory.recent],
            tools: { userId: user.id, settings, supabase, conversationId, timezone: requestTimezone(request) },
            signal: upstream.signal,
          })) {
            if (event.type === "text") text += event.delta;
            if (event.type === "tool") steps.set(event.step.id, event.step);
            send(event);
          }
        } catch (error) {
          failed = !upstream.signal.aborted;
          if (failed) {
            console.error("[reply] stream failed", error);
            send({ type: "error", message: "Jarvis could not finish this reply." });
          }
        }

        if (text.trim()) {
          try {
            await insertMessage(supabase, {
              userId: user.id,
              conversationId,
              role: "assistant",
              content: text.trim(),
              source: "text",
              metadata: {
                ...(failed || upstream.signal.aborted ? { interrupted: true } : {}),
                ...(steps.size ? { tools: [...steps.values()] } : {}),
              },
            });
          } catch (error) {
            console.error("[reply] could not save reply", error);
          }
        }
        controller.close();
      },
      cancel() {
        upstream.abort();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
        "X-User-Message-Id": userMessage.id,
      },
    });
  },
);
