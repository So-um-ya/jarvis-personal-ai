import { NextResponse } from "next/server";
import { handler, notFound, parseBody, parseId } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import {
  deleteConversation,
  getConversationWithMessages,
  updateConversationTitle,
} from "@/lib/db/conversations";
import { updateConversationSchema } from "@/lib/validation";

export const runtime = "nodejs";

export const GET = handler(
  async (_request: Request, ctx: RouteContext<"/api/conversations/[id]">) => {
    const id = parseId((await ctx.params).id);
    const { supabase, user } = await requireApiUser();
    const conversation = await getConversationWithMessages(supabase, user.id, id);
    if (!conversation) throw notFound("Conversation");
    return NextResponse.json({ conversation });
  },
);

export const PATCH = handler(
  async (request: Request, ctx: RouteContext<"/api/conversations/[id]">) => {
    const id = parseId((await ctx.params).id);
    const { supabase, user } = await requireApiUser();
    const { title } = await parseBody(request, updateConversationSchema);
    const conversation = await updateConversationTitle(supabase, user.id, id, title);
    return NextResponse.json({ conversation });
  },
);

export const DELETE = handler(
  async (_request: Request, ctx: RouteContext<"/api/conversations/[id]">) => {
    const id = parseId((await ctx.params).id);
    const { supabase, user } = await requireApiUser();
    await deleteConversation(supabase, user.id, id);
    return new NextResponse(null, { status: 204 });
  },
);
