import "server-only";
import { getAssistantSettings } from "@/lib/db/settings";
import { getIntegrationStatus, getServerEnv } from "@/lib/env/server";
import { listFiles } from "@/lib/files";
import { listIntegrations } from "@/lib/integrations/composio";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { StepOutput } from "@/types/api";
import type { WorkflowRow, WorkflowStepRow } from "@/types/database";
import { AGENTS, availableAgents } from "./agents";
import { PlanningError, planWorkflow } from "./planner";
import { runAgentStep, StepFailure } from "./runner";
import { getSteps, getWorkflowRow, insertSteps, toJson, updateStep, updateWorkflow, type DbClient } from "./store";

/**
 * Background worker inside the app server. It leases runnable workflows from
 * Postgres (claim_workflow, FOR UPDATE SKIP LOCKED), advances them step by
 * step, and stops at approvals, schedules, cancellation or failure. All
 * state is in the database, so a restart resumes where it left off.
 */

const TICK_MS = 4000;
const LEASE_SECONDS = 300;
const HEARTBEAT_MS = 60_000;
/** How often due schedules are checked. */
const SCHEDULE_CHECK_MS = 30_000;
let lastScheduleCheck = 0;

const state = globalThis as unknown as {
  __jarvisWorker?: { id: string; active: number; timer: ReturnType<typeof setInterval>; ticking: boolean };
};

export function startWorker() {
  if (state.__jarvisWorker) return;
  if (!getIntegrationStatus().workflows) return;
  const worker = {
    id: `worker-${crypto.randomUUID().slice(0, 8)}`,
    active: 0,
    ticking: false,
    timer: setInterval(() => void tick(), TICK_MS),
  };
  state.__jarvisWorker = worker;
  console.log(`[workflows] worker ${worker.id} started`);
  void tick();
}

/** Called after a user action so the next step starts immediately. */
export function wakeWorker() {
  startWorker();
  void tick();
}

async function tick() {
  const worker = state.__jarvisWorker;
  if (!worker || worker.ticking) return;
  worker.ticking = true;
  try {
    const db = getSupabaseAdmin();
    if (Date.now() - lastScheduleCheck >= SCHEDULE_CHECK_MS) {
      lastScheduleCheck = Date.now();
      // Scheduled runs become ordinary workflows, claimed just below.
      const { runDueSchedules } = await import("./schedules");
      const started = await runDueSchedules().catch((error) => {
        console.error("[workflows] schedules", error);
        return 0;
      });
      if (started) console.log(`[workflows] started ${started} scheduled run${started === 1 ? "" : "s"}`);
    }
    const limit = getServerEnv().WORKFLOW_CONCURRENCY;
    while (worker.active < limit) {
      const { data, error } = await db.rpc("claim_workflow", { worker: worker.id, lease_seconds: LEASE_SECONDS });
      if (error) {
        // Most likely supabase/schema.sql hasn't been run yet.
        if (error.code !== "PGRST202") console.error("[workflows] claim", error.message);
        break;
      }
      const workflow = data?.[0];
      if (!workflow) break;
      worker.active += 1;
      void processWorkflow(db, worker.id, workflow).finally(() => {
        worker.active -= 1;
      });
    }
  } catch (error) {
    console.error("[workflows] tick", error);
  } finally {
    worker.ticking = false;
  }
}

async function processWorkflow(db: DbClient, workerId: string, workflow: WorkflowRow) {
  const heartbeat = setInterval(() => {
    void db
      .from("workflows")
      .update({ locked_until: new Date(Date.now() + LEASE_SECONDS * 1000).toISOString() })
      .eq("id", workflow.id)
      .eq("locked_by", workerId);
  }, HEARTBEAT_MS);
  try {
    await advance(db, workflow);
  } catch (error) {
    console.error(`[workflows] ${workflow.id}`, error);
    await finish(db, workflow, "failed", null, "Something went wrong while running this workflow.");
  } finally {
    clearInterval(heartbeat);
    await db
      .from("workflows")
      .update({ locked_by: null, locked_until: null })
      .eq("id", workflow.id)
      .eq("locked_by", workerId);
  }
}

async function loadContext(db: DbClient, workflow: WorkflowRow) {
  const userId = workflow.user_id;
  const [settings, profile, files] = await Promise.all([
    getAssistantSettings(db, userId),
    db.from("profiles").select("display_name").eq("id", userId).maybeSingle(),
    listFiles(db, userId, 60).catch(() => []),
  ]);
  const attached = files.filter((f) => workflow.file_ids.includes(f.id)).map((f) => ({ id: f.id, name: f.name, kind: f.kind }));
  return {
    settings,
    userName: profile.data?.display_name?.split(/\s+/)[0] ?? null,
    attached,
    recent: files.filter((f) => f.status === "ready").slice(0, 15).map((f) => ({ id: f.id, name: f.name, kind: f.kind })),
  };
}

