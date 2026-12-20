import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, parseBody } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { readPreview } from "@/lib/previews";

export const runtime = "nodejs";

const refSchema = z.object({
  type: z.literal("preview"),
  app: z.string().min(1).max(64),
  kind: z.enum(["document", "sheet", "drive_file", "notion_page", "email", "event", "post", "link"]),
  id: z.string().max(300).optional(),
  url: z.string().max(2000).optional(),
  title: z.string().max(300).optional(),
  fields: z.record(z.string(), z.string().max(500)).optional(),
  body: z.string().max(20000).optional(),
});

/** Reads what Jarvis wrote back from the app, through the user's own connection. */
export const POST = handler(async (request: Request) => {
  const { user } = await requireApiUser();
  const ref = await parseBody(request, refSchema);
  return NextResponse.json({ preview: await readPreview(user.id, ref) }, { headers: { "Cache-Control": "no-store" } });
});
