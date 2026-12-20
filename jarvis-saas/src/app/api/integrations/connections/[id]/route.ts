import { NextResponse } from "next/server";
import { ApiError, handler } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { disconnect } from "@/lib/integrations/composio";

export const runtime = "nodejs";

export const DELETE = handler(
  async (_request: Request, ctx: RouteContext<"/api/integrations/connections/[id]">) => {
    const { id } = await ctx.params;
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new ApiError(404, "not_found", "Connection not found.");
    const { user } = await requireApiUser();
    await disconnect(user.id, id);
    return new NextResponse(null, { status: 204 });
  },
);
