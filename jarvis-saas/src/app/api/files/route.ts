import { NextResponse } from "next/server";
import { handler, parseBody } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { createUpload, listFiles } from "@/lib/files";
import { createUploadSchema } from "@/lib/validation";
import type { FileUploadTicket } from "@/types/api";

export const runtime = "nodejs";

export const GET = handler(async () => {
  const { supabase, user } = await requireApiUser();
  return NextResponse.json({ files: await listFiles(supabase, user.id) });
});

/**
 * Starts an upload: records the file and returns a one-time signed URL. The
 * browser sends the bytes straight to Supabase Storage, then calls /complete.
 */
export const POST = handler(async (request: Request) => {
  const { supabase, user } = await requireApiUser();
  const body = await parseBody(request, createUploadSchema);
  const ticket = await createUpload(supabase, user.id, body);
  return NextResponse.json<FileUploadTicket>(ticket, { status: 201 });
});
