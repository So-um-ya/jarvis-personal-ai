import "server-only";
import { z } from "zod";
import { REALTIME_VOICE_IDS } from "@/lib/constants";
import { formatIssues, getPublicEnv, type PublicEnv } from "./public";

const optional = (value: string | undefined) =>
  value === undefined || value.trim() === "" ? undefined : value.trim();

const bool = (fallback: boolean) =>
  z
    .enum(["true", "false", "1", "0"])
    .optional()
    .transform((v) => (v === undefined ? fallback : v === "true" || v === "1"));

const audioFormat = z
  .enum(["audio/pcm", "audio/pcmu", "audio/pcma"])
  .default("audio/pcm");

const schema = z
  .object({
    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),

    OPENAI_API_KEY: z
      .string({ message: "OPENAI_API_KEY is required" })
      .min(1, "OPENAI_API_KEY is required"),
    OPENAI_REALTIME_MODEL: z.string().default("gpt-realtime"),
    OPENAI_REALTIME_ALLOWED_MODELS: z.string().optional(),
    OPENAI_REALTIME_VOICE: z.enum(REALTIME_VOICE_IDS).default("marin"),
    OPENAI_ASSISTANT_NAME: z.string().max(40).default("Jarvis"),
    OPENAI_ASSISTANT_INSTRUCTIONS: z.string().max(8000).optional(),
    OPENAI_REALTIME_TURN_DETECTION: z
      .enum(["semantic_vad", "server_vad"])
      .default("semantic_vad"),
    OPENAI_REALTIME_INPUT_AUDIO_FORMAT: audioFormat,
    OPENAI_REALTIME_OUTPUT_AUDIO_FORMAT: audioFormat,
    OPENAI_REALTIME_TRANSCRIPTION_MODEL: z
      .string()
      .default("gpt-4o-mini-transcribe"),
    OPENAI_REALTIME_MAX_OUTPUT_TOKENS: z
      .union([z.literal("inf"), z.coerce.number().int().min(1).max(4096)])
      .default("inf"),
    OPENAI_REALTIME_CALLS_URL: z
      .url()
      .default("https://api.openai.com/v1/realtime/calls"),
    OPENAI_TEXT_MODEL: z.string().default("gpt-5.4-mini"),
    // Model for planning workflows and running agents (defaults to the text model).
    OPENAI_AGENT_MODEL: z.string().optional(),
    OPENAI_IMAGE_MODEL: z.string().default("gpt-image-2"),

    SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
    AUTH_REDIRECT_URL: z.url().optional(),

    APP_DEFAULT_LANGUAGE: z
      .string()
      .regex(/^[a-z]{2}(-[A-Za-z]{2})?$/, "Use an ISO language code, e.g. en")
      .default("en"),
    APP_ENABLE_VOICE: bool(true),
    APP_ENABLE_TEXT_CHAT: bool(true),
    APP_ENABLE_SIGNUP: bool(true),
    APP_MAX_CONVERSATION_HISTORY: z.coerce
      .number()
      .int()
      .min(2)
      .max(200)
      .default(40),
    APP_MAX_TOOL_STEPS: z.coerce.number().int().min(1).max(25).default(8),
    // Workflows run in a background worker inside the app server.
    APP_ENABLE_WORKFLOWS: bool(true),
    WORKFLOW_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(2),
    WORKFLOW_MAX_IMAGE_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(4),
    // Largest single upload. Keep within your Supabase Storage file size limit.
    FILES_MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(5000).default(50),

    BROWSERBASE_API_KEY: z.string().optional(),
    BROWSERBASE_PROJECT_ID: z.string().optional(),
    BROWSERBASE_SESSION_TIMEOUT: z.coerce.number().int().min(60).max(21600).default(900),
    BROWSERBASE_IDLE_TIMEOUT: z.coerce.number().int().min(30).max(3600).default(300),

    COMPOSIO_API_KEY: z.string().optional(),
    COMPOSIO_TOOLKITS: z
      .string()
      .default("gmail,googlecalendar,googledrive,googledocs,googlesheets,notion,youtube,instagram,linkedin,twitter,facebook,reddit"),
    COMPOSIO_AUTH_CONFIGS: z.string().optional(),
  })
  .transform((env) => {
    const list = (value: string | undefined) =>
      (value ?? "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
    return {
      ...env,
      OPENAI_REALTIME_ALLOWED_MODELS: Array.from(
        new Set([env.OPENAI_REALTIME_MODEL, ...list(env.OPENAI_REALTIME_ALLOWED_MODELS)]),
      ),
      COMPOSIO_TOOLKITS: Array.from(new Set(list(env.COMPOSIO_TOOLKITS).map((s) => s.toLowerCase()))),
      COMPOSIO_AUTH_CONFIGS: Object.fromEntries(
        list(env.COMPOSIO_AUTH_CONFIGS)
          .map((pair) => pair.split(":").map((part) => part.trim()))
          .filter((pair): pair is [string, string] => pair.length === 2 && Boolean(pair[0] && pair[1]))
          .map(([slug, id]) => [slug.toLowerCase(), id]),
      ) as Record<string, string>,
    };
  });

type ServerEnv = z.output<typeof schema> & PublicEnv;

let cached: ServerEnv | undefined;

/**
 * Validated server configuration. Read lazily so `next build` does not need
 * secrets, and fails with a readable message when something is missing.
 */
export function getServerEnv(): ServerEnv {
  if (cached) return cached;
  const raw = Object.fromEntries(
    Object.keys(schema.in.shape).map((key) => [key, optional(process.env[key])]),
  );
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `Invalid server configuration:\n${formatIssues(parsed.error)}\nSet these in .env.local (see .env.example).`,
    );
  }
  cached = { ...parsed.data, ...getPublicEnv() };
  return cached;
}

export function getAuthRedirectUrl(): string {
  const env = getServerEnv();
  return (
    env.AUTH_REDIRECT_URL ??
    new URL("/auth/callback", env.NEXT_PUBLIC_APP_URL).toString()
  );
}

/** Which optional integrations have credentials configured. */
export function getIntegrationStatus() {
  const env = getServerEnv();
  return {
    browser: Boolean(env.BROWSERBASE_API_KEY && env.BROWSERBASE_PROJECT_ID),
    apps: Boolean(env.COMPOSIO_API_KEY) && env.COMPOSIO_TOOLKITS.length > 0,
    // The background worker needs the service role key (it runs without a user session).
    workflows: env.APP_ENABLE_WORKFLOWS && Boolean(env.SUPABASE_SERVICE_ROLE_KEY),
  };
}

/** Feature flags that are safe to send to the browser. */
export function getClientFeatures() {
  const env = getServerEnv();
  return {
    voice: env.APP_ENABLE_VOICE,
    text: env.APP_ENABLE_TEXT_CHAT,
    ...getIntegrationStatus(),
  };
}

