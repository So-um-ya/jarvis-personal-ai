import { NextResponse } from "next/server";
import { handler, parseBody } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { requireConversation } from "@/lib/db/conversations";
import { createWorkflowSchema } from "@/lib/validation";
import { requireWorkflows } from "@/lib/workflows/guard";
import { createWorkflow, listWorkflows } from "@/lib/workflows/store";
import { wakeWorker } from "@/lib/workflows/worker";

export const runtime = "nodejs";

export const GET = handler(async () => {
  const { supabase, user } = await requireApiUser();
  return NextResponse.json({ workflows: await listWorkflows(supabase, user.id) });
});

/** Creates a workflow; the background worker plans and runs it. */
export const POST = handler(async (request: Request) => {
  requireWorkflows();
  const { supabase, user } = await requireApiUser();
  const body = await parseBody(request, createWorkflowSchema);
  // The worker posts results into this conversation, so it must be the caller's.
  if (body.conversationId) await requireConversation(supabase, user.id, body.conversationId);
  const workflow = await createWorkflow(supabase, {
    userId: user.id,
    request: body.request,
    mode: body.mode,
    fileIds: body.fileIds,
    timezone: body.timezone,
    conversationId: body.conversationId ?? null,
  });
  wakeWorker();
  return NextResponse.json({ workflow }, { status: 201 });
});
