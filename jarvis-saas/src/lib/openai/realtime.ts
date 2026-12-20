import "server-only";
import type { RealtimeSessionCreateRequest } from "openai/resources/realtime/realtime";
import { ApiError } from "@/lib/api";
import { getServerEnv } from "@/lib/env/server";
import { realtimeToolDefinitions } from "@/lib/tools";
import type { AssistantSettings, RealtimeSessionResponse } from "@/types/api";
import { getOpenAI } from "./client";

const CLIENT_SECRET_TTL_SECONDS = 120;

function audioFormat(type: "audio/pcm" | "audio/pcmu" | "audio/pcma") {
  return type === "audio/pcm" ? { type, rate: 24000 as const } : { type };
}

/** A function tool declared on the session but run elsewhere (e.g. in the browser). */
interface ExtraTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

function buildRealtimeSession(
  settings: AssistantSettings,
  instructions: string,
  extraTools: readonly ExtraTool[] = [],
): RealtimeSessionCreateRequest {
  const env = getServerEnv();
  const turnDetection =
    env.OPENAI_REALTIME_TURN_DETECTION === "semantic_vad"
      ? {
          type: "semantic_vad" as const,
          eagerness: settings.turnEagerness,
          create_response: true,
          interrupt_response: true,
        }
      : {
          type: "server_vad" as const,
          create_response: true,
          interrupt_response: true,
          silence_duration_ms: 500,
        };

  const tools = [
    ...realtimeToolDefinitions(settings),
    ...extraTools.map((t) => ({ type: "function" as const, name: t.name, description: t.description, parameters: t.parameters })),
  ];

  return {
    type: "realtime",
    model: settings.realtimeModel,
    instructions,
    ...(tools.length ? { tools, tool_choice: "auto" as const } : {}),
    output_modalities: ["audio"],
    max_output_tokens: env.OPENAI_REALTIME_MAX_OUTPUT_TOKENS,
    audio: {
      input: {
        format: audioFormat(env.OPENAI_REALTIME_INPUT_AUDIO_FORMAT),
        noise_reduction: { type: "near_field" },
        transcription: {
          model: env.OPENAI_REALTIME_TRANSCRIPTION_MODEL,
          language: env.APP_DEFAULT_LANGUAGE.slice(0, 2),
        },
        turn_detection: turnDetection,
      },
      output: {
        format: audioFormat(env.OPENAI_REALTIME_OUTPUT_AUDIO_FORMAT),
        voice: settings.voice,
      },
    },
  };
}

/**
 * Mints a short-lived client secret bound to this session configuration.
 * The browser uses it once to open a WebRTC call; the API key stays here.
 */
export async function createRealtimeClientSecret(
  settings: AssistantSettings,
  instructions: string,
  greeting: string | null,
  extraTools: readonly ExtraTool[] = [],
): Promise<RealtimeSessionResponse> {
  const env = getServerEnv();
  try {
    const secret = await getOpenAI().realtime.clientSecrets.create({
      expires_after: { anchor: "created_at", seconds: CLIENT_SECRET_TTL_SECONDS },
      session: buildRealtimeSession(settings, instructions, extraTools),
    });
    return {
      clientSecret: secret.value,
      expiresAt: secret.expires_at,
      callsUrl: env.OPENAI_REALTIME_CALLS_URL,
      model: settings.realtimeModel,
      voice: settings.voice,
      greeting,
    };
  } catch (error) {
    const status = (error as { status?: number }).status;
    console.error("[openai] realtime client secret", error);
    throw new ApiError(
      502,
      "realtime_unavailable",
      status === 401
        ? "The OpenAI API key was rejected. Check OPENAI_API_KEY."
        : "Could not start a voice session with OpenAI.",
    );
  }
}
