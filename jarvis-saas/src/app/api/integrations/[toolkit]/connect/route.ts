import { NextResponse } from "next/server";
import { handler } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { getServerEnv } from "@/lib/env/server";
import { createConnectLink } from "@/lib/integrations/composio";

export const runtime = "nodejs";

/**
 * Returns Composio's hosted sign-in link for the app. The user comes back to
 * /connections, or to the app's own page with ?return=app.
 */
export const POST = handler(
  async (request: Request, ctx: RouteContext<"/api/integrations/[toolkit]/connect">) => {
    const { toolkit } = await ctx.params;
    const { user } = await requireApiUser();
    const toAppPage = new URL(request.url).searchParams.get("return") === "app";
    const base = getServerEnv().NEXT_PUBLIC_APP_URL;
    const callback = toAppPage ? new URL(`/apps/${encodeURIComponent(toolkit.toLowerCase())}`, base) : new URL("/connections", base);
    callback.searchParams.set("app", toolkit);
    const redirectUrl = await createConnectLink(user.id, toolkit, callback.toString());
    return NextResponse.json({ redirectUrl });
  },
);
