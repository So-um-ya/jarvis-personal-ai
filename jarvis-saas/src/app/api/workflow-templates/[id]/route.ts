import { NextResponse } from "next/server";
import { handler, parseId } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { deleteCustomTemplate } from "@/lib/workflows/template-store";

export const runtime = "nodejs";

/** Deletes one of the user's saved templates (built-ins can't be deleted). */
export const DELETE = handler(async (_request: Request, ctx: RouteContext<"/api/workflow-templates/[id]">) => {
  const id = parseId((await ctx.params).id, "Template");
  const { supabase, user } = await requireApiUser();
  await deleteCustomTemplate(supabase, user.id, id);
  return new NextResponse(null, { status: 204 });
});
