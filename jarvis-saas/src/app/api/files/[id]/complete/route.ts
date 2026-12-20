import { NextResponse } from "next/server";
import { handler, parseId } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { processUpload } from "@/lib/files";

export const runtime = "nodejs";
// Large PDFs, OCR and audio transcription can take a while.
export const maxDuration = 300;

/** Reads the uploaded file and stores its text so Jarvis can use it. */
export const POST = handler(async (_request: Request, ctx: RouteContext<"/api/files/[id]/complete">) => {
  const id = parseId((await ctx.params).id, "File");
  const { supabase, user } = await requireApiUser();
  return NextResponse.json({ file: await processUpload(supabase, user.id, id) });
});
