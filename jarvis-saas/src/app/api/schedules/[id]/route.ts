import { NextResponse } from "next/server";
import { handler, parseBody, parseId } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { updateScheduleSchema } from "@/lib/validation";
import { deleteSchedule, updateSchedule } from "@/lib/workflows/schedules";

export const runtime = "nodejs";

/** Rename, change when it runs or its approvals, pause or resume. */
export const PATCH = handler(async (request: Request, ctx: RouteContext<"/api/schedules/[id]">) => {
  const id = parseId((await ctx.params).id, "Schedule");
  const { supabase, user } = await requireApiUser();
  const body = await parseBody(request, updateScheduleSchema);
  return NextResponse.json({ schedule: await updateSchedule(supabase, user.id, id, body) });
});

export const DELETE = handler(async (_request: Request, ctx: RouteContext<"/api/schedules/[id]">) => {
  const id = parseId((await ctx.params).id, "Schedule");
  const { supabase, user } = await requireApiUser();
  await deleteSchedule(supabase, user.id, id);
  return new NextResponse(null, { status: 204 });
});
