import "server-only";
import { Composio } from "@composio/core";
import { ApiError } from "@/lib/api";
import { getServerEnv } from "@/lib/env/server";
import type { AppGroup, AppIntegration, ConnectionStatus } from "@/types/api";

/**
 * Connected apps through Composio. Each Jarvis user is a Composio user keyed
 * by their Supabase id; OAuth tokens are held by Composio, never by Jarvis.
 */

const METADATA_TTL_MS = 60 * 60 * 1000;

// Display grouping for the Connections page. Any other Composio toolkit added
// to COMPOSIO_TOOLKITS still works and is listed under "Other apps".
const SOCIAL = new Set(["twitter", "linkedin", "instagram", "facebook", "reddit", "youtube", "tiktok", "threads", "pinterest", "discord"]);
const PRODUCTIVITY = new Set(["notion", "slack", "trello", "asana", "linear", "clickup", "airtable", "todoist", "dropbox", "outlook", "microsoft_teams", "one_drive", "jira", "github", "calendly", "zoom"]);

function appGroup(slug: string): AppGroup {
  if (slug === "gmail" || slug.startsWith("google")) return "Google Workspace";
  if (PRODUCTIVITY.has(slug)) return "Productivity";
  if (SOCIAL.has(slug)) return "Social media";
  return "Other apps";
}

let client: Composio | undefined;
const toolkitMeta = new Map<string, { at: number; value: Omit<AppIntegration, "group" | "status" | "connectionId" | "connectedAt"> }>();
const authConfigIds = new Map<string, string>();

function config() {
  const env = getServerEnv();
  if (!env.COMPOSIO_API_KEY) {
    throw new ApiError(503, "apps_not_configured", "Connected apps are not configured. Set COMPOSIO_API_KEY.");
  }
  client ??= new Composio({ apiKey: env.COMPOSIO_API_KEY });
  return { client, env };
}

function composioError(error: unknown, action: string): never {
  if (error instanceof ApiError) throw error;
  const status = (error as { status?: number }).status;
  console.error(`[composio] ${action}`, error);
  throw new ApiError(
    502,
    "apps_unavailable",
    status === 401 || status === 403
      ? "Composio rejected the API key. Check COMPOSIO_API_KEY."
      : `Could not ${action}. ${(error as Error).message ?? ""}`.trim(),
  );
}

export function allowedToolkits() {
  return getServerEnv().COMPOSIO_TOOLKITS;
}

function assertAllowed(slug: string) {
  const normalized = slug.toLowerCase();
  if (!allowedToolkits().includes(normalized)) {
    throw new ApiError(404, "unknown_app", `"${slug}" is not an available app.`);
  }
  return normalized;
}

async function getToolkitMeta(slug: string) {
  const cached = toolkitMeta.get(slug);
  if (cached && Date.now() - cached.at < METADATA_TTL_MS) return cached.value;
  const { client } = config();
  try {
    const toolkit = await client.toolkits.get(slug);
    const value = {
      slug,
      name: toolkit.name,
      description: toolkit.meta.description ?? null,
      logo: toolkit.meta.logo ?? null,
    };
    toolkitMeta.set(slug, { at: Date.now(), value });
    return value;
  } catch (error) {
    console.error(`[composio] toolkit ${slug}`, error);
    // Still list the app so the user sees it; connecting will surface the error.
    return { slug, name: slug.charAt(0).toUpperCase() + slug.slice(1), description: null, logo: null };
  }
}

/** Names and logos of the apps this server offers, for public pages (no user data). */
export async function appCatalog(): Promise<{ slug: string; name: string; logo: string | null }[]> {
  if (!getServerEnv().COMPOSIO_API_KEY) return allowedToolkits().map((slug) => ({ slug, name: slug, logo: null }));
  const metas = await Promise.all(allowedToolkits().map(getToolkitMeta));
  return metas.map(({ slug, name, logo }) => ({ slug, name, logo }));
}

const STATUS: Record<string, ConnectionStatus> = {
  ACTIVE: "connected",
  INITIATED: "pending",
  INITIALIZING: "pending",
  EXPIRED: "expired",
  FAILED: "expired",
  INACTIVE: "expired",
  REVOKED: "disconnected",
};

async function listAccounts(userId: string) {
  const { client } = config();
  try {
    const response = await client.connectedAccounts.list({
      userIds: [userId],
      toolkitSlugs: allowedToolkits(),
      orderBy: "updated_at",
    });
    return response.items;
  } catch (error) {
    composioError(error, "load your connected apps");
  }
}

