import "server-only";
import type { ResponseFunctionToolCall, ResponseInput } from "openai/resources/responses/responses";
import { getServerEnv } from "@/lib/env/server";
import { executeTool, pendingStep, responsesToolDefinitions, type ToolContext } from "@/lib/tools";
import type { Message, ReplyEvent } from "@/types/api";
import { getOpenAI } from "./client";

/**
 * Runs one text turn with the Responses API, executing tool calls on the
 * server until the model produces its answer (or the step limit is reached).
 * Yields events for the client as they happen.
 */
export async function* runTextReply(options: {
  instructions: string;
  history: Message[];
  tools: ToolContext;
  signal: AbortSignal;
}): AsyncGenerator<ReplyEvent> {
  const env = getServerEnv();
  const tools = responsesToolDefinitions(options.tools.settings);

  let input: ResponseInput = options.history.map((m) => ({
    role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
    content: m.content,
  }));
  let previousResponseId: string | undefined;
  let wroteText = false;

  for (let step = 0; ; step++) {
    // On the final allowed step the model must answer with what it has.
    const lastStep = step >= env.APP_MAX_TOOL_STEPS;
    const stream = await getOpenAI().responses.create(
      {
        model: env.OPENAI_TEXT_MODEL,
        instructions: options.instructions,
        input,
        ...(previousResponseId ? { previous_response_id: previousResponseId } : {}),
        ...(tools.length ? { tools, tool_choice: lastStep ? ("none" as const) : ("auto" as const) } : {}),
        stream: true,
        // Stored so tool results can continue the same response chain.
        store: true,
      },
      { signal: options.signal },
    );

    const calls: ResponseFunctionToolCall[] = [];
    let separated = !wroteText;
    for await (const event of stream) {
      switch (event.type) {
        case "response.output_text.delta":
          if (!separated) {
            yield { type: "text", delta: "\n\n" };
            separated = true;
          }
          wroteText = true;
          yield { type: "text", delta: event.delta };
          break;
        case "response.output_item.done":
          if (event.item.type === "function_call") calls.push(event.item);
          break;
        case "response.completed":
          previousResponseId = event.response.id;
          break;
        case "response.failed":
          throw new Error(event.response.error?.message ?? "Response failed");
        case "error":
          throw new Error(event.message);
      }
    }

    if (!calls.length) return;

    const outputs: ResponseInput = [];
    for (const call of calls) {
      yield { type: "tool", step: pendingStep(options.tools.settings, call.call_id, call.name, call.arguments) };
      const result = await executeTool(options.tools, {
        id: call.call_id,
        name: call.name,
        arguments: call.arguments,
      });
      yield { type: "tool", step: result.step };
      if (result.browser) yield { type: "browser", view: result.browser };
      outputs.push({ type: "function_call_output", call_id: call.call_id, output: result.output });
    }
    input = outputs;
  }
}
