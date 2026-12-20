import { NextResponse } from "next/server";
import { handler, parseId } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { requireWorkflows } from "@/lib/workflows/guard";
import { runScheduleNow } from "@/lib/workflows/schedules";
import { wakeWorker } from "@/lib/workflows/worker";

export const runtime = "nodejs";

/** Runs a schedule now, without changing its next time. */
export const POST = handler(async (_request: Request, ctx: RouteContext<"/api/schedules/[id]/run">) => {
  requireWorkflows();
  const id = parseId((await ctx.params).id, "Schedule");
  const { supabase, user } = await requireApiUser();
  const workflow = await runScheduleNow(supabase, user.id, id);
  wakeWorker();
  return NextResponse.json({ workflow }, { status: 201 });
});