/** Every configured app with this user's connection state. */
export async function listIntegrations(userId: string): Promise<AppIntegration[]> {
  const [accounts, metas] = await Promise.all([
    listAccounts(userId),
    Promise.all(allowedToolkits().map(getToolkitMeta)),
  ]);
  return metas.map((meta) => {
    const forApp = accounts.filter((a) => a.toolkit.slug.toLowerCase() === meta.slug && !a.isDisabled);
    const account =
      forApp.find((a) => a.status === "ACTIVE") ??
      forApp.find((a) => STATUS[a.status] !== "disconnected");
    return {
      ...meta,
      group: appGroup(meta.slug),
      status: account ? (STATUS[account.status] ?? "disconnected") : "disconnected",
      connectionId: account?.id ?? null,
      connectedAt: account?.status === "ACTIVE" ? account.createdAt : null,
    };
  });
}

/** Slugs of apps this user can act on right now. */
export async function connectedToolkits(userId: string) {
  const accounts = await listAccounts(userId);
  return Array.from(
    new Set(
      accounts
        .filter((a) => a.status === "ACTIVE" && !a.isDisabled)
        .map((a) => a.toolkit.slug.toLowerCase()),
    ),
  );
}

async function resolveAuthConfig(slug: string) {
  const { client, env } = config();
  const pinned = env.COMPOSIO_AUTH_CONFIGS[slug];
  if (pinned) return pinned;
  const cached = authConfigIds.get(slug);
  if (cached) return cached;
  try {
    const existing = await client.authConfigs.list({ toolkit: slug });
    let id = existing.items[0]?.id;
    if (!id) {
      const toolkit = await client.toolkits.get(slug);
      if (!toolkit.authConfigDetails?.length) {
        throw new ApiError(
          422,
          "auth_config_required",
          `${toolkit.name} needs an auth config. Create one in the Composio dashboard and set COMPOSIO_AUTH_CONFIGS.`,
        );
      }
      id = (
        await client.authConfigs.create(slug, {
          type: "use_composio_managed_auth",
          name: `Jarvis ${toolkit.name}`,
        })
      ).id;
    }
    authConfigIds.set(slug, id);
    return id;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if ((error as { status?: number }).status === 400) {
      throw new ApiError(
        422,
        "auth_config_required",
        `Composio has no managed login for ${slug}. Create an auth config in the Composio dashboard and set COMPOSIO_AUTH_CONFIGS.`,
      );
    }
    composioError(error, `prepare the ${slug} connection`);
  }
}

/** Starts Composio's hosted connect flow and returns where to send the user. */
export async function createConnectLink(userId: string, slug: string, callbackUrl: string) {
  const toolkit = assertAllowed(slug);
  const { client } = config();
  const authConfigId = await resolveAuthConfig(toolkit);
  try {
    const request = await client.connectedAccounts.link(userId, authConfigId, { callbackUrl });
    if (!request.redirectUrl) {
      throw new ApiError(502, "apps_unavailable", "Composio did not return a sign-in link.");
    }
    return request.redirectUrl;
  } catch (error) {
    composioError(error, `start the ${toolkit} connection`);
  }
}

export async function disconnect(userId: string, connectionId: string) {
  const accounts = await listAccounts(userId);
  // Ownership check: only accounts listed for this user can be removed.
  if (!accounts.some((a) => a.id === connectionId)) {
    throw new ApiError(404, "not_found", "Connection not found.");
  }
  try {
    await config().client.connectedAccounts.delete(connectionId);
  } catch (error) {
    composioError(error, "disconnect the app");
  }
}

// ---------------------------------------------------------------------------
// Actions used by the assistant's tools
// ---------------------------------------------------------------------------

/**
 * An app's full action catalogue, cached per toolkit (it is the same for every
 * user). Composio's server-side search matches too few actions to rely on, so
 * Jarvis always sees the whole catalogue and we rank it locally.
 */
interface CatalogAction {
  slug: string;
  name: string;
  description: string;
  readOnly: boolean;
  version?: string;
  toolkit: string;
  parameters: Record<string, unknown>;
}

const CATALOG_TTL_MS = 60 * 60 * 1000;
// Stays under the 16k tool-output cap in lib/tools.
const FIND_BUDGET_CHARS = 15000;
const catalogs = new Map<string, { at: number; actions: CatalogAction[] }>();

