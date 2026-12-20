import { NextResponse } from "next/server";
import { handler, parseBody, parseId } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { workflowActionSchema } from "@/lib/validation";
import { applyWorkflowAction } from "@/lib/workflows/actions";
import { requireWorkflows } from "@/lib/workflows/guard";
import { getWorkflow } from "@/lib/workflows/store";

export const runtime = "nodejs";

/** Approve, edit, regenerate, skip, change mode, retry or cancel. */
export const POST = handler(async (request: Request, ctx: RouteContext<"/api/workflows/[id]/actions">) => {
  requireWorkflows();
  const id = parseId((await ctx.params).id, "Workflow");
  const { supabase, user } = await requireApiUser();
  const body = await parseBody(request, workflowActionSchema);
  await applyWorkflowAction(supabase, user.id, id, body);
  return NextResponse.json({ workflow: await getWorkflow(supabase, user.id, id) });
});
