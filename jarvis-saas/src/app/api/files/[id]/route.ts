import { NextResponse } from "next/server";
import { handler, parseId } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { deleteFile, getFile } from "@/lib/files";

export const runtime = "nodejs";

export const GET = handler(async (_request: Request, ctx: RouteContext<"/api/files/[id]">) => {
  const id = parseId((await ctx.params).id, "File");
  const { supabase, user } = await requireApiUser();
  return NextResponse.json({ file: await getFile(supabase, user.id, id) });
});

export const DELETE = handler(async (_request: Request, ctx: RouteContext<"/api/files/[id]">) => {
  const id = parseId((await ctx.params).id, "File");
  const { supabase, user } = await requireApiUser();
  await deleteFile(supabase, user.id, id);
  return new NextResponse(null, { status: 204 });
});
