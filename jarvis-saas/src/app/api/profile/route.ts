import { NextResponse } from "next/server";
import { handler, parseBody } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { getProfile, updateProfile } from "@/lib/db/profiles";
import { updateProfileSchema } from "@/lib/validation";

export const runtime = "nodejs";

export const GET = handler(async () => {
  const { supabase, user } = await requireApiUser();
  return NextResponse.json({ profile: await getProfile(supabase, user) });
});

export const PATCH = handler(async (request: Request) => {
  const { supabase, user } = await requireApiUser();
  const patch = await parseBody(request, updateProfileSchema);
  const profile = await updateProfile(supabase, user, patch);
  return NextResponse.json({ profile });
});
