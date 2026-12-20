import { NextResponse } from "next/server";
import { handler, parseBody } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { saveTemplateSchema } from "@/lib/validation";
import { requireWorkflows } from "@/lib/workflows/guard";
import { listTemplates, saveTemplateFromSteps, saveTemplateFromWorkflow } from "@/lib/workflows/template-store";

export const runtime = "nodejs";

/** Built-in templates plus the ones the user saved. */
export const GET = handler(async () => {
  const { supabase, user } = await requireApiUser();
  return NextResponse.json({ templates: await listTemplates(supabase, user.id) }, { headers: { "Cache-Control": "no-store" } });
});

/** Saves a workflow's plan, or steps from the builder, as a reusable template. */
export const POST = handler(async (request: Request) => {
  requireWorkflows();
  const { supabase, user } = await requireApiUser();
  const body = await parseBody(request, saveTemplateSchema);
  const template = "workflowId" in body ? await saveTemplateFromWorkflow(supabase, user.id, body) : await saveTemplateFromSteps(supabase, user.id, body);
  return NextResponse.json({ template }, { status: 201 });
});
