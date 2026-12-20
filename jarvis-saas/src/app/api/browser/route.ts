import { NextResponse } from "next/server";
import { handler } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { closeBrowser, getBrowserView } from "@/lib/integrations/browserbase";

export const runtime = "nodejs";

/** The signed-in user's live browser, if one is running. */
export const GET = handler(async () => {
  const { user } = await requireApiUser();
  return NextResponse.json({ browser: getBrowserView(user.id) }, { headers: { "Cache-Control": "no-store" } });
});

/** Ends the user's browser session on Browserbase. */
export const DELETE = handler(async () => {
  const { user } = await requireApiUser();
  await closeBrowser(user.id);
  return new NextResponse(null, { status: 204 });
});
