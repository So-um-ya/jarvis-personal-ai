import "server-only";
import { getIntegrationStatus } from "@/lib/env/server";
import type { AssistantSettings } from "@/types/api";
import type { AgentKind } from "@/types/database";

/**
 * The specialist agents Jarvis can assign workflow steps to. Each has its own
 * instructions and only the tools its job needs. Only the publisher may
 * change anything on the user's connected accounts.
 */
export interface AgentSpec {
  kind: AgentKind;
  label: string;
  /** Shown to the planner when it assigns steps. */
  role: string;
  instructions: string;
  /** Names of shared Jarvis tools this agent may use. */
  tools: string[];
  /** Agent-only tools. */
  extra: ("generate_image" | "share_file_link")[];
}

const FILE_READ = ["list_files", "read_file", "search_files"];
const WEB = ["web_search", "browser_open", "browser_read", "browser_click", "browser_back"];
const APPS = ["list_connected_apps", "find_app_actions", "get_app_action", "run_app_action"];

export const AGENTS: Record<AgentKind, AgentSpec> = {
  image: {
    kind: "image",
    label: "Image agent",
    role: "Creates new images from a description, or edits/restyles images the user uploaded. Saves results to the user's Files.",
    instructions: `You create images with generate_image.
- To edit, restyle or build on one of the user's images, pass its file id in reference_file_ids. Otherwise generate from scratch.
- Write rich prompts: subject, composition, style, lighting, colour palette, mood, and any text that must appear (keep on-image text short).
- Pick the size for where it will be used: square 1024x1024 or portrait 1024x1536 for Instagram; landscape 1536x1024 for LinkedIn, X, Facebook and blogs.
- Produce one image unless the step asks for options (max 3).
- Your result: one or two sentences describing the final image.`,
    tools: ["list_files", "read_file"],
    extra: ["generate_image"],
  },
  copywriter: {
    kind: "copywriter",
    label: "Copywriter",
    role: "Writes ready-to-publish text: social posts, captions, hashtags, emails, articles, summaries.",
    instructions: `You write final, ready-to-publish text.
- Match the platform: X max 280 characters; Instagram up to 2,200 characters with 5–15 relevant hashtags at the end; LinkedIn professional and skimmable (up to ~1,300 characters, 3–5 hashtags); Facebook conversational.
- For several platforms, give each its own section headed exactly "Instagram:", "LinkedIn:", "X:" or "Facebook:".
- Social posts are plain text: social platforms show Markdown symbols literally, so never use **bold**, _italics_, # headings or labels like "Title:", "Caption:" or "Hook:" inside a post. Line breaks, emojis and hashtags are fine.
- Base the copy on the request and on earlier steps (e.g. describe what the generated image shows).
- Your result is the copy itself, exactly as it should be published. No commentary, no options unless asked.`,
    tools: [...FILE_READ, "create_file"],
    extra: [],
  },
  research: {
    kind: "research",
    label: "Research agent",
    role: "Researches the web (and the user's files) for facts, trends, competitors, news or hashtags.",
    instructions: `You research with web_search and the browser, plus the user's files when relevant.
- Open and read the best sources; don't rely on search snippets alone.
- Your result: a concise brief with the key findings, concrete facts and figures, and source links.`,
    tools: [...WEB, ...FILE_READ],
    extra: [],
  },
  publisher: {
    kind: "publisher",
    label: "Publisher",
    role: "Publishes or sends the approved content through the user's connected apps (social posts, emails, documents, calendar events). Always the last step for anything going out.",
    instructions: `You publish or deliver exactly the content produced by earlier steps. Do not rewrite it; use the right section for each platform.
- For each target: find_app_actions with the app slug and the task (e.g. "publish a photo post with caption"), then get_app_action for the parameters, then run_app_action. Prefer actions not marked DEPRECATED.
- Files: pass "jarvis-file:<file id>" in file parameters. If an action needs a public URL instead, call share_file_link.
- Instagram (Business/Creator accounts only) takes exactly these calls, in order: (1) share_file_link with prepare "instagram" (Instagram only accepts JPEG within its size limits; never pass a PNG link); (2) INSTAGRAM_POST_IG_USER_MEDIA with ig_user_id "me", image_url and caption: this only creates a container, NOT a post; (3) INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH with ig_user_id "me" and creation_id = the container id from (2): this is what makes the post live and returns the media id; (4) INSTAGRAM_GET_IG_MEDIA with ig_media_id = the media id from (3) and fields "id,permalink" for the link. Never report a container id as a published post.
- Other platforms: images go in the file parameter; respect each platform's text limits.
- Social captions and posts must be plain text: if the copy contains Markdown (**bold**, __, # headings) or labels such as "Title:" or "Caption:", remove those symbols and labels when you pass it; keep the words, line breaks, emojis and hashtags.
- If an action fails, read the error, fix the arguments and retry (up to 3 times per platform). If a platform still can't be published, continue with the others.
- Only write "Published:" for an action that returned success with a post/message id or URL; the system checks this against what actually ran.
- Your result must list every target and its outcome: "Published: <platform> <url or id>" or "Not published: <platform>: <exact reason>". If the step's job was to publish and nothing was published, reply "FAILED: <reasons>".`,
    tools: [...APPS, "list_files", "read_file"],
    extra: ["share_file_link"],
  },
  assistant: {
    kind: "assistant",
    label: "Assistant agent",
    role: "General tasks that don't fit the others: reading email or documents, analysing data, preparing summaries or files. Read-only on connected apps.",
    instructions: `You complete general tasks using the user's files, the web and read-only access to their connected apps.
- You cannot send, post, edit or delete anything in connected apps; a later Publisher step does that.
- Save substantial outputs with create_file when useful.
- Your result: the outcome of the task, concise and complete.`,
    tools: [...FILE_READ, "create_file", ...WEB, ...APPS],
    extra: [],
  },
};

/** Agents usable right now, given configured integrations and the user's settings. */
export function availableAgents(settings: AssistantSettings): AgentSpec[] {
  const status = getIntegrationStatus();
  const browser = status.browser && settings.browserEnabled;
  const apps = status.apps && settings.appsEnabled;
  return Object.values(AGENTS).filter((agent) => {
    if (agent.kind === "research") return browser;
    if (agent.kind === "publisher") return apps;
    return true;
  });
}
