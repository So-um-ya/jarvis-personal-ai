import { NextResponse } from "next/server";
import { handler, parseBody } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { createConversation, listConversations } from "@/lib/db/conversations";
import { createConversationSchema } from "@/lib/validation";

export const runtime = "nodejs";

export const GET = handler(async () => {
  const { supabase, user } = await requireApiUser();
  const conversations = await listConversations(supabase, user.id);
  return NextResponse.json({ conversations });
});

export const POST = handler(async (request: Request) => {
  const { supabase, user } = await requireApiUser();
  const { title } = await parseBody(request, createConversationSchema);
  const conversation = await createConversation(supabase, user.id, title);
  return NextResponse.json({ conversation }, { status: 201 });
});
