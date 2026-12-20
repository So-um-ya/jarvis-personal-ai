import { NextResponse } from "next/server";
import { handler, parseBody } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { createScheduleSchema } from "@/lib/validation";
import { requireWorkflows } from "@/lib/workflows/guard";
import { createSchedule, listSchedules } from "@/lib/workflows/schedules";

export const runtime = "nodejs";

export const GET = handler(async () => {
  const { supabase, user } = await requireApiUser();
  return NextResponse.json({ schedules: await listSchedules(supabase, user.id) }, { headers: { "Cache-Control": "no-store" } });
});

/** Schedules a workflow: once, or on repeat. */
export const POST = handler(async (request: Request) => {
  requireWorkflows();
  const { supabase, user } = await requireApiUser();
  const body = await parseBody(request, createScheduleSchema);
  const schedule = await createSchedule(supabase, user.id, body);
  return NextResponse.json({ schedule }, { status: 201 });
});
