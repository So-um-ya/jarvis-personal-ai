import { NextResponse } from "next/server";
import { handler, parseBody } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { createCustomWorkflowSchema } from "@/lib/validation";
import { requireWorkflows } from "@/lib/workflows/guard";
import { createFromSteps } from "@/lib/workflows/template-store";
import { wakeWorker } from "@/lib/workflows/worker";

export const runtime = "nodejs";

/** Creates a workflow from steps arranged in the workflow builder. */
export const POST = handler(async (request: Request) => {
  requireWorkflows();
  const { supabase, user } = await requireApiUser();
  const body = await parseBody(request, createCustomWorkflowSchema);
  const workflow = await createFromSteps(supabase, user.id, body);
  if (body.run) wakeWorker();
  return NextResponse.json({ workflow }, { status: 201 });
});
