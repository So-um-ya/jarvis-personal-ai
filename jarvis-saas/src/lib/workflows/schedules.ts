import "server-only";
import { z } from "zod";
import { ApiError, notFound } from "@/lib/api";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { ScheduleSummary } from "@/types/api";
import type { AgentKind, Json, WorkflowMode, WorkflowScheduleRow } from "@/types/database";
import { describeRule, nextRun, safeZone, type ScheduleRule } from "./schedule-rules";
export { scheduleRuleSchema } from "./schedule-rules";
import { createWorkflow, getSteps, getWorkflowRow, insertSteps, type DbClient } from "./store";
import { getTemplate, renderTemplate } from "./template-store";
import { MAX_WORKFLOW_STEPS } from "./templates";

const AGENTS = ["image", "copywriter", "research", "publisher", "assistant"] as const satisfies readonly AgentKind[];
const stepSchema = z.object({ agent: z.enum(AGENTS), title: z.string().trim().min(1).max(200), instructions: z.string().trim().min(1).max(8000) });
const storedSteps = z.array(stepSchema).min(1).max(MAX_WORKFLOW_STEPS);

/** What a schedule runs, before it's resolved to steps or a request. */
export type ScheduleSource =
  | { steps: z.infer<typeof stepSchema>[] }
  | { request: string; fileIds?: string[] }
  | { workflowId: string }
  | { templateId: string; inputs: Record<string, string> };

function dbError(error: { message: string; code?: string }, action: string): never {
  if (error.code === "42P01" || error.code === "PGRST205") {
    // Expected until supabase/schema.sql is re-run; not an error in the code.
    throw new ApiError(500, "schedules_unavailable", "Scheduling needs the latest database schema. Run supabase/schema.sql in the Supabase SQL Editor.");
  }
  console.error(`[schedules] ${action}`, error.message);
  throw new ApiError(500, "schedules_error", `Could not ${action}.`);
}

const ruleOf = (row: WorkflowScheduleRow) => row.rule as unknown as ScheduleRule;

function toSummary(row: WorkflowScheduleRow, last?: { title: string; status: string } | null): ScheduleSummary {
  const rule = ruleOf(row);
  const steps = storedSteps.safeParse(row.steps);
  return {
    id: row.id,
    name: row.name,
    rule,
    description: describeRule(rule, row.timezone),
    timezone: row.timezone,
    mode: row.mode,
    enabled: row.enabled,
    nextRunAt: row.enabled ? row.next_run_at : null,
    lastRunAt: row.last_run_at,
    lastWorkflow: row.last_workflow_id && last ? { id: row.last_workflow_id, title: last.title, status: last.status } : null,
    lastError: row.last_error,
    runCount: row.run_count,
    steps: steps.success ? steps.data.map((s) => ({ agent: s.agent, title: s.title })) : null,
    request: row.request,
    createdAt: row.created_at,
  };
}

export async function listSchedules(db: DbClient, userId: string): Promise<ScheduleSummary[]> {
  const { data, error } = await db.from("workflow_schedules").select("*").eq("user_id", userId).order("created_at", { ascending: false });
  if (error) dbError(error, "load your schedules");
  const ids = data.map((r) => r.last_workflow_id).filter((id): id is string => Boolean(id));
  const { data: workflows } = ids.length ? await db.from("workflows").select("id, title, status").in("id", ids) : { data: [] };
  const byId = new Map((workflows ?? []).map((w) => [w.id, w]));
  return data.map((row) => toSummary(row, row.last_workflow_id ? byId.get(row.last_workflow_id) : null));
}

async function getRow(db: DbClient, userId: string, id: string) {
  const { data, error } = await db.from("workflow_schedules").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
  if (error) dbError(error, "load the schedule");
  if (!data) throw notFound("Schedule");
  return data;
}

/** Turns what the user picked into steps (or a request Jarvis plans each run). */
async function resolveSource(db: DbClient, userId: string, source: ScheduleSource) {
  if ("steps" in source) return { steps: storedSteps.parse(source.steps), request: null, fileIds: [] as string[] };
  if ("request" in source) return { steps: null, request: source.request.trim().slice(0, 8000), fileIds: source.fileIds ?? [] };
  if ("workflowId" in source) {
    const workflow = await getWorkflowRow(db, userId, source.workflowId);
    const steps = (await getSteps(db, userId, source.workflowId)).filter((s) => s.status !== "skipped");
    if (!steps.length) return { steps: null, request: workflow.request, fileIds: workflow.file_ids };
    return { steps: steps.map((s) => ({ agent: s.agent, title: s.title, instructions: s.instructions })), request: null, fileIds: workflow.file_ids };
  }
  const template = await getTemplate(db, userId, source.templateId);
  const rendered = await renderTemplate(db, userId, { template, inputs: source.inputs });
  return { steps: rendered.steps.map(({ agent, title, instructions }) => ({ agent, title, instructions })), request: null, fileIds: rendered.fileIds };
}

function firstRun(rule: ScheduleRule, timezone: string) {
  const next = nextRun(rule, timezone);
  if (!next) throw new ApiError(400, "invalid_schedule", "That time has already passed. Pick a time in the future.");
  return next.toISOString();
}

