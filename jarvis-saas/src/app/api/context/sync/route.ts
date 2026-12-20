import { NextResponse } from "next/server";
import { handler } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { syncAccountContext } from "@/lib/context/account-context";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Heartbeat from the open app (about once a minute): refreshes whichever
 * connected apps are due. Cheap when nothing is due.
 */
export const POST = handler(async (request: Request) => {
  const { user } = await requireApiUser();
  // ?force=1 refreshes everything now (the "Refresh now" button).
  const force = new URL(request.url).searchParams.get("force") === "1";
  const result = await syncAccountContext(user.id, { force });
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
});
