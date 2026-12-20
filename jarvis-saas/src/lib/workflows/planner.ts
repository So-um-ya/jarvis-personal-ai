import "server-only";
import { z } from "zod";
import { getServerEnv } from "@/lib/env/server";
import { getOpenAI } from "@/lib/openai/client";
import type { AgentKind } from "@/types/database";
import type { AgentSpec } from "./agents";

const MAX_STEPS = 8;

interface PlannedStep {
  agent: AgentKind;
  title: string;
  instructions: string;
  runAt: string | null;
}

export class PlanningError extends Error {}

/** Formats "now" in the user's timezone so relative times ("tomorrow at 9") resolve correctly. */
function localNow(timezone: string) {
  const now = new Date();
  try {
    const local = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      dateStyle: "full",
      timeStyle: "long",
    }).format(now);
    return `${local} (${timezone}); UTC ${now.toISOString()}`;
  } catch {
    return `UTC ${now.toISOString()}`;
  }
}

/**
 * Turns a request into an ordered plan of agent steps using structured
 * output, then validates it before anything runs.
 */
export async function planWorkflow(input: {
  request: string;
  agents: AgentSpec[];
  attachedFiles: { id: string; name: string; kind: string }[];
  recentFiles: { id: string; name: string; kind: string }[];
  connectedApps: { slug: string; name: string }[];
  timezone: string;
}): Promise<{ title: string; steps: PlannedStep[] }> {
  const env = getServerEnv();
  const kinds = input.agents.map((a) => a.kind);

  const instructions = `You are Jarvis's workflow planner. Break the user's request into a short sequence of steps, each done by one specialist agent.

Agents available:
${input.agents.map((a) => `- ${a.kind}: ${a.role}`).join("\n")}

Rules:
- Use the fewest steps that do the job well (usually 1–4, never more than ${MAX_STEPS}).
- Steps run in order and each sees the results of earlier steps.
- Write each step's instructions so they are specific and self-contained: what to produce, for which platform(s), tone, length, and which files to use by id (e.g. "Use the user's photo beach.jpg, id <uuid>").
- Image posts: an image step (create, or edit the user's image), then a copywriter step for the text, then a publisher step.
- Instagram only publishes images and videos, never text alone: any workflow that posts to Instagram needs an image. Use an image the user attached, or include an image step that creates one, before the Instagram publisher step.
- Emails: put the exact recipient address in the publisher step's title and instructions ("Email the report to sam@company.com"). "Send it to me" means the user's own connected email address.
- Text-only posts: a copywriter step, then a publisher step. Do not add an image step unless the user wants an image.
- Anything that sends, posts, publishes, schedules or changes something in the user's apps must be done by a publisher step, after the content it uses. Use one publisher step per distinct delivery, in order.${kinds.includes("publisher") ? "" : " The publisher is NOT available (no connected apps): plan to produce the content only and say in a step title that it is ready to post manually."}
- Always include the publish step the user ultimately wants (e.g. "post to Instagram"), even when they want to review first. If the request mentions posting or publishing anywhere, including phrasing like "before approval and posting", "then post" or "once I say OK, post it", the final step must publish it. The workflow automatically pauses for the user's approval before every publisher step, so "review first" never means leaving the publish step out; it is the approval gate that waits for them. Example: "save the drafts to my email so I can review them before approval and posting" → steps: write drafts → "Email drafts for review" → "Post to Instagram". Only leave publishing out when the user says they will post it themselves.
- If the user wants to review content somewhere first (e.g. "save it to my email drafts", "send it to me"), add a publisher step for that delivery, then a separate later publisher step that publishes. Name each clearly, e.g. "Email drafts for review" then "Post to Instagram".
- Name publisher steps after exactly what they do and where ("Post to Instagram", "Send email to Sam"), so approvals are unambiguous.
- Add a research step only when the request needs facts, trends or sources.
- publish_at: only for publisher steps, and only when the user asked for a specific time ("tomorrow at 9am"). Use ISO 8601 with the user's UTC offset. Otherwise null.
- title: a short name for the whole workflow (max 8 words).

Current time: ${localNow(input.timezone)}
Connected apps: ${input.connectedApps.length ? input.connectedApps.map((a) => `${a.name} (${a.slug})`).join(", ") : "none"}
Files the user attached to this request: ${input.attachedFiles.length ? input.attachedFiles.map((f) => `${f.name} [${f.kind}, id ${f.id}]`).join("; ") : "none"}
Other recent files: ${input.recentFiles.length ? input.recentFiles.map((f) => `${f.name} [${f.kind}, id ${f.id}]`).join("; ") : "none"}`;

  const response = await getOpenAI().responses.create({
    model: env.OPENAI_AGENT_MODEL || env.OPENAI_TEXT_MODEL,
    instructions,
    input: input.request,
    store: false,
    text: {
      format: {
        type: "json_schema",
        name: "workflow_plan",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["title", "steps"],
          properties: {
            title: { type: "string" },
            steps: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["agent", "title", "instructions", "publish_at"],
                properties: {
                  agent: { type: "string", enum: kinds },
                  title: { type: "string" },
                  instructions: { type: "string" },
                  publish_at: { type: ["string", "null"] },
                },
              },
            },
          },
        },
      },
    },
  });

  const parsed = z
    .object({
      title: z.string().trim().min(1).max(120),
      steps: z
        .array(
          z.object({
            agent: z.enum(kinds as [AgentKind, ...AgentKind[]]),
            title: z.string().trim().min(1).max(200),
            instructions: z.string().trim().min(1).max(8000),
            publish_at: z.string().nullable(),
          }),
        )
        .min(1),
    })
    .safeParse(safeJson(response.output_text));
  if (!parsed.success) {
    throw new PlanningError("Jarvis couldn't turn that request into a plan. Try describing the outcome you want.");
  }

  const steps = parsed.data.steps.slice(0, MAX_STEPS).map((step) => {
    const at = step.agent === "publisher" && step.publish_at ? Date.parse(step.publish_at) : NaN;
    return {
      agent: step.agent,
      title: step.title,
      instructions: step.instructions,
      // Ignore times in the past or unparseable values.
      runAt: Number.isFinite(at) && at > Date.now() ? new Date(at).toISOString() : null,
    };
  });
  return { title: parsed.data.title, steps };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