async function advance(db: DbClient, workflow: WorkflowRow) {
  const userId = workflow.user_id;
  const context = await loadContext(db, workflow);

  if (workflow.status === "planning") {
    const connectedApps = getIntegrationStatus().apps
      ? (await listIntegrations(userId).catch(() => [])).filter((a) => a.status === "connected").map((a) => ({ slug: a.slug, name: a.name }))
      : [];
    try {
      const plan = await planWorkflow({
        request: workflow.request,
        agents: availableAgents(context.settings),
        attachedFiles: context.attached,
        recentFiles: context.recent,
        connectedApps,
        timezone: workflow.timezone,
      });
      await insertSteps(db, userId, workflow.id, workflow.mode, plan.steps);
      const next = workflow.mode === "auto" ? "queued" : "awaiting_plan_approval";
      await updateWorkflow(db, userId, workflow.id, { title: plan.title, status: next });
      if (next !== "queued") return;
      workflow = { ...workflow, title: plan.title, status: "queued" };
    } catch (error) {
      const message = error instanceof PlanningError ? error.message : "Jarvis couldn't plan this workflow.";
      if (!(error instanceof PlanningError)) console.error("[workflows] planning", error);
      await finish(db, workflow, "failed", null, message);
      return;
    }
  }

  await updateWorkflow(db, userId, workflow.id, { status: "running", run_after: null });

  for (;;) {
    // Respect cancellation (and any other change) made while we were working.
    const current = await getWorkflowRow(db, userId, workflow.id);
    if (current.status === "cancelled") return;
    const steps = await getSteps(db, userId, workflow.id);
    const next = steps.find((s) => s.status !== "completed" && s.status !== "skipped");

    if (!next) {
      await finish(db, current, "completed", summarise(steps), null);
      return;
    }
    if (next.status === "failed") {
      await finish(db, current, "failed", null, next.error ?? "A step failed.");
      return;
    }
    if (next.status === "awaiting_approval") {
      await updateWorkflow(db, userId, workflow.id, { status: "awaiting_approval" });
      return;
    }
    if (next.run_at && Date.parse(next.run_at) > Date.now()) {
      await updateWorkflow(db, userId, workflow.id, { status: "waiting", run_after: next.run_at });
      return;
    }
    const output = (next.output ?? {}) as StepOutput;
    if (next.approval === "confirm" && !output.confirmed) {
      await updateStep(db, userId, next.id, { status: "awaiting_approval" });
      await updateWorkflow(db, userId, workflow.id, { status: "awaiting_approval" });
      return;
    }
    if (next.agent === "image" && next.attempts >= getServerEnv().WORKFLOW_MAX_IMAGE_ATTEMPTS) {
      await updateStep(db, userId, next.id, { status: "failed", error: "Reached the limit of image attempts for this step." });
      continue;
    }

    await runStep(db, current, next, steps.filter((s) => s.position < next.position), context);
  }
}

async function runStep(
  db: DbClient,
  workflow: WorkflowRow,
  step: WorkflowStepRow,
  previous: WorkflowStepRow[],
  context: Awaited<ReturnType<typeof loadContext>>,
) {
  const userId = workflow.user_id;
  const agent = AGENTS[step.agent];
  await updateStep(db, userId, step.id, {
    status: "running",
    started_at: new Date().toISOString(),
    attempts: step.attempts + 1,
    error: null,
  });
  await recordAgent(db, userId, step, "done", `${agent.label} started: ${step.title}`);

  try {
    const result = await runAgentStep({
      db,
      userId,
      userName: context.userName,
      settings: context.settings,
      workflow,
      step,
      previous,
      attachedFiles: context.attached,
    });
    const output: StepOutput = { ...result, confirmed: ((step.output ?? {}) as StepOutput).confirmed };
    const review = step.approval === "review";
    await updateStep(db, userId, step.id, {
      status: review ? "awaiting_approval" : "completed",
      output: toJson(output),
      completed_at: review ? null : new Date().toISOString(),
    });
    await recordAgent(db, userId, step, "done", `${agent.label} finished: ${step.title}`);
  } catch (error) {
    const message =
      error instanceof StepFailure ? error.message : `${agent.label} hit an error: ${(error as Error).message ?? "unknown"}`;
    if (!(error instanceof StepFailure)) console.error(`[workflows] step ${step.id}`, error);
    await updateStep(db, userId, step.id, { status: "failed", error: message.slice(0, 2000) });
    await recordAgent(db, userId, step, "error", `${agent.label} couldn't finish: ${step.title}`);
  }
}

/** Activity for the network view: agents appear and pulse while they work. */
async function recordAgent(db: DbClient, userId: string, step: WorkflowStepRow, status: "done" | "error", label: string) {
  await db
    .from("tool_events")
    .insert({ user_id: userId, tool: "agent", node: `agent:${step.agent}`, status, label: label.slice(0, 300) })
    .then(({ error }) => error && console.error("[workflows] activity", error.message));
}

function summarise(steps: WorkflowStepRow[]) {
  const done = steps.filter((s) => s.status === "completed");
  const last = done.at(-1);
  if (!last) return "Nothing to do.";
  const out = (last.output ?? {}) as StepOutput;
  return (out.text ?? last.title).slice(0, 4000);
}

async function finish(
  db: DbClient,
  workflow: WorkflowRow,
  status: "completed" | "failed",
  summary: string | null,
  error: string | null,
) {
  await updateWorkflow(db, workflow.user_id, workflow.id, {
    status,
    summary,
    error: error?.slice(0, 2000) ?? null,
    completed_at: new Date().toISOString(),
    run_after: null,
  });
  // Report back in the conversation the workflow came from.
  if (workflow.conversation_id) {
    const content =
      status === "completed"
        ? `Workflow “${workflow.title}” finished.\n\n${summary ?? ""}`.trim()
        : `Workflow “${workflow.title}” stopped: ${error ?? "a step failed"}. You can retry it from the Workflows page.`;
    await db.from("messages").insert({
      user_id: workflow.user_id,
      conversation_id: workflow.conversation_id,
      role: "assistant",
      content: content.slice(0, 32000),
      source: "text",
      metadata: { tools: [{ id: workflow.id, name: "workflow", kind: "workflow", label: workflow.title, status: status === "completed" ? "done" : "error", ref: { type: "workflow", id: workflow.id } }] },
    });
  }
}
