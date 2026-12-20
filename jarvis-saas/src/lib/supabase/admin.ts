import "server-only";
import { createClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api";
import { getServerEnv } from "@/lib/env/server";
import type { Database } from "@/types/database";

let client: ReturnType<typeof createClient<Database>> | undefined;

/**
 * Service-role client for the background workflow worker, which runs without
 * a user session. It bypasses Row Level Security, so every query made with it
 * MUST filter by the owning user's id explicitly.
 */
export function getSupabaseAdmin() {
  if (client) return client;
  const env = getServerEnv();
  if (!env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new ApiError(503, "workflows_not_configured", "Workflows need SUPABASE_SERVICE_ROLE_KEY on the server.");
  }
  client = createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}
