import { NextResponse } from "next/server";
import { handler, parseBody } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { requireConversation } from "@/lib/db/conversations";
import { useTemplateSchema } from "@/lib/validation";
import { requireWorkflows } from "@/lib/workflows/guard";
import { createFromTemplate, getTemplate } from "@/lib/workflows/template-store";
import { wakeWorker } from "@/lib/workflows/worker";

export const runtime = "nodejs";

/** Sets up a workflow from a template, ready to review and edit (or to run). */
export const POST = handler(async (request: Request, ctx: RouteContext<"/api/workflow-templates/[id]/use">) => {
  requireWorkflows();
  const { id } = await ctx.params;
  const { supabase, user } = await requireApiUser();
  const body = await parseBody(request, useTemplateSchema);
  if (body.conversationId) await requireConversation(supabase, user.id, body.conversationId);
  const template = await getTemplate(supabase, user.id, decodeURIComponent(id).slice(0, 100));
  const workflow = await createFromTemplate(supabase, user.id, {
    template,
    inputs: body.inputs,
    mode: body.mode,
    fileIds: body.fileIds,
    timezone: body.timezone,
    conversationId: body.conversationId ?? null,
    run: body.run,
  });
  if (body.run) wakeWorker();
  return NextResponse.json({ workflow }, { status: 201 });
});
