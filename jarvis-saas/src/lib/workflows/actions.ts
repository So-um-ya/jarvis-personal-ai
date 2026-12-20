import "server-only";
import { ApiError } from "@/lib/api";
import type { StepOutput } from "@/types/api";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { AgentKind, WorkflowMode, WorkflowStepRow } from "@/types/database";
import { approvalFor, getSteps, getWorkflowRow, toJson, updateStep, updateWorkflow, type DbClient } from "./store";
import { MAX_WORKFLOW_STEPS } from "./templates";
import { wakeWorker } from "./worker";

/** A decision the user makes about a workflow (from the UI or by talking to Jarvis). */
type WorkflowAction =
  | { action: "approve_plan"; mode?: WorkflowMode }
  | { action: "approve_step"; stepId?: string }
  | { action: "edit_step"; stepId: string; text: string }
  | { action: "regenerate_step"; stepId?: string; feedback: string }
  | { action: "skip_step"; stepId?: string }
  | { action: "set_mode"; mode: WorkflowMode }
  | { action: "retry" }
  | { action: "cancel" }
  // Editing the plan, before or during a run (only steps that haven't started).
  // runAt: start the step no earlier than this time (ISO); null clears a schedule.
  | { action: "update_step"; stepId: string; agent?: AgentKind; title?: string; instructions?: string; runAt?: string | null }
  | { action: "add_step"; afterStepId: string | null; agent: AgentKind; title: string; instructions: string; runAt?: string | null }
  | { action: "remove_step"; stepId: string }
  | { action: "move_step"; stepId: string; direction: "up" | "down" }
  | { action: "rename"; title: string };

const conflict = (message: string) => new ApiError(409, "workflow_conflict", message);

function currentStep(steps: WorkflowStepRow[], stepId: string | undefined, statuses: WorkflowStepRow["status"][]) {
  const step = stepId ? steps.find((s) => s.id === stepId) : steps.find((s) => statuses.includes(s.status));
  if (!step) throw conflict("There's no step waiting for that.");
  if (!statuses.includes(step.status)) throw conflict(`“${step.title}” isn't waiting for that.`);
  return step;
}

/** Whether an awaiting step is waiting to start (confirm) rather than for review. */
const isPreRun = (step: WorkflowStepRow) => step.approval === "confirm" && !((step.output ?? {}) as StepOutput).confirmed && !step.started_at;

