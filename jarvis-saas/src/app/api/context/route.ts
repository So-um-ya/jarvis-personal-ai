import { NextResponse } from "next/server";
import { handler } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { accountContextStatus } from "@/lib/context/account-context";

export const runtime = "nodejs";

/** What Jarvis currently knows about each connected app, and when it last refreshed. */
export const GET = handler(async () => {
  const { supabase, user } = await requireApiUser();
  return NextResponse.json({ apps: await accountContextStatus(supabase, user.id) }, { headers: { "Cache-Control": "no-store" } });
});
