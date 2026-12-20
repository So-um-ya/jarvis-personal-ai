import { NextResponse, type NextRequest } from "next/server";
import { handler, parseId } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { readFile } from "@/lib/files";

export const runtime = "nodejs";

const PREVIEW_CHUNK = 60000;

/** The text Jarvis extracted from a file, in large pages, for the in-app preview. */
export const GET = handler(async (request: NextRequest, ctx: RouteContext<"/api/files/[id]/content">) => {
  const id = parseId((await ctx.params).id, "File");
  const { supabase, user } = await requireApiUser();
  const part = Math.max(1, Number(request.nextUrl.searchParams.get("part")) || 1);
  const result = await readFile(supabase, user.id, id, part, PREVIEW_CHUNK);
  return NextResponse.json(result, { headers: { "Cache-Control": "private, max-age=60" } });
});