export async function applyWorkflowAction(db: DbClient, userId: string, workflowId: string, input: WorkflowAction) {
  const workflow = await getWorkflowRow(db, userId, workflowId);
  const steps = await getSteps(db, userId, workflowId);
  const finished = ["completed", "cancelled"].includes(workflow.status);
  if (finished && input.action !== "retry") throw conflict("This workflow has already finished.");

  switch (input.action) {
    case "approve_plan": {
      if (workflow.status !== "awaiting_plan_approval") throw conflict("The plan isn't waiting for approval.");
      if (input.mode && input.mode !== workflow.mode) await applyMode(db, userId, steps, input.mode);
      await updateWorkflow(db, userId, workflowId, { status: "queued", ...(input.mode ? { mode: input.mode } : {}) });
      break;
    }
    case "approve_step": {
      const step = currentStep(steps, input.stepId, ["awaiting_approval"]);
      if (isPreRun(step)) {
        await updateStep(db, userId, step.id, { status: "pending", output: toJson({ ...((step.output ?? {}) as StepOutput), confirmed: true }) });
      } else {
        await updateStep(db, userId, step.id, { status: "completed", completed_at: new Date().toISOString() });
      }
      await updateWorkflow(db, userId, workflowId, { status: "queued" });
      break;
    }
    case "edit_step": {
      const step = currentStep(steps, input.stepId, ["awaiting_approval", "pending"]);
      if (step.status === "pending" || isPreRun(step)) {
        // Before it runs: the edit changes what the agent is asked to do.
        await updateStep(db, userId, step.id, { instructions: input.text.slice(0, 8000) });
      } else {
        // After it ran: the edited result is accepted as the step's output.
        const output = { ...((step.output ?? {}) as StepOutput), text: input.text };
        await updateStep(db, userId, step.id, {
          output: toJson(output),
          status: "completed",
          completed_at: new Date().toISOString(),
        });
        await updateWorkflow(db, userId, workflowId, { status: "queued" });
      }
      break;
    }
    case "regenerate_step": {
      const step = currentStep(steps, input.stepId, ["awaiting_approval", "failed"]);
      await updateStep(db, userId, step.id, {
        status: "pending",
        feedback: input.feedback.slice(0, 4000),
        output: (isPreRun(step) ? step.output : {}) as WorkflowStepRow["output"],
        error: null,
        started_at: null,
        completed_at: null,
      });
      await updateWorkflow(db, userId, workflowId, { status: "queued", error: null, completed_at: null });
      break;
    }
    case "skip_step": {
      const step = currentStep(steps, input.stepId, ["awaiting_approval", "failed", "pending"]);
      await updateStep(db, userId, step.id, { status: "skipped", completed_at: new Date().toISOString() });
      await updateWorkflow(db, userId, workflowId, { status: "queued", error: null, completed_at: null });
      break;
    }
    case "set_mode": {
      await applyMode(db, userId, steps, input.mode);
      const resume = workflow.status === "awaiting_approval";
      await updateWorkflow(db, userId, workflowId, { mode: input.mode, ...(resume ? { status: "queued" } : {}) });
      break;
    }
    case "retry": {
      if (workflow.status !== "failed") throw conflict("Only a failed workflow can be retried.");
      const failed = steps.find((s) => s.status === "failed");
      if (failed) {
        await updateStep(db, userId, failed.id, { status: "pending", error: null, started_at: null, completed_at: null });
      }
      // A plan that never got made goes back to planning.
      await updateWorkflow(db, userId, workflowId, {
        status: steps.length ? "queued" : "planning",
        error: null,
        completed_at: null,
      });
      break;
    }
    case "update_step": {
      const step = editableStep(steps, input.stepId);
      const patch: Partial<WorkflowStepRow> = {};
      if (input.title?.trim()) patch.title = input.title.trim().slice(0, 200);
      if (input.instructions?.trim()) patch.instructions = input.instructions.trim().slice(0, 8000);
      if (input.runAt !== undefined) patch.run_at = futureTime(input.runAt);
      if (input.agent && input.agent !== step.agent) {
        patch.agent = input.agent;
        patch.approval = approvalFor(workflow.mode, input.agent);
        // A confirm gate that no longer applies is lifted.
        if (step.status === "awaiting_approval" && patch.approval !== "confirm") patch.status = "pending";
      }
      // Fixing a failed step makes it ready to run again on retry.
      if (step.status === "failed" && Object.keys(patch).length) {
        Object.assign(patch, { status: "pending", error: null, started_at: null, completed_at: null, output: {} });
      }
      if (Object.keys(patch).length) await updateStep(db, userId, step.id, patch);
      // A workflow waiting on a schedule re-checks it.
      if (input.runAt !== undefined && workflow.status === "waiting") {
        await updateWorkflow(db, userId, workflowId, { status: "queued", run_after: null });
      }
      break;
    }
    case "add_step": {
      if (steps.length >= MAX_WORKFLOW_STEPS) throw conflict(`A workflow can have at most ${MAX_WORKFLOW_STEPS} steps.`);
      const after = input.afterStepId ? steps.find((s) => s.id === input.afterStepId) : null;
      if (input.afterStepId && !after) throw conflict("That step no longer exists.");
      const position = after ? after.position + 1 : 0;
      // New steps can only go after everything that has started.
      const lastStarted = Math.max(-1, ...steps.filter((s) => !isEditable(s)).map((s) => s.position));
      if (position <= lastStarted) throw conflict("New steps can only go after the steps that have already run.");
      const admin = getSupabaseAdmin();
      // Make room: shift later steps up, last first (positions are unique).
      for (const s of [...steps].filter((s) => s.position >= position).sort((a, b) => b.position - a.position)) {
        await updateStep(admin, userId, s.id, { position: s.position + 1 });
      }
      const { error } = await admin.from("workflow_steps").insert({
        workflow_id: workflowId,
        user_id: userId,
        position,
        agent: input.agent,
        title: input.title.trim().slice(0, 200),
        instructions: input.instructions.trim().slice(0, 8000),
        approval: approvalFor(workflow.mode, input.agent),
        run_at: futureTime(input.runAt ?? null),
      });
      if (error) throw new ApiError(500, "workflows_error", "Could not add the step.");
      break;
    }
    case "remove_step": {
      const step = editableStep(steps, input.stepId);
      if (steps.length <= 1) throw conflict("A workflow needs at least one step. Cancel it instead.");
      const admin = getSupabaseAdmin();
      const { error } = await admin.from("workflow_steps").delete().eq("user_id", userId).eq("id", step.id);
      if (error) throw new ApiError(500, "workflows_error", "Could not remove the step.");
      for (const s of steps.filter((s) => s.position > step.position).sort((a, b) => a.position - b.position)) {
        await updateStep(admin, userId, s.id, { position: s.position - 1 });
      }
      // If the workflow was waiting on this step, let it continue.
      if (step.status === "awaiting_approval" || workflow.status === "waiting") {
        await updateWorkflow(db, userId, workflowId, { status: "queued", run_after: null });
      }
      break;
    }
    case "move_step": {
      const step = editableStep(steps, input.stepId);
      const ordered = [...steps].sort((a, b) => a.position - b.position);
      const index = ordered.findIndex((s) => s.id === step.id);
      const other = ordered[input.direction === "up" ? index - 1 : index + 1];
      if (!other) throw conflict(`That step is already ${input.direction === "up" ? "first" : "last"}.`);
      if (!isEditable(other)) throw conflict("Steps can't move before steps that have already run.");
      const admin = getSupabaseAdmin();
      const temp = 100_000 + step.position;
      await updateStep(admin, userId, step.id, { position: temp });
      await updateStep(admin, userId, other.id, { position: step.position });
      await updateStep(admin, userId, step.id, { position: other.position });
      break;
    }
    case "rename": {
      await updateWorkflow(db, userId, workflowId, { title: input.title.trim().slice(0, 200) });
      break;
    }
    case "cancel": {
      await updateWorkflow(db, userId, workflowId, { status: "cancelled", completed_at: new Date().toISOString() });
      const open = steps.filter((s) => s.status === "pending" || s.status === "awaiting_approval");
      await Promise.all(open.map((s) => updateStep(db, userId, s.id, { status: "skipped" })));
      break;
    }
  }
  wakeWorker();
}