/** Hints Composio publishes on its tools (MCP-style annotations). */
function isReadOnly(tags: string[] | undefined) {
  return Boolean(tags?.includes("readOnlyHint"));
}

async function getCatalog(toolkit: string): Promise<CatalogAction[]> {
  const cached = catalogs.get(toolkit);
  if (cached && Date.now() - cached.at < CATALOG_TTL_MS) return cached.actions;
  try {
    const tools = await config().client.tools.getRawComposioTools({ toolkits: [toolkit], limit: 500 });
    const actions = tools.map((tool) => ({
      slug: tool.slug,
      name: tool.name,
      description: tool.description ?? "",
      readOnly: isReadOnly(tool.tags),
      version: tool.version,
      toolkit,
      parameters: (tool.inputParameters ?? {}) as Record<string, unknown>,
    }));
    catalogs.set(toolkit, { at: Date.now(), actions });
    return actions;
  } catch (error) {
    composioError(error, `load ${toolkit} actions`);
  }
}

/** What Jarvis can do in an app (its action catalogue), for the app's page. */
export async function appActions(slug: string) {
  const toolkit = assertAllowed(slug);
  if (!getServerEnv().COMPOSIO_API_KEY) return [];
  return (await getCatalog(toolkit)).map(({ slug, name, description, readOnly }) => ({ slug, name, description: summary(description, 220), readOnly }));
}

const STOP_WORDS = new Set(["the", "and", "for", "with", "from", "that", "this", "all", "any", "can", "you", "please", "about", "into", "some", "what", "who", "how", "out", "get", "find", "read"]);

// How people phrase requests vs. how actions are named.
const INTENT_VERBS: Record<string, string[]> = {
  read: ["fetch", "get", "list", "search"],
  latest: ["fetch", "list"],
  recent: ["fetch", "list"],
  new: ["fetch", "list"],
  unread: ["fetch", "list"],
  find: ["search", "fetch", "list", "get"],
  search: ["search", "fetch", "list"],
  look: ["search", "fetch", "get"],
  show: ["fetch", "get", "list"],
  check: ["fetch", "get", "list"],
  get: ["get", "fetch", "list"],
  open: ["get", "fetch"],
  write: ["create", "draft", "send"],
  compose: ["draft", "send", "create"],
  reply: ["reply", "send"],
  post: ["create", "post", "publish"],
  share: ["share", "create", "post"],
  upload: ["upload", "create"],
  remove: ["delete", "trash", "remove"],
  trash: ["trash", "delete"],
  edit: ["update", "edit", "modify"],
  change: ["update", "modify"],
  schedule: ["create", "event", "schedule"],
};
const READ_INTENT = new Set(["read", "latest", "recent", "new", "unread", "find", "search", "look", "show", "check", "get", "open", "summarise", "summarize", "analyse", "analyze", "list", "what", "how"]);

