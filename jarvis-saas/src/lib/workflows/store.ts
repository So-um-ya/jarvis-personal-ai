import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError, notFound } from "@/lib/api";
import type { StepOutput, WorkflowDetail, WorkflowStep, WorkflowSummary } from "@/types/api";
import type {
  AgentKind,
  Database,
  StepApproval,
  WorkflowMode,
  WorkflowRow,
  WorkflowStepRow,
} from "@/types/database";

/**
 * Workflow persistence. Works with the user's client (API routes, RLS) and
 * the service-role client (worker); every query filters by user_id so it is
 * safe with either.
 */
export type DbClient = SupabaseClient<Database>;

/** Step output is plain JSON; interfaces just lack the index signature. */
export const toJson = (output: StepOutput) => output as unknown as WorkflowStepRow["output"];

function dbError(error: { message: string }, action: string): never {
  console.error(`[workflows] ${action}`, error.message);
  throw new ApiError(500, "workflows_error", `Could not ${action}.`);
}

function toStep(row: WorkflowStepRow): WorkflowStep {
  return {
    id: row.id,
    position: row.position,
    agent: row.agent,
    title: row.title,
    instructions: row.instructions,
    approval: row.approval,
    status: row.status,
    runAt: row.run_at,
    feedback: row.feedback,
    attempts: row.attempts,
    output: (row.output ?? {}) as StepOutput,
    error: row.error,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

function toSummary(row: WorkflowRow, steps: Pick<WorkflowStepRow, "status">[]): WorkflowSummary {
  return {
    id: row.id,
    title: row.title,
    request: row.request,
    mode: row.mode,
    status: row.status,
    summary: row.summary,
    error: row.error,
    runAfter: row.run_after,
    conversationId: row.conversation_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    stepCount: steps.length,
    completedSteps: steps.filter((s) => s.status === "completed" || s.status === "skipped").length,
  };
}

/** Which steps need the user, given the workflow's mode. */
export function approvalFor(mode: WorkflowMode, agent: AgentKind): StepApproval {
  if (mode === "auto") return "none";
  if (agent === "publisher") return "confirm";
  return mode === "ask_each" ? "review" : "none";
}

export async function createWorkflow(
  db: DbClient,
  input: {
    userId: string;
    request: string;
    mode: WorkflowMode;
    fileIds: string[];
    timezone: string;
    conversationId: string | null;
    /** Defaults to planning; a template starts with its plan ready. */
    status?: WorkflowRow["status"];
    title?: string;
  },
) {
  const { data, error } = await db
    .from("workflows")
    .insert({
      user_id: input.userId,
      request: input.request,
      mode: input.mode,
      file_ids: input.fileIds,
      timezone: input.timezone,
      conversation_id: input.conversationId,
      title: (input.title ?? input.request.replace(/\s+/g, " ")).slice(0, 80),
      status: input.status ?? "planning",
    })
    .select("*")
    .single();
  if (error) dbError(error, "create the workflow");
  return toSummary(data, []);
}

export async function listWorkflows(db: DbClient, userId: string, limit = 50): Promise<WorkflowSummary[]> {
  const { data, error } = await db
    .from("workflows")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) dbError(error, "load your workflows");
  if (!data.length) return [];
  const { data: steps, error: stepsError } = await db
    .from("workflow_steps")
    .select("workflow_id, status")
    .eq("user_id", userId)
    .in("workflow_id", data.map((w) => w.id));
  if (stepsError) dbError(stepsError, "load your workflows");
  return data.map((row) => toSummary(row, steps.filter((step) => step.workflow_id === row.id)));
}

export async function getWorkflowRow(db: DbClient, userId: string, id: string) {
  const { data, error } = await db.from("workflows").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
  if (error) dbError(error, "load the workflow");
  if (!data) throw notFound("Workflow");
  return data;
}

export async function getSteps(db: DbClient, userId: string, workflowId: string) {
  const { data, error } = await db
    .from("workflow_steps")
    .select("*")
    .eq("user_id", userId)
    .eq("workflow_id", workflowId)
    .order("position", { ascending: true });
  if (error) dbError(error, "load the workflow steps");
  return data;
}

export async function getWorkflow(db: DbClient, userId: string, id: string): Promise<WorkflowDetail> {
  const [row, steps] = await Promise.all([getWorkflowRow(db, userId, id), getSteps(db, userId, id)]);
  return { ...toSummary(row, steps), fileIds: row.file_ids, steps: steps.map(toStep) };
}

export async function updateWorkflow(db: DbClient, userId: string, id: string, patch: Partial<WorkflowRow>) {
  const { error } = await db.from("workflows").update(patch).eq("user_id", userId).eq("id", id);
  if (error) dbError(error, "update the workflow");
}

export async function updateStep(db: DbClient, userId: string, stepId: string, patch: Partial<WorkflowStepRow>) {
  const { error } = await db.from("workflow_steps").update(patch).eq("user_id", userId).eq("id", stepId);
  if (error) dbError(error, "update the step");
}

export async function insertSteps(
  db: DbClient,
  userId: string,
  workflowId: string,
  mode: WorkflowMode,
  steps: { agent: AgentKind; title: string; instructions: string; runAt: string | null }[],
) {
  const { error } = await db.from("workflow_steps").insert(
    steps.map((step, position) => ({
      workflow_id: workflowId,
      user_id: userId,
      position,
      agent: step.agent,
      title: step.title.slice(0, 200),
      instructions: step.instructions.slice(0, 8000),
      approval: approvalFor(mode, step.agent),
      run_at: step.runAt,
    })),
  );
  if (error) dbError(error, "save the plan");
}

export async function deleteWorkflow(db: DbClient, userId: string, id: string) {
  const { data, error } = await db.from("workflows").delete().eq("user_id", userId).eq("id", id).select("id");
  if (error) dbError(error, "delete the workflow");
  if (!data.length) throw notFound("Workflow");
}

/** Agents currently busy for this user, for the network view. */
export async function activeAgents(db: DbClient, userId: string) {
  const { data, error } = await db
    .from("workflow_steps")
    .select("id, agent, status, title")
    .eq("user_id", userId)
    .in("status", ["running", "awaiting_approval"])
    .limit(20);
  if (error) return [];
  return data;
}
