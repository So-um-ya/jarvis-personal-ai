import { NextResponse, type NextRequest } from "next/server";
import { handler, parseId } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { downloadUrl } from "@/lib/files";

export const runtime = "nodejs";

/** Redirects to a short-lived signed link; `?inline=1` opens (and streams) instead of downloading. */
export const GET = handler(async (request: NextRequest, ctx: RouteContext<"/api/files/[id]/download">) => {
  const id = parseId((await ctx.params).id, "File");
  const { supabase, user } = await requireApiUser();
  const inline = request.nextUrl.searchParams.get("inline") === "1";
  return NextResponse.redirect(await downloadUrl(supabase, user.id, id, inline), {
    headers: { "Cache-Control": "no-store" },
  });
});
