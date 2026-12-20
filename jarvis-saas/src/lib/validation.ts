import { z } from "zod";
import { scheduleRuleSchema } from "@/lib/workflows/schedule-rules";
import {
  CONVERSATION_MODES,
  LIMITS,
  MESSAGE_SOURCES,
  REALTIME_VOICE_IDS,
  TURN_EAGERNESS,
} from "@/lib/constants";

const trimmed = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer.`);

export const createConversationSchema = z.object({
  title: trimmed(LIMITS.conversationTitle, "Title").min(1).optional(),
});

export const updateConversationSchema = z.object({
  title: trimmed(LIMITS.conversationTitle, "Title").min(1),
});

const toolStepSchema = z.object({
  id: z.string().max(100),
  name: z.string().max(64),
  kind: z.enum(["search", "browse", "apps", "files", "workflow"]),
  label: z.string().max(300),
  detail: z.string().max(500).optional(),
  status: z.enum(["running", "done", "error"]),
  ref: z
    .union([
      z.object({ type: z.literal("workflow"), id: z.uuid() }),
      z.object({
        type: z.literal("preview"),
        app: z.string().max(64),
        kind: z.enum(["document", "sheet", "drive_file", "notion_page", "email", "event", "post", "link"]),
        id: z.string().max(300).optional(),
        url: z.string().max(2000).optional(),
        title: z.string().max(300).optional(),
        fields: z.record(z.string(), z.string().max(500)).optional(),
        body: z.string().max(20000).optional(),
      }),
    ])
    .optional(),
});

// Clients may only persist user turns and assistant transcripts. System
// messages are reserved for the server.
export const createMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: trimmed(LIMITS.messageContent, "Message").min(1, "Message is empty."),
  source: z.enum(MESSAGE_SOURCES).default("voice"),
  interrupted: z.boolean().optional(),
  tools: z.array(toolStepSchema).max(30).optional(),
});

export const executeToolSchema = z.object({
  conversationId: z.uuid(),
  name: z.string().min(1).max(64),
  arguments: z.string().max(20000),
});

// Room for the typed text plus an "[Attached: …]" line listing files.
export const replySchema = z.object({
  content: trimmed(LIMITS.userTextInput + 4000, "Message").min(1, "Message is empty."),
});

export const realtimeSessionSchema = z.object({
  conversationId: z.uuid(),
  /** "workflows": the assistant docked on the Workflows pages, with screen tools. */
  mode: z.enum(["default", "workflows"]).default("default"),
});

export const updateSettingsSchema = z
  .object({
    assistantName: trimmed(LIMITS.assistantName, "Name").min(1, "Name is required."),
    assistantInstructions: trimmed(LIMITS.assistantInstructions, "Instructions"),
    voice: z.enum(REALTIME_VOICE_IDS),
    realtimeModel: z.string().trim().min(1).max(80),
    preferredMode: z.enum(CONVERSATION_MODES),
    autoGreet: z.boolean(),
    turnEagerness: z.enum(TURN_EAGERNESS),
    browserEnabled: z.boolean(),
    appsEnabled: z.boolean(),
    confirmActions: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");

export const updateProfileSchema = z.object({
  displayName: trimmed(LIMITS.displayName, "Display name"),
  avatarUrl: z
    .union([z.literal(""), z.url({ protocol: /^https$/, message: "Avatar must be an https URL." })])
    .optional(),
});

export const credentialsSchema = z.object({
  email: z.email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

export const signupSchema = credentialsSchema.extend({
  displayName: trimmed(LIMITS.displayName, "Name").optional(),
});

export const createUploadSchema = z.object({
  name: z.string().trim().min(1, "File name is required.").max(255),
  sizeBytes: z.number().int().min(0),
  mimeType: z.string().max(255).default(""),
});

const WORKFLOW_MODES = ["ask_each", "ask_publish", "auto"] as const;
const AGENT_KINDS = ["image", "copywriter", "research", "publisher", "assistant"] as const;

export const createWorkflowSchema = z.object({
  request: z.string().trim().min(3, "Describe what you want done.").max(8000),
  mode: z.enum(WORKFLOW_MODES).default("ask_publish"),
  fileIds: z.array(z.uuid()).max(20).default([]),
  timezone: z.string().max(64).default("UTC"),
  conversationId: z.uuid().nullable().optional(),
});

export const workflowActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve_plan"), mode: z.enum(WORKFLOW_MODES).optional() }),
  z.object({ action: z.literal("approve_step"), stepId: z.uuid().optional() }),
  z.object({ action: z.literal("edit_step"), stepId: z.uuid(), text: z.string().trim().min(1).max(32000) }),
  z.object({ action: z.literal("regenerate_step"), stepId: z.uuid().optional(), feedback: z.string().trim().min(1, "Say what to change.").max(4000) }),
  z.object({ action: z.literal("skip_step"), stepId: z.uuid().optional() }),
  z.object({ action: z.literal("set_mode"), mode: z.enum(WORKFLOW_MODES) }),
  z.object({ action: z.literal("retry") }),
  z.object({ action: z.literal("cancel") }),
  z.object({
    action: z.literal("update_step"),
    stepId: z.uuid(),
    agent: z.enum(AGENT_KINDS).optional(),
    title: z.string().trim().max(200).optional(),
    instructions: z.string().trim().max(8000).optional(),
    runAt: z.string().max(40).nullable().optional(),
  }),
  z.object({
    action: z.literal("add_step"),
    afterStepId: z.uuid().nullable(),
    agent: z.enum(AGENT_KINDS),
    title: z.string().trim().min(1, "Give the step a title.").max(200),
    instructions: z.string().trim().min(1, "Tell the agent what to do.").max(8000),
    runAt: z.string().max(40).nullable().optional(),
  }),
  z.object({ action: z.literal("remove_step"), stepId: z.uuid() }),
  z.object({ action: z.literal("move_step"), stepId: z.uuid(), direction: z.enum(["up", "down"]) }),
  z.object({ action: z.literal("rename"), title: z.string().trim().min(1).max(200) }),
]);

export const useTemplateSchema = z.object({
  inputs: z.record(z.string(), z.string().max(2000)).default({}),
  mode: z.enum(WORKFLOW_MODES).optional(),
  fileIds: z.array(z.uuid()).max(20).default([]),
  timezone: z.string().max(64).default("UTC"),
  conversationId: z.uuid().nullable().optional(),
  run: z.boolean().default(false),
});

const builderStep = z.object({
  agent: z.enum(AGENT_KINDS),
  title: z.string().trim().min(1, "Every step needs a title.").max(200),
  instructions: z.string().trim().min(1, "Every step needs instructions.").max(8000),
  runAt: z.string().max(40).nullable().optional(),
});

export const saveTemplateSchema = z.union([
  z.object({
    workflowId: z.uuid(),
    name: z.string().trim().min(1, "Name the template.").max(120),
    description: z.string().trim().max(500).optional(),
  }),
  z.object({
    name: z.string().trim().min(1, "Name the template.").max(120),
    description: z.string().trim().max(500).optional(),
    mode: z.enum(WORKFLOW_MODES).default("ask_publish"),
    steps: z.array(builderStep).min(1, "Add at least one step.").max(12),
  }),
]);

export const createCustomWorkflowSchema = z.object({
  title: z.string().trim().max(200).default(""),
  mode: z.enum(WORKFLOW_MODES).default("ask_publish"),
  steps: z.array(builderStep).min(1, "Add at least one step.").max(12, "A workflow can have at most 12 steps."),
  timezone: z.string().max(64).default("UTC"),
  run: z.boolean().default(false),
});

// ---- Schedules ----

const scheduleSource = z.union([
  z.object({ steps: z.array(builderStep).min(1).max(12) }),
  z.object({ request: z.string().trim().min(3).max(8000), fileIds: z.array(z.uuid()).max(20).optional() }),
  z.object({ workflowId: z.uuid() }),
  z.object({ templateId: z.string().min(1).max(100), inputs: z.record(z.string(), z.string().max(2000)).default({}) }),
]);

export const createScheduleSchema = z.object({
  name: z.string().trim().min(1, "Name the schedule.").max(120),
  rule: scheduleRuleSchema,
  timezone: z.string().max(64).default("UTC"),
  mode: z.enum(WORKFLOW_MODES).default("ask_publish"),
  source: scheduleSource,
});

export const updateScheduleSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  rule: scheduleRuleSchema.optional(),
  timezone: z.string().max(64).optional(),
  mode: z.enum(WORKFLOW_MODES).optional(),
  enabled: z.boolean().optional(),
});
