import "server-only";
import { ApiError } from "@/lib/api";
import { getIntegrationStatus } from "@/lib/env/server";

export function requireWorkflows() {
  if (!getIntegrationStatus().workflows) {
    throw new ApiError(503, "workflows_not_configured", "Workflows need SUPABASE_SERVICE_ROLE_KEY on the server and APP_ENABLE_WORKFLOWS=true.");
  }
}
