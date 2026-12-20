import "server-only";
import { ApiError } from "@/lib/api";
import { REALTIME_VOICE_IDS, type RealtimeVoice } from "@/lib/constants";
import { getServerEnv } from "@/lib/env/server";
import type { SupabaseServerClient } from "@/lib/supabase/server";
import type { AssistantSettings, SettingsOptions } from "@/types/api";
import type { AssistantSettingsRow } from "@/types/database";

export function getSettingsOptions(): SettingsOptions {
  const env = getServerEnv();
  return {
    defaults: {
      assistantName: env.OPENAI_ASSISTANT_NAME,
      assistantInstructions: "",
      voice: env.OPENAI_REALTIME_VOICE,
      realtimeModel: env.OPENAI_REALTIME_MODEL,
      preferredMode: "voice",
      autoGreet: true,
      turnEagerness: "auto",
      browserEnabled: true,
      appsEnabled: true,
      confirmActions: true,
    },
    realtimeModels: env.OPENAI_REALTIME_ALLOWED_MODELS,
    turnDetection: env.OPENAI_REALTIME_TURN_DETECTION,
  };
}

const isVoice = (v: string | null): v is RealtimeVoice =>
  v !== null && (REALTIME_VOICE_IDS as readonly string[]).includes(v);

/** Merges stored preferences over server defaults, dropping disallowed values. */
function resolve(row: AssistantSettingsRow | null): AssistantSettings {
  const { defaults, realtimeModels } = getSettingsOptions();
  if (!row) return defaults;
  return {
    assistantName: row.assistant_name || defaults.assistantName,
    assistantInstructions: row.assistant_instructions ?? "",
    voice: isVoice(row.voice) ? row.voice : defaults.voice,
    realtimeModel:
      row.realtime_model && realtimeModels.includes(row.realtime_model)
        ? row.realtime_model
        : defaults.realtimeModel,
    preferredMode: row.preferred_mode,
    autoGreet: row.auto_greet,
    turnEagerness: row.turn_eagerness,
    // `?? true` keeps tools on if supabase/schema.sql hasn't been run yet.
    browserEnabled: row.browser_enabled ?? true,
    appsEnabled: row.apps_enabled ?? true,
    confirmActions: row.confirm_actions ?? true,
  };
}

export async function getAssistantSettings(
  supabase: SupabaseServerClient,
  userId: string,
): Promise<AssistantSettings> {
  const { data, error } = await supabase
    .from("assistant_settings")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.error("[db] settings", error.message);
    throw new ApiError(500, "database_error", "Could not load settings.");
  }
  return resolve(data);
}

export async function updateAssistantSettings(
  supabase: SupabaseServerClient,
  userId: string,
  patch: Partial<AssistantSettings>,
): Promise<AssistantSettings> {
  const { realtimeModels } = getSettingsOptions();
  if (patch.realtimeModel && !realtimeModels.includes(patch.realtimeModel)) {
    throw new ApiError(422, "validation_error", "That model is not available.");
  }

  const row: Partial<AssistantSettingsRow> = {};
  if (patch.assistantName !== undefined) row.assistant_name = patch.assistantName;
  if (patch.assistantInstructions !== undefined)
    row.assistant_instructions = patch.assistantInstructions || null;
  if (patch.voice !== undefined) row.voice = patch.voice;
  if (patch.realtimeModel !== undefined) row.realtime_model = patch.realtimeModel;
  if (patch.preferredMode !== undefined) row.preferred_mode = patch.preferredMode;
  if (patch.autoGreet !== undefined) row.auto_greet = patch.autoGreet;
  if (patch.turnEagerness !== undefined) row.turn_eagerness = patch.turnEagerness;
  if (patch.browserEnabled !== undefined) row.browser_enabled = patch.browserEnabled;
  if (patch.appsEnabled !== undefined) row.apps_enabled = patch.appsEnabled;
  if (patch.confirmActions !== undefined) row.confirm_actions = patch.confirmActions;

  const { data, error } = await supabase
    .from("assistant_settings")
    .upsert({ ...row, user_id: userId }, { onConflict: "user_id" })
    .select("*")
    .single();
  if (error) {
    console.error("[db] settings", error.message);
    throw new ApiError(500, "database_error", "Could not save settings.");
  }
  return resolve(data);
}
