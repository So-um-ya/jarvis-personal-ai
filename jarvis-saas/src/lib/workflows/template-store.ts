import "server-only";
import { z } from "zod";
import { ApiError, notFound } from "@/lib/api";
import { getFile } from "@/lib/files";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { AgentKind, WorkflowMode, WorkflowTemplateRow } from "@/types/database";
import { createWorkflow, deleteWorkflow, getSteps, getWorkflowRow, insertSteps, type DbClient } from "./store";
import { BUILT_IN_TEMPLATES, MAX_WORKFLOW_STEPS, rankTemplates, type WorkflowTemplate } from "./templates";

const AGENT_KINDS = ["image", "copywriter", "research", "publisher", "assistant"] as const satisfies readonly AgentKind[];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const storedSteps = z
  .array(z.object({ agent: z.enum(AGENT_KINDS), title: z.string().min(1).max(200), instructions: z.string().min(1).max(8000) }))
  .min(1)
  .max(MAX_WORKFLOW_STEPS);

function toTemplate(row: WorkflowTemplateRow): WorkflowTemplate | null {
  const steps = storedSteps.safeParse(row.steps);
  if (!steps.success) return null;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    category: "content",
    apps: row.apps,
    mode: row.mode,
    inputs: [],
    steps: steps.data,
    keywords: [],
    custom: true,
    createdAt: row.created_at,
  };
}

/** The user's saved templates. An empty list if schema.sql hasn't been re-run yet. */
async function listCustomTemplates(db: DbClient, userId: string): Promise<WorkflowTemplate[]> {
  const { data, error } = await db
    .from("workflow_templates")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    // Expected until supabase/schema.sql is re-run; built-ins still work.
    if (error.code !== "PGRST205" && error.code !== "42P01") console.error("[templates] list", error.message);
    return [];
  }
  return data.map(toTemplate).filter((t): t is WorkflowTemplate => t !== null);
}

export async function listTemplates(db: DbClient, userId: string) {
  return [...(await listCustomTemplates(db, userId)), ...BUILT_IN_TEMPLATES];
}

/** A template by id, by exact name, or by what the user called it ("the LinkedIn news one"). */
export async function findTemplate(db: DbClient, userId: string, ref: string) {
  const all = await listTemplates(db, userId);
  const exact = all.find((t) => t.id === ref || t.name.toLowerCase() === ref.trim().toLowerCase());
  if (exact) return { template: exact, alternatives: [] as WorkflowTemplate[] };
  const ranked = rankTemplates(ref, all);
  const [best, second] = ranked;
  // Pick the best match only when it clearly beats the next one.
  if (best && (!second || best.score >= second.score * 1.25)) {
    return { template: best.template, alternatives: ranked.slice(1, 4).map((r) => r.template) };
  }
  return { template: null, alternatives: ranked.slice(0, 5).map((r) => r.template) };
}

export async function getTemplate(db: DbClient, userId: string, id: string) {
  const builtIn = BUILT_IN_TEMPLATES.find((t) => t.id === id);
  if (builtIn) return builtIn;
  if (!UUID.test(id)) throw notFound("Template");
  const { data, error } = await db.from("workflow_templates").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
  if (error) throw new ApiError(500, "templates_error", "Could not load the template.");
  const template = data && toTemplate(data);
  if (!template) throw notFound("Template");
  return template;
}

export class MissingInputsError extends ApiError {
  constructor(public missing: { key: string; label: string }[]) {
    super(400, "missing_inputs", `Fill in: ${missing.map((m) => m.label).join(", ")}.`);
  }
}

/**
 * Creates a workflow from a template: fills the placeholders, checks file
 * inputs belong to the user, and saves the steps ready for review (or ready
 * to run). The planner is skipped; the user can still edit every step.
 */
