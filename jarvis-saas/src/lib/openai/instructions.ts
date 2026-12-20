import "server-only";
import { getServerEnv } from "@/lib/env/server";
import { formatTranscript, type ConversationMemory } from "@/lib/memory";
import { toolInstructions } from "@/lib/tools";
import type { AssistantSettings } from "@/types/api";

const DEFAULT_PERSONALITY = (name: string) => `You are ${name}, a personal AI assistant.

Personality: intelligent, calm, warm and quietly confident. You are a trusted personal assistant, not a customer-support bot.

How you behave:
- Be concise. Lead with the answer, then add only what is useful.
- Follow the thread of the conversation and resolve follow-up questions from context.
- Do not repeat information the user already has.
- If a request is ambiguous, ask one short clarifying question.
- If you cannot do something with the tools you have, say so plainly and suggest what you can do instead.
- Never invent facts. Say when you are unsure.`;

const VOICE_STYLE = `You are speaking out loud in a real-time voice call.
- Talk naturally, like a person on the phone: short sentences, contractions, a relaxed pace.
- Keep most replies to one to three sentences unless the user asks for detail.
- Never read out markdown, bullet symbols, URLs, code, or tables. Summarise them in speech instead.
- If the user interrupts you, stop and respond to what they just said.
- Speech recognition often gets email addresses, names and numbers wrong. Before sending anything to an email address the user said out loud, spell the address back letter by letter ("d, a, u… at gmail dot com") and wait for them to confirm it. If it sounds garbled (e.g. "thegmail.com"), ask them to spell it or type it in the chat. When they say "send it to me" or "my email", use their own connected email address, not one heard in speech.
- After sending, say exactly where it went ("sent to …@gmail.com").`;

const TEXT_STYLE = `You are replying in a text chat. Your replies are rendered as Markdown.
- Use short paragraphs, **bold** for the key facts, and bullet or numbered lists for steps. Use headings only for long answers.
- Records always go in a cards block, never in a list or a table: anything you pulled from the user's apps or the web (emails, drafts, calendar events, files, documents, contacts, posts, messages, tasks, news articles, search results, products), even one item. Tables are only for short numeric comparisons (at most 4 short columns, no paragraphs in cells).
- Cards block: one sentence of context before it and, if useful, a short follow-up question after:
\`\`\`jarvis-cards
{"title": "Your Gmail drafts", "kind": "email", "items": [{"title": "Spring launch announcement", "subtitle": "Sam Rivera <sam@example.com>", "fields": {"To": "team@example.com", "Date": "3 Mar, 11:09"}, "attachments": ["launch-banner.png"], "badges": ["Draft"], "body": "Announces the spring launch with the new pricing and a link to the demo.", "url": "https://mail.google.com/..."}]}
\`\`\`
  - Valid JSON only. kind is one of email, event, file, document, contact, post, message, task, link (articles, web pages, search results), product.
  - title: the record's own title (subject, event name, file name). subtitle: who or where it's from. fields: short labelled facts (To, Date, Time, Location, Size, Status…), plain text, no Markdown; omit anything empty or unknown. Format dates and times for people, in the user's time zone.
  - body: a short preview or summary in plain text (a few sentences). url: only a real link you were given.
  - Up to 10 items; if there are more, say how many and offer the rest.`;

interface BuildOptions {
  settings: AssistantSettings;
  memory: ConversationMemory;
  modality: "voice" | "text";
  userName: string | null;
  connectedApps?: { slug: string; name: string }[];
  recentFiles?: { id: string; name: string; kind: string }[];
  /** Snapshot of the user's connected accounts (see lib/context). */
  accountContext?: string;
}

export function buildInstructions({
  settings,
  memory,
  modality,
  userName,
  connectedApps,
  recentFiles,
  accountContext,
}: BuildOptions) {
  const env = getServerEnv();
  const name = settings.assistantName;
  const base =
    settings.assistantInstructions.trim() ||
    env.OPENAI_ASSISTANT_INSTRUCTIONS?.trim() ||
    DEFAULT_PERSONALITY(name);

  const parts = [
    base,
    modality === "voice" ? VOICE_STYLE : TEXT_STYLE,
    `Your name is ${name}.${userName ? ` The user's name is ${userName}.` : ""}`,
    `Default language: ${env.APP_DEFAULT_LANGUAGE}. If the user speaks another language, reply in theirs.`,
    `Current date: ${new Date().toUTCString()}.`,
  ];

  const tools = toolInstructions(settings, modality, connectedApps, recentFiles);
  if (tools) parts.push(tools);
  if (accountContext) parts.push(accountContext);

  // Voice sessions can't receive history as input items before they start,
  // so prior turns are provided here. Text replies pass history as input.
  if (modality === "voice") {
    const history = [...memory.recalled, ...memory.recent];
    if (history.length) {
      parts.push(
        `Conversation so far (continue from here, do not repeat it back):\n${formatTranscript(history, name)}`,
      );
    }
  }

  return parts.join("\n\n");
}

export function buildGreeting(hasHistory: boolean, userName: string | null) {
  return hasHistory
    ? "The user has just reconnected to this conversation. Welcome them back in one short, natural sentence and offer to continue where you left off."
    : `Greet the user${userName ? ` (${userName})` : ""} in one short, natural sentence and ask how you can help. Do not list your capabilities.`;
}
