import { NextResponse } from "next/server";
import { handler } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { listIntegrations } from "@/lib/integrations/composio";

export const runtime = "nodejs";

export const GET = handler(async () => {
  const { user } = await requireApiUser();
  return NextResponse.json({ integrations: await listIntegrations(user.id) });
});