export async function createSchedule(
  db: DbClient,
  userId: string,
  input: { name: string; rule: ScheduleRule; timezone: string; mode: WorkflowMode; source: ScheduleSource },
) {
  const timezone = safeZone(input.timezone);
  const resolved = await resolveSource(db, userId, input.source);
  const { data, error } = await db
    .from("workflow_schedules")
    .insert({
      user_id: userId,
      name: input.name.trim().slice(0, 120),
      rule: input.rule as unknown as Json,
      timezone,
      mode: input.mode,
      steps: resolved.steps as unknown as Json,
      request: resolved.request,
      file_ids: resolved.fileIds.slice(0, 20),
      next_run_at: firstRun(input.rule, timezone),
    })
    .select("*")
    .single();
  if (error) dbError(error, "create the schedule");
  return toSummary(data);
}

export async function updateSchedule(
  db: DbClient,
  userId: string,
  id: string,
  patch: { name?: string; rule?: ScheduleRule; timezone?: string; mode?: WorkflowMode; enabled?: boolean },
) {
  const row = await getRow(db, userId, id);
  const rule = patch.rule ?? ruleOf(row);
  const timezone = safeZone(patch.timezone ?? row.timezone);
  const enabled = patch.enabled ?? row.enabled;
  const update: Partial<WorkflowScheduleRow> = {};
  if (patch.name?.trim()) update.name = patch.name.trim().slice(0, 120);
  if (patch.mode) update.mode = patch.mode;
  if (patch.rule) update.rule = patch.rule as unknown as Json;
  if (patch.timezone) update.timezone = timezone;
  if (patch.enabled !== undefined) update.enabled = patch.enabled;
  // Changing when it runs, or turning it back on, starts from now.
  if (patch.rule || patch.timezone || (patch.enabled && !row.enabled)) update.next_run_at = enabled ? firstRun(rule, timezone) : row.next_run_at;
  const { data, error } = await db.from("workflow_schedules").update(update).eq("user_id", userId).eq("id", id).select("*").single();
  if (error) dbError(error, "update the schedule");
  return toSummary(data);
}

export async function deleteSchedule(db: DbClient, userId: string, id: string) {
  const { data, error } = await db.from("workflow_schedules").delete().eq("user_id", userId).eq("id", id).select("id");
  if (error) dbError(error, "delete the schedule");
  if (!data.length) throw notFound("Schedule");
}

/** Creates this run's workflow and records it on the schedule. */
async function runRow(row: WorkflowScheduleRow) {
  const admin = getSupabaseAdmin();
  const when = new Intl.DateTimeFormat("en-GB", { timeZone: safeZone(row.timezone), dateStyle: "medium", timeStyle: "short" }).format(new Date());
  const steps = storedSteps.safeParse(row.steps);
  try {
    const workflow = await createWorkflow(admin, {
      userId: row.user_id,
      request: (row.request ?? `Scheduled: ${row.name} (${describeRule(ruleOf(row))}).`).slice(0, 8000),
      mode: row.mode,
      fileIds: row.file_ids,
      timezone: row.timezone,
      conversationId: null,
      title: `${row.name} · ${when}`,
      // Fixed steps run straight away; a request is planned first.
      status: steps.success ? "queued" : "planning",
    });
    if (steps.success) {
      await insertSteps(admin, row.user_id, workflow.id, row.mode, steps.data.map((s) => ({ ...s, runAt: null })));
    }
    await admin
      .from("workflow_schedules")
      .update({ last_run_at: new Date().toISOString(), last_workflow_id: workflow.id, last_error: null, run_count: row.run_count + 1 })
      .eq("id", row.id);
    return workflow;
  } catch (error) {
    const message = error instanceof ApiError ? error.message : "Couldn't start this run.";
    console.error(`[schedules] run ${row.id}`, error);
    await admin.from("workflow_schedules").update({ last_run_at: new Date().toISOString(), last_error: message.slice(0, 1000) }).eq("id", row.id);
    throw error;
  }
}

/** "Run now": an extra run that doesn't change the schedule's next time. */
export async function runScheduleNow(db: DbClient, userId: string, id: string) {
  const row = await getRow(db, userId, id);
  return runRow(row);
}

// When the table doesn't exist yet (schema.sql not re-run), check again now
// and then rather than on every tick; it starts working once the SQL is run.
const RECHECK_MS = 2 * 60_000;
let missingSince = 0;

/**
 * Called by the worker: starts every schedule that's due. Each occurrence is
 * claimed by moving next_run_at forward (only if it hasn't changed), so two
 * workers never run it twice. A server that was down catches up with one run.
 */
export async function runDueSchedules() {
  if (missingSince && Date.now() - missingSince < RECHECK_MS) return 0;
  const admin = getSupabaseAdmin();
  const now = new Date();
  const { data, error } = await admin
    .from("workflow_schedules")
    .select("*")
    .eq("enabled", true)
    .lte("next_run_at", now.toISOString())
    .order("next_run_at", { ascending: true })
    .limit(20);
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") {
      if (!missingSince) console.warn("[schedules] workflow_schedules table missing: run supabase/schema.sql to enable schedules.");
      missingSince = Date.now();
    }
    else console.error("[schedules] due", error.message);
    return 0;
  }
  missingSince = 0;
  let started = 0;
  for (const row of data) {
    const next = nextRun(ruleOf(row), row.timezone, now);
    const { data: claimed } = await admin
      .from("workflow_schedules")
      .update({ next_run_at: next?.toISOString() ?? null, enabled: next !== null })
      .eq("id", row.id)
      .eq("next_run_at", row.next_run_at!)
      .select("id");
    if (!claimed?.length) continue; // Another worker took it.
    await runRow(row).then(() => started++, () => undefined);
  }
  return started;
}
