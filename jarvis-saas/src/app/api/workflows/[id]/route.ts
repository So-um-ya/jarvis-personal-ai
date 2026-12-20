import { NextResponse } from "next/server";
import { handler, parseId } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { deleteWorkflow, getWorkflow } from "@/lib/workflows/store";

export const runtime = "nodejs";

export const GET = handler(async (_request: Request, ctx: RouteContext<"/api/workflows/[id]">) => {
  const id = parseId((await ctx.params).id, "Workflow");
  const { supabase, user } = await requireApiUser();
  return NextResponse.json({ workflow: await getWorkflow(supabase, user.id, id) }, { headers: { "Cache-Control": "no-store" } });
});

export const DELETE = handler(async (_request: Request, ctx: RouteContext<"/api/workflows/[id]">) => {
  const id = parseId((await ctx.params).id, "Workflow");
  const { supabase, user } = await requireApiUser();
  await deleteWorkflow(supabase, user.id, id);
  return new NextResponse(null, { status: 204 });
});