/** Fills a template's placeholders and checks its file inputs; nothing is created. */
export async function renderTemplate(
  db: DbClient,
  userId: string,
  input: { template: WorkflowTemplate; inputs: Record<string, string>; fileIds?: string[] },
) {
  const { template } = input;
  const values = Object.fromEntries(Object.entries(input.inputs).map(([k, v]) => [k, String(v ?? "").trim().slice(0, 2000)]));
  const missing = template.inputs.filter((i) => i.required && !values[i.key]);
  if (missing.length) throw new MissingInputsError(missing.map(({ key, label }) => ({ key, label })));

  const fileIds = new Set(input.fileIds ?? []);
  const rendered: Record<string, string> = {};
  for (const field of template.inputs) {
    const value = values[field.key];
    if (field.kind === "file") {
      if (!value) {
        rendered[field.key] = field.fallback ?? "(none)";
        continue;
      }
      const file = await getFile(db, userId, value).catch(() => null);
      if (!file) throw new ApiError(400, "invalid_input", `${field.label}: that file wasn't found in your Files.`);
      if (field.accept === "image" && file.kind !== "image") throw new ApiError(400, "invalid_input", `${field.label} must be an image.`);
      fileIds.add(file.id);
      rendered[field.key] = `"${file.name}" (file id ${file.id})`;
    } else {
      rendered[field.key] = value || field.fallback || "(not specified)";
    }
  }
  const fill = (text: string) => text.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_, key: string) => rendered[key] ?? values[key] ?? "(not specified)");

  const steps = template.steps.slice(0, MAX_WORKFLOW_STEPS).map((step) => ({
    agent: step.agent,
    title: fill(step.title).slice(0, 200),
    instructions: fill(step.instructions).slice(0, 8000),
    runAt: null,
  }));
  const filled = template.inputs.filter((i) => values[i.key]);
  const request = [`From the template "${template.name}".`, ...filled.map((i) => `${i.label}: ${i.kind === "file" ? rendered[i.key] : values[i.key]}`)]
    .join("\n")
    .slice(0, 8000);
  const headline = values.topic || values.idea || values.launch || values.meeting || "";
  const title = headline ? `${template.name}: ${headline.replace(/\s+/g, " ")}` : template.name;
  return { steps, fileIds: [...fileIds].slice(0, 20), request, title };
}

/**
 * Creates a workflow from a template: fills the placeholders, checks file
 * inputs belong to the user, and saves the steps ready for review (or ready
 * to run). The planner is skipped; the user can still edit every step.
 */
export async function createFromTemplate(
  db: DbClient,
  userId: string,
  input: {
    template: WorkflowTemplate;
    inputs: Record<string, string>;
    mode?: WorkflowMode;
    fileIds?: string[];
    timezone: string;
    conversationId: string | null;
    run?: boolean;
  },
) {
  const { steps, fileIds, request, title } = await renderTemplate(db, userId, input);
  const mode = input.mode ?? input.template.mode;
  const workflow = await createWorkflow(db, {
    userId,
    request,
    mode,
    fileIds,
    timezone: input.timezone,
    conversationId: input.conversationId,
    title,
    status: input.run ? "queued" : "awaiting_plan_approval",
  });
  try {
    // Steps are written by the server (users can't insert them directly).
    await insertSteps(getSupabaseAdmin(), userId, workflow.id, mode, steps);
  } catch (error) {
    await deleteWorkflow(db, userId, workflow.id).catch(() => undefined);
    throw error;
  }
  return workflow;
}

const APP_HINTS: [RegExp, string][] = [
  [/instagram/i, "instagram"],
  [/linkedin/i, "linkedin"],
  [/\b(twitter|x)\b/i, "twitter"],
  [/facebook/i, "facebook"],
  [/gmail|email/i, "gmail"],
  [/notion/i, "notion"],
  [/calendar/i, "googlecalendar"],
  [/google drive|\bdrive\b/i, "googledrive"],
  [/google docs?\b/i, "googledocs"],
  [/sheets?\b/i, "googlesheets"],
  [/youtube/i, "youtube"],
  [/slack/i, "slack"],
];

