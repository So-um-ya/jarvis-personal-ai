import { NextResponse } from "next/server";
import { handler, parseBody } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import {
  getAssistantSettings,
  getSettingsOptions,
  updateAssistantSettings,
} from "@/lib/db/settings";
import { updateSettingsSchema } from "@/lib/validation";

export const runtime = "nodejs";

export const GET = handler(async () => {
  const { supabase, user } = await requireApiUser();
  const settings = await getAssistantSettings(supabase, user.id);
  return NextResponse.json({ settings, options: getSettingsOptions() });
});

export const PATCH = handler(async (request: Request) => {
  const { supabase, user } = await requireApiUser();
  const patch = await parseBody(request, updateSettingsSchema);
  const settings = await updateAssistantSettings(supabase, user.id, patch);
  return NextResponse.json({ settings });
});