function futureTime(value: string | null) {
  if (!value) return null;
  const at = Date.parse(value);
  if (!Number.isFinite(at)) throw new ApiError(400, "invalid_time", "That time isn't valid.");
  if (at < Date.now() - 60_000) throw new ApiError(400, "invalid_time", "Pick a time in the future.");
  return new Date(at).toISOString();
}

/** A step that hasn't started: still waiting, or waiting only for the go-ahead to run. */
/** A step that hasn't run successfully: waiting, waiting for the go-ahead, or failed (it runs again on retry). */
function isEditable(step: WorkflowStepRow) {
  return step.status === "pending" || step.status === "failed" || (step.status === "awaiting_approval" && isPreRun(step));
}

function editableStep(steps: WorkflowStepRow[], stepId: string) {
  const step = steps.find((s) => s.id === stepId);
  if (!step) throw conflict("That step no longer exists.");
  if (!isEditable(step)) throw conflict(`“${step.title}” has already started, so it can't be changed. Regenerate or skip it instead.`);
  return step;
}

/** Re-applies approval rules to steps that haven't run yet. */
async function applyMode(db: DbClient, userId: string, steps: WorkflowStepRow[], mode: WorkflowMode) {
  for (const step of steps) {
    if (step.status === "completed" || step.status === "skipped" || step.status === "running") continue;
    const approval = approvalFor(mode, step.agent);
    if (approval === step.approval) continue;
    const patch: Partial<WorkflowStepRow> = { approval };
    // A step waiting only because of the old rule can continue.
    if (step.status === "awaiting_approval" && approval === "none") {
      patch.status = isPreRun(step) || !step.started_at ? "pending" : "completed";
      if (patch.status === "completed") patch.completed_at = new Date().toISOString();
    }
    await updateStep(db, userId, step.id, patch);
  }
}