/** Saves a workflow's current plan as a reusable template. */
export async function saveTemplateFromWorkflow(
  db: DbClient,
  userId: string,
  input: { workflowId: string; name: string; description?: string },
) {
  const workflow = await getWorkflowRow(db, userId, input.workflowId);
  const steps = (await getSteps(db, userId, input.workflowId)).filter((s) => s.status !== "skipped");
  if (!steps.length) throw new ApiError(400, "empty_workflow", "This workflow has no steps to save.");
  return saveTemplateFromSteps(db, userId, {
    name: input.name,
    description: input.description?.trim() || workflow.request.replace(/\s+/g, " "),
    mode: workflow.mode,
    steps,
  });
}

/** Saves a plan (e.g. one built in the workflow builder) as a reusable template. */
export async function saveTemplateFromSteps(
  db: DbClient,
  userId: string,
  input: { name: string; description?: string; mode: WorkflowMode; steps: { agent: AgentKind; title: string; instructions: string }[] },
) {
  const apps = new Set<string>();
  for (const step of input.steps.filter((s) => s.agent === "publisher")) {
    for (const [pattern, slug] of APP_HINTS) if (pattern.test(`${step.title} ${step.instructions}`)) apps.add(slug);
  }
  const { data, error } = await db
    .from("workflow_templates")
    .insert({
      user_id: userId,
      name: input.name.trim().slice(0, 120),
      description: (input.description?.trim() || input.steps.map((s) => s.title).join(" → ")).slice(0, 500),
      mode: input.mode,
      steps: input.steps.slice(0, MAX_WORKFLOW_STEPS).map((s) => ({ agent: s.agent, title: s.title.slice(0, 200), instructions: s.instructions.slice(0, 8000) })),
      apps: [...apps],
    })
    .select("*")
    .single();
  if (error) {
    console.error("[templates] save", error.message);
    throw new ApiError(
      500,
      "templates_error",
      error.code === "42P01" || error.code === "PGRST205"
        ? "Saving templates needs the latest database schema. Run supabase/schema.sql in the Supabase SQL Editor."
        : "Could not save the template.",
    );
  }
  return toTemplate(data)!;
}

export async function deleteCustomTemplate(db: DbClient, userId: string, id: string) {
  const { data, error } = await db.from("workflow_templates").delete().eq("user_id", userId).eq("id", id).select("id");
  if (error) throw new ApiError(500, "templates_error", "Could not delete the template.");
  if (!data.length) throw notFound("Template");
}

/**
 * Creates a workflow from steps the user arranged themselves (the workflow
 * builder). Like a template, it skips the planner and starts as a draft to
 * review, or runs straight away.
 */
export async function createFromSteps(
  db: DbClient,
  userId: string,
  input: {
    title: string;
    mode: WorkflowMode;
    steps: { agent: AgentKind; title: string; instructions: string; runAt?: string | null }[];
    timezone: string;
    run: boolean;
  },
) {
  const steps = input.steps.slice(0, MAX_WORKFLOW_STEPS).map((step, index) => {
    let runAt: string | null = null;
    if (step.runAt) {
      const at = Date.parse(step.runAt);
      if (!Number.isFinite(at) || at < Date.now() - 60_000) throw new ApiError(400, "invalid_time", `Step ${index + 1}: pick a time in the future.`);
      runAt = new Date(at).toISOString();
    }
    return { agent: step.agent, title: step.title.trim().slice(0, 200), instructions: step.instructions.trim().slice(0, 8000), runAt };
  });
  const request = ["Built in the workflow builder:", ...steps.map((s, i) => `${i + 1}. ${s.title} (${s.agent})`)].join("\n").slice(0, 8000);
  const workflow = await createWorkflow(db, {
    userId,
    request,
    mode: input.mode,
    fileIds: [],
    timezone: input.timezone,
    conversationId: null,
    title: input.title.trim() || steps[0].title,
    status: input.run ? "queued" : "awaiting_plan_approval",
  });
  try {
    await insertSteps(getSupabaseAdmin(), userId, workflow.id, input.mode, steps);
  } catch (error) {
    await deleteWorkflow(db, userId, workflow.id).catch(() => undefined);
    throw error;
  }
  return workflow;
}