function words(text: string) {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function stem(word: string) {
  return word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word;
}

/**
 * Ranks actions for a task: rare matching words count more than words every
 * action shares (e.g. "email" in Gmail), intent words map to action verbs,
 * and read-style requests favour read-only actions.
 */
function rank(actions: CatalogAction[], task: string) {
  const raw = words(task);
  const expanded = new Map<string, number>();
  for (const word of raw) {
    if (word.length > 2 && !STOP_WORDS.has(word)) expanded.set(stem(word), 1);
    for (const verb of INTENT_VERBS[word] ?? []) expanded.set(verb, Math.max(expanded.get(verb) ?? 0, 0.8));
  }
  const readIntent = raw.some((w) => READ_INTENT.has(w));
  const docs = actions.map((a) => ({
    action: a,
    slug: words(a.slug).map(stem),
    text: `${a.name} ${a.description}`.toLowerCase(),
  }));
  const idf = (term: string) => {
    const df = docs.filter((d) => d.slug.includes(term) || d.text.includes(term)).length;
    return Math.log((docs.length + 1) / (df + 0.5));
  };
  const weights = [...expanded].map(([term, w]) => [term, w * idf(term)] as const);

  return docs
    .map((d) => {
      let score = weights.reduce(
        (sum, [term, w]) => sum + (d.slug.includes(term) ? 3 * w : 0) + (d.text.includes(term) ? w : 0),
        0,
      );
      if (readIntent && d.action.readOnly) score *= 1.5;
      return { action: d.action, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((r) => r.action);
}

function summary(description: string, max: number) {
  const first = description.split(/(?<=\.)\s/)[0] ?? description;
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
}

/** Composio describes file inputs as a "FileUploadable" { name, mimetype, s3key } object. */
function isFileParameter(schema: Record<string, unknown>) {
  if (schema.file_uploadable === true || schema.title === "FileUploadable") return true;
  const props = schema.properties as Record<string, unknown> | undefined;
  return Boolean(props && "s3key" in props && "mimetype" in props);
}

/**
 * Shrinks a JSON schema for the model: keeps structure, types, enums,
 * defaults and required fields; shortens descriptions; limits nesting.
 */
function compactSchema(schema: unknown, depth = 0): unknown {
  if (!schema || typeof schema !== "object") return schema;
  if (Array.isArray(schema)) return schema.map((s) => compactSchema(s, depth));
  const source = schema as Record<string, unknown>;
  // File parameters: Jarvis passes a reference to a file in the user's Files.
  if (isFileParameter(source)) {
    return {
      type: "string",
      description: `A file from the user's Files, written as "jarvis-file:<file id>".${typeof source.description === "string" ? ` ${summary(source.description, 160)}` : ""}`,
    };
  }
  const out: Record<string, unknown> = {};
  for (const key of ["type", "enum", "default", "required", "format", "examples"]) {
    if (key in source) out[key] = key === "examples" ? (source[key] as unknown[]).slice?.(0, 2) : source[key];
  }
  if (typeof source.description === "string") out.description = summary(source.description, 220);
  if (depth >= 4) return out;
  if (source.properties && typeof source.properties === "object") {
    out.properties = Object.fromEntries(
      Object.entries(source.properties as Record<string, unknown>).map(([k, v]) => [k, compactSchema(v, depth + 1)]),
    );
  }
  for (const key of ["items", "anyOf", "oneOf", "allOf"]) {
    if (key in source) out[key] = compactSchema(source[key], depth + 1);
  }
  return out;
}

async function requireConnected(userId: string, app: string) {
  const toolkit = assertAllowed(app);
  if (!(await connectedToolkits(userId)).includes(toolkit)) {
    throw new ApiError(409, "app_not_connected", `${toolkit} is not connected. The user can connect it on the Connections page.`);
  }
  return toolkit;
}

/** Finds an action in the catalogues of the user's connected apps. */
async function lookupAction(userId: string, slug: string) {
  const normalized = slug.trim().toUpperCase();
  for (const toolkit of await connectedToolkits(userId)) {
    if (!allowedToolkits().includes(toolkit)) continue;
    const action = (await getCatalog(toolkit)).find((a) => a.slug === normalized);
    if (action) return action;
  }
  return null;
}

export async function findActions(userId: string, app: string, task: string) {
  const toolkit = await requireConnected(userId, app);
  const ranked = rank(await getCatalog(toolkit), task);
  const build = (bestCount: number, width: number) => ({
    app: toolkit,
    total: ranked.length,
    bestMatches: ranked.slice(0, bestCount).map((a) => ({
      action: a.slug,
      description: summary(a.description, 300),
      readOnly: a.readOnly,
      parameters: compactSchema(a.parameters),
    })),
    otherActions: ranked
      .slice(bestCount)
      .map((a) => `${a.slug}${a.readOnly ? " [read-only]" : ""}${width ? `: ${summary(a.description, width)}` : ""}`),
    next: "Use a best match with run_app_action, or call get_app_action for the parameters of any other action.",
  });
  // Every action must stay visible, so shrink detail until the result fits
  // the tool output budget instead of letting it be cut off.
  for (const [bestCount, width] of [[3, 120], [3, 70], [2, 40], [1, 0], [0, 0]] as const) {
    const result = build(bestCount, width);
    if (JSON.stringify(result).length <= FIND_BUDGET_CHARS) return result;
  }
  return build(0, 0);
}

export async function describeAction(userId: string, slug: string) {
  const action = await lookupAction(userId, slug);
  if (!action) {
    return { error: `No action ${slug} in the user's connected apps. Use find_app_actions to see what exists.` };
  }
  return {
    action: action.slug,
    app: action.toolkit,
    description: summary(action.description, 600),
    readOnly: action.readOnly,
    parameters: compactSchema(action.parameters),
  };
}

type FileResolver = (id: string) => Promise<{ name: string; mimeType: string; bytes: Uint8Array }>;

const FILE_REF = /^jarvis-file:([0-9a-f-]{36})$/i;

/** Replaces "jarvis-file:<id>" values with files staged on Composio for this action. */
async function stageFiles(value: unknown, action: CatalogAction, resolve: FileResolver): Promise<unknown> {
  if (typeof value === "string") {
    const match = value.trim().match(FILE_REF);
    if (!match) return value;
    const file = await resolve(match[1]);
    return config().client.files.upload({
      file: new File([file.bytes as Uint8Array<ArrayBuffer>], file.name, { type: file.mimeType }),
      toolSlug: action.slug,
      toolkitSlug: action.toolkit,
    });
  }
  if (Array.isArray(value)) return Promise.all(value.map((v) => stageFiles(v, action, resolve)));
  if (value && typeof value === "object") {
    const entries = await Promise.all(
      Object.entries(value).map(async ([k, v]) => [k, await stageFiles(v, action, resolve)] as const),
    );
    return Object.fromEntries(entries);
  }
  return value;
}

/** Unknown or missing arguments for an action, as a message the model can act on; null when fine. */
function checkArguments(action: CatalogAction, args: Record<string, unknown>) {
  const schema = action.parameters as { properties?: Record<string, { type?: unknown }>; required?: string[]; additionalProperties?: unknown };
  const props = schema.properties;
  if (!props || !Object.keys(props).length) return null;
  const accepted = Object.keys(props);
  const unknown = schema.additionalProperties ? [] : Object.keys(args).filter((k) => !(k in props));
  const missing = (schema.required ?? []).filter((k) => args[k] === undefined || args[k] === null || args[k] === "");
  if (!unknown.length && !missing.length) return null;
  const list = accepted.map((k) => `${k}${(schema.required ?? []).includes(k) ? " (required)" : ""}`).join(", ");
  return [
    unknown.length ? `Unknown parameter${unknown.length > 1 ? "s" : ""} ${unknown.map((k) => `"${k}"`).join(", ")}: the app would silently ignore ${unknown.length > 1 ? "them" : "it"}.` : "",
    missing.length ? `Missing required parameter${missing.length > 1 ? "s" : ""} ${missing.map((k) => `"${k}"`).join(", ")}.` : "",
    `${action.slug} accepts: ${list}. Call again with the right parameter names (use get_app_action for details).`,
  ]
    .filter(Boolean)
    .join(" ");
}

export async function runAction(
  userId: string,
  slug: string,
  args: Record<string, unknown>,
  options: { userConfirmed: boolean; requireConfirmation: boolean; resolveFile: FileResolver },
) {
  const action = await lookupAction(userId, slug);
  if (!action) {
    return { error: `No action ${slug} in the user's connected apps. Use find_app_actions to see what exists.` };
  }
  // Anything not marked read-only can publish, send, change or delete data.
  // Unless the user has turned this off, it runs only after they agree.
  if (options.requireConfirmation && !action.readOnly && !options.userConfirmed) {
    return {
      error:
        "Confirmation required. This action can change data on the user's account. Describe exactly what will happen, ask the user to confirm, and call again with user_confirmed set to true only after they agree.",
    };
  }

  // Apps silently ignore arguments they don't know (e.g. "content" where the
  // action expects "text"), which "succeeds" while dropping the user's data.
  // Catch that here and say exactly which parameters the action accepts.
  const problem = checkArguments(action, args);
  if (problem) return { success: false, error: problem };

  let staged: Record<string, unknown>;
  try {
    staged = (await stageFiles(args, action, options.resolveFile)) as Record<string, unknown>;
  } catch (error) {
    console.error(`[composio] staging files for ${action.slug}`, error);
    return { success: false, error: `Could not attach the file: ${(error as Error).message}` };
  }

  try {
    const result = await config().client.tools.execute(action.slug, {
      userId,
      arguments: staged,
      ...(action.version ? { version: action.version } : { dangerouslySkipVersionCheck: true }),
    });
    return result.successful
      ? { success: true, data: result.data }
      : { success: false, error: result.error ?? "The action failed." };
  } catch (error) {
    console.error(`[composio] execute ${action.slug}`, error);
    return { success: false, error: (error as Error).message ?? "The action failed." };
  }
}
