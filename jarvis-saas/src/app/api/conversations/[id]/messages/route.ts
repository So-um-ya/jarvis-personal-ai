import { NextResponse } from "next/server";
import { handler, parseBody, parseId } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { requireConversation } from "@/lib/db/conversations";
import { insertMessage } from "@/lib/db/messages";
import { createMessageSchema } from "@/lib/validation";

export const runtime = "nodejs";

/** Persists a finished voice turn (user transcript or assistant transcript). */
export const POST = handler(
  async (
    request: Request,
    ctx: RouteContext<"/api/conversations/[id]/messages">,
  ) => {
    const conversationId = parseId((await ctx.params).id);
    const { supabase, user } = await requireApiUser();
    const body = await parseBody(request, createMessageSchema);
    await requireConversation(supabase, user.id, conversationId);

    const message = await insertMessage(supabase, {
      userId: user.id,
      conversationId,
      role: body.role,
      content: body.content,
      source: body.source,
      metadata: {
        ...(body.interrupted ? { interrupted: true } : {}),
        ...(body.tools?.length ? { tools: body.tools } : {}),
      },
    });
    return NextResponse.json({ message }, { status: 201 });
  },
);
