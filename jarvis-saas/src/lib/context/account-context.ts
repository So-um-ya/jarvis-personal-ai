import "server-only";
import { getIntegrationStatus } from "@/lib/env/server";
import { connectedToolkits, runAction } from "@/lib/integrations/composio";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { DbClient } from "@/lib/workflows/store";
import type { AppSnapshotRow, Json } from "@/types/database";

/**
 * Account context: Jarvis keeps a compact, regularly refreshed snapshot of
 * each connected app (latest emails and drafts, upcoming events, recent
 * files and posts, profile stats) so it can answer about them instantly.
 *
 * The app sends a heartbeat about once a minute while it's open; each app is
 * refreshed only when its snapshot is older than its own interval, which
 * keeps well inside the platforms' rate limits. Only read actions are used.
 */

type Item = Record<string, string>;
interface Section {
  title: string;
  items: Item[];
}
interface Snapshot {
  name: string;
  summary: string;
  profile?: Item;
  sections: Section[];
}

/** One read action and how to compact its result. */
interface Read {
  title: string;
  action: string;
  args: (ctx: Record<string, unknown>) => Record<string, unknown> | null;
  /** Fields to keep: label → path ("a.b"), alternatives with "|". */
  fields: Record<string, string>;
  max: number;
  /** A profile read: keeps fields from the object itself, not a list. */
  profile?: boolean;
  /** Profiles rarely change: reuse the last one instead of calling again. */
  reuse?: boolean;
  /** Extra per-item touches (e.g. Gmail's unread flag). */
  map?: (item: Record<string, unknown>, out: Item) => void;
}

interface Reader {
  name: string;
  /** Minimum time between refreshes. */
  everyMs: number;
  reads: Read[];
  summary: (s: Omit<Snapshot, "summary">) => string;
  /** Lines describing new items, for live calls. */
  news?: (fresh: Section[], previous: Section[] | undefined) => string[];
}

const MIN = 60_000;
const count = (s: Omit<Snapshot, "summary">, title: string) => s.sections.find((x) => x.title === title)?.items.length ?? 0;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Items whose id wasn't in the previous snapshot. */
function newItems(fresh: Section[], previous: Section[] | undefined, title: string) {
  const before = new Set((previous?.find((s) => s.title === title)?.items ?? []).map((i) => i.id));
  if (!previous) return [];
  return (fresh.find((s) => s.title === title)?.items ?? []).filter((i) => i.id && !before.has(i.id));
}

const READERS: Record<string, Reader> = {
  gmail: {
    name: "Gmail",
    everyMs: 1 * MIN,
    reads: [
      { title: "Account", action: "GMAIL_GET_PROFILE", args: () => ({}), fields: { email: "emailAddress", total_messages: "messagesTotal" }, max: 1, profile: true, reuse: true },
      {
        title: "Inbox",
        action: "GMAIL_FETCH_EMAILS",
        args: () => ({ query: "in:inbox", max_results: 15, include_payload: false, verbose: false }),
        fields: { id: "messageId", subject: "subject|preview.subject", from: "sender", date: "messageTimestamp", preview: "preview.body|messageText" },
        max: 15,
        map: (item, out) => {
          const labels = Array.isArray(item.labelIds) ? (item.labelIds as string[]) : [];
          if (labels.includes("UNREAD")) out.unread = "yes";
          if (labels.includes("IMPORTANT")) out.important = "yes";
        },
      },
      {
        title: "Recently sent",
        action: "GMAIL_FETCH_EMAILS",
        args: () => ({ query: "in:sent", max_results: 5, include_payload: false, verbose: false }),
        fields: { id: "messageId", to: "to", subject: "subject|preview.subject", date: "messageTimestamp" },
        max: 5,
      },
      {
        title: "Drafts",
        action: "GMAIL_LIST_DRAFTS",
        args: () => ({ max_results: 10, verbose: true }),
        fields: { id: "id", subject: "message.subject", to: "message.to", date: "message.messageTimestamp", preview: "message.preview.body|message.messageText" },
        max: 10,
      },
    ],
    summary: (s) => {
      const inbox = s.sections.find((x) => x.title === "Inbox")?.items ?? [];
      const unread = inbox.filter((i) => i.unread).length;
      return `${plural(inbox.length, "recent inbox email")} (${unread} unread), ${plural(count(s, "Drafts"), "draft")}`;
    },
    news: (fresh, previous) => newItems(fresh, previous, "Inbox").map((m) => `New email from ${m.from ?? "someone"}: “${m.subject ?? "(no subject)"}”`),
  },
  googlecalendar: {
    name: "Google Calendar",
    everyMs: 2 * MIN,
    reads: [
      {
        title: "Next 7 days",
        action: "GOOGLECALENDAR_EVENTS_LIST",
        args: () => ({
          calendarId: "primary",
          timeMin: new Date().toISOString(),
          timeMax: new Date(Date.now() + 7 * 24 * 3600_000).toISOString(),
          singleEvents: true,
          orderBy: "startTime",
          maxResults: 15,
        }),
        fields: { id: "id", title: "summary", start: "start.dateTime|start.date", end: "end.dateTime|end.date", location: "location", link: "htmlLink" },
        max: 15,
        map: (item, out) => {
          if (Array.isArray(item.attendees)) out.attendees = String(item.attendees.length);
        },
      },
    ],
    summary: (s) => `${plural(count(s, "Next 7 days"), "event")} in the next 7 days`,
    news: (fresh, previous) => newItems(fresh, previous, "Next 7 days").map((e) => `New calendar event: “${e.title ?? "Untitled"}” at ${e.start ?? "?"}`),
  },
  googledrive: {
    name: "Google Drive",
    everyMs: 10 * MIN,
    reads: [
      {
        title: "Recently changed files",
        action: "GOOGLEDRIVE_FIND_FILE",
        args: () => ({ q: "trashed = false", orderBy: "modifiedTime desc", pageSize: 10, fields: "files(id,name,mimeType,modifiedTime,webViewLink)" }),
        fields: { id: "id", name: "name", type: "mimeType", modified: "modifiedTime", link: "webViewLink" },
        max: 10,
      },
    ],
    summary: (s) => `${plural(count(s, "Recently changed files"), "recently changed file")}`,
  },
  googledocs: {
    name: "Google Docs",
    everyMs: 10 * MIN,
    reads: [
      { title: "Recent documents", action: "GOOGLEDOCS_SEARCH_DOCUMENTS", args: () => ({ max_results: 8 }), fields: { id: "id", name: "name|title", modified: "modifiedTime|modified_time", link: "webViewLink|url" }, max: 8 },
    ],
    summary: (s) => `${plural(count(s, "Recent documents"), "recent document")}`,
  },
  googlesheets: {
    name: "Google Sheets",
    everyMs: 10 * MIN,
    reads: [
      { title: "Recent spreadsheets", action: "GOOGLESHEETS_SEARCH_SPREADSHEETS", args: () => ({ max_results: 8 }), fields: { id: "id", name: "name|title", modified: "modifiedTime|modified_time", link: "webViewLink|url" }, max: 8 },
    ],
    summary: (s) => `${plural(count(s, "Recent spreadsheets"), "recent spreadsheet")}`,
  },
  notion: {
    name: "Notion",
    everyMs: 10 * MIN,
    reads: [
      {
        title: "Recently edited pages",
        action: "NOTION_SEARCH_NOTION_PAGE",
        args: () => ({ page_size: 10, direction: "descending", timestamp: "last_edited_time" }),
        fields: { id: "id", edited: "last_edited_time", link: "url" },
        max: 10,
        map: (item, out) => {
          const title = findText(item.properties, "plain_text");
          if (title) out.title = title.slice(0, 160);
        },
      },
    ],
    summary: (s) => `${plural(count(s, "Recently edited pages"), "recently edited page")}`,
  },
  youtube: {
    name: "YouTube",
    everyMs: 15 * MIN,
    reads: [
      {
        title: "Channel",
        action: "YOUTUBE_GET_CHANNEL_STATISTICS",
        args: () => ({ mine: true, part: "snippet,statistics" }),
        fields: { channel: "items.0.snippet.title", subscribers: "items.0.statistics.subscriberCount", views: "items.0.statistics.viewCount", videos: "items.0.statistics.videoCount" },
        max: 1,
        profile: true,
      },
      { title: "Latest videos", action: "YOUTUBE_LIST_CHANNEL_VIDEOS", args: () => ({ mine: true, maxResults: 5 }), fields: { id: "id.videoId|id", title: "snippet.title", published: "snippet.publishedAt" }, max: 5 },
    ],
    summary: (s) => `${s.profile?.subscribers ? `${s.profile.subscribers} subscribers, ` : ""}${plural(count(s, "Latest videos"), "recent video")}`,
  },
  instagram: {
    name: "Instagram",
    everyMs: 5 * MIN,
    reads: [
      {
        title: "Account",
        action: "INSTAGRAM_GET_USER_INFO",
        args: () => ({}),
        fields: { username: "username", name: "name", followers: "followers_count", following: "follows_count", posts: "media_count", type: "account_type" },
        max: 1,
        profile: true,
      },
      {
        title: "Recent posts",
        action: "INSTAGRAM_GET_IG_USER_MEDIA",
        args: () => ({ ig_user_id: "me", limit: 6, fields: "id,caption,media_type,timestamp,permalink,like_count,comments_count,media_url,thumbnail_url" }),
        fields: { id: "id", date: "timestamp", type: "media_type", likes: "like_count", comments: "comments_count", caption: "caption", link: "permalink", image: "thumbnail_url|media_url" },
        max: 6,
      },
    ],
    summary: (s) => `${s.profile?.username ? `@${s.profile.username}, ` : ""}${s.profile?.followers ? `${s.profile.followers} followers, ` : ""}${plural(count(s, "Recent posts"), "recent post")}`,
    news: (fresh, previous) => {
      // New comments on recent posts.
      const before = new Map((previous?.find((s) => s.title === "Recent posts")?.items ?? []).map((p) => [p.id, Number(p.comments ?? 0)]));
      if (!previous) return [];
      return (fresh.find((s) => s.title === "Recent posts")?.items ?? []).flatMap((p) => {
        const old = before.get(p.id);
        const now = Number(p.comments ?? 0);
        return old !== undefined && now > old ? [`${plural(now - old, "new comment")} on your Instagram post “${(p.caption ?? "").slice(0, 50)}”`] : [];
      });
    },
  },
  linkedin: {
    name: "LinkedIn",
    everyMs: 30 * MIN,
    reads: [{ title: "Profile", action: "LINKEDIN_GET_MY_INFO", args: () => ({}), fields: { name: "name|localizedFirstName", email: "email", headline: "headline|localizedHeadline" }, max: 1, profile: true }],
    summary: (s) => (s.profile?.name ? `Signed in as ${s.profile.name}` : "Connected"),
  },
  twitter: {
    name: "X",
    everyMs: 15 * MIN,
    reads: [
      {
        title: "Account",
        action: "TWITTER_USER_LOOKUP_ME",
        args: () => ({ user_fields: ["public_metrics", "description"] }),
        fields: { id: "data.id", username: "data.username", name: "data.name", followers: "data.public_metrics.followers_count", posts: "data.public_metrics.tweet_count" },
        max: 1,
        profile: true,
      },
      {
        title: "Recent posts",
        action: "TWITTER_GET_USER_POSTS",
        args: (ctx) => (ctx.twitterId ? { id: ctx.twitterId, max_results: 5, tweet_fields: ["created_at", "public_metrics"] } : null),
        fields: { id: "id", date: "created_at", text: "text", likes: "public_metrics.like_count", replies: "public_metrics.reply_count" },
        max: 5,
      },
    ],
    summary: (s) => `${s.profile?.username ? `@${s.profile.username}, ` : ""}${s.profile?.followers ? `${s.profile.followers} followers, ` : ""}${plural(count(s, "Recent posts"), "recent post")}`,
  },
  facebook: {
    name: "Facebook",
    everyMs: 15 * MIN,
    reads: [
      { title: "Pages", action: "FACEBOOK_LIST_MANAGED_PAGES", args: () => ({ limit: 5, fields: "id,name,category" }), fields: { id: "id", name: "name", category: "category" }, max: 5 },
      {
        title: "Recent page posts",
        action: "FACEBOOK_GET_PAGE_POSTS",
        args: (ctx) => (ctx.facebookPage ? { page_id: ctx.facebookPage, limit: 5, fields: "id,message,created_time,permalink_url" } : null),
        fields: { id: "id", date: "created_time", text: "message", link: "permalink_url" },
        max: 5,
      },
    ],
    summary: (s) => `${plural(count(s, "Pages"), "page")}, ${plural(count(s, "Recent page posts"), "recent post")}`,
  },
  reddit: {
    name: "Reddit",
    everyMs: 15 * MIN,
    reads: [
      { title: "Unread inbox", action: "REDDIT_LIST_INBOX_MESSAGES", args: () => ({ inbox_view: "unread", limit: 10 }), fields: { id: "data.name|data.id|name|id", from: "data.author|author", subject: "data.subject|subject", text: "data.body|body" }, max: 10 },
    ],
    summary: (s) => `${plural(count(s, "Unread inbox"), "unread message")}`,
  },
};

// ---- Compaction ---------------------------------------------------------------

function at(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((v, key) => (v && typeof v === "object" ? (v as Record<string, unknown>)[key] : undefined), value);
}

function firstValue(value: unknown, paths: string) {
  for (const path of paths.split("|")) {
    const v = at(value, path);
    if (v !== undefined && v !== null && v !== "" && typeof v !== "object") return v;
  }
  return undefined;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Some APIs return HTML-escaped text (Gmail previews: "didn&#39;t"). */
function decodeEntities(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Shortened text: entities decoded, whitespace collapsed, long values cut. */
function clip(value: unknown, max = 200) {
  const text = decodeEntities(String(value)).replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function findText(value: unknown, key: string, depth = 0): string | undefined {
  if (!value || typeof value !== "object" || depth > 6) return undefined;
  for (const [k, v] of Object.entries(value)) {
    if (k === key && typeof v === "string" && v.trim()) return v;
    const inner = findText(v, key, depth + 1);
    if (inner) return inner;
  }
  return undefined;
}

/** The main list in an action's result: the largest array of objects near the top. */
function mainList(data: unknown, depth = 0): Record<string, unknown>[] {
  if (Array.isArray(data)) return data.filter((x) => x && typeof x === "object") as Record<string, unknown>[];
  if (!data || typeof data !== "object" || depth > 3) return [];
  let best: Record<string, unknown>[] = [];
  for (const value of Object.values(data)) {
    const list = mainList(value, depth + 1);
    if (list.length > best.length) best = list;
  }
  return best;
}

function compact(record: Record<string, unknown>, read: Read): Item {
  const out: Item = {};
  for (const [label, paths] of Object.entries(read.fields)) {
    const value = firstValue(record, paths);
    if (value === undefined) continue;
    // Image URLs are signed links: shortening them would break them.
    out[label] = label === "image" ? String(value).slice(0, 2000) : clip(value, label === "preview" || label === "caption" || label === "text" ? 220 : 160);
  }
  read.map?.(record, out);
  return out;
}

// ---- Sync -----------------------------------------------------------------------

const running = new Set<string>();
// Missing table (schema.sql not re-run yet): check again every couple of minutes.
const RECHECK_MS = 2 * 60_000;
let missingSince = 0;

async function readApp(userId: string, slug: string, reader: Reader, previous?: Snapshot) {
  const ctx: Record<string, unknown> = {};
  const sections: Section[] = [];
  let profile: Item | undefined = previous?.profile;
  const errors: string[] = [];

  for (const read of reader.reads) {
    if (read.reuse && read.profile && previous?.profile) continue;
    const args = read.args(ctx);
    if (!args) continue;
    const result = await runAction(userId, read.action, args, {
      userConfirmed: false,
      // Only the read actions listed above ever run here.
      requireConfirmation: false,
      resolveFile: () => Promise.reject(new Error("No files in background reads.")),
    });
    if (!("success" in result) || !result.success) {
      errors.push(`${read.title}: ${String((result as { error?: unknown }).error ?? "failed").slice(0, 160)}`);
      // Keep the last good data for this section.
      const old = previous?.sections.find((s) => s.title === read.title);
      if (old) sections.push(old);
      continue;
    }
    const data = (result as { data?: unknown }).data;
    if (read.profile) {
      profile = { ...(profile ?? {}), ...compact((data ?? {}) as Record<string, unknown>, read) };
      if (slug === "twitter" && profile.id) ctx.twitterId = profile.id;
    } else {
      const items = mainList(data).slice(0, read.max).map((record) => compact(record, read));
      sections.push({ title: read.title, items });
      if (slug === "facebook" && read.title === "Pages") ctx.facebookPage = items[0]?.id;
    }
  }
  if (slug === "twitter" && profile?.id) ctx.twitterId = profile.id;
  const base = { name: reader.name, profile, sections };
  const snapshot: Snapshot = { ...base, summary: reader.summary(base) };
  const news = reader.news?.(sections, previous?.sections) ?? [];
  return { snapshot, news, error: errors.length ? errors.join(" · ").slice(0, 1000) : null };
}

/**
 * Refreshes the snapshots that are due for this user. Safe to call often:
 * each app has its own interval, and one sync runs per user at a time.
 */
export async function syncAccountContext(userId: string, options: { force?: boolean } = {}) {
  const waiting = missingSince && Date.now() - missingSince < RECHECK_MS;
  if (!getIntegrationStatus().apps || waiting || running.has(userId)) return { synced: [] as string[], skipped: true };
  running.add(userId);
  try {
    const db = getSupabaseAdmin();
    const [connected, existing] = await Promise.all([
      connectedToolkits(userId).catch(() => [] as string[]),
      db.from("app_snapshots").select("*").eq("user_id", userId),
    ]);
    if (existing.error) {
      if (existing.error.code === "42P01" || existing.error.code === "PGRST205") {
        if (!missingSince) console.warn("[context] app_snapshots table missing: run supabase/schema.sql to enable account context.");
        missingSince = Date.now();
      }
      return { synced: [], skipped: true };
    }
    missingSince = 0;
    const rows = new Map(existing.data.map((r) => [r.app, r]));

    // Forget apps that were disconnected.
    const gone = existing.data.filter((r) => !connected.includes(r.app)).map((r) => r.app);
    if (gone.length) await db.from("app_snapshots").delete().eq("user_id", userId).in("app", gone);

    const due = connected.filter((slug) => {
      const reader = READERS[slug];
      if (!reader) return false;
      const row = rows.get(slug);
      return options.force || !row || Date.now() - Date.parse(row.synced_at) >= reader.everyMs - 5_000;
    });

    const synced: string[] = [];
    // A few apps at a time.
    for (let i = 0; i < due.length; i += 3) {
      await Promise.all(
        due.slice(i, i + 3).map(async (slug) => {
          const row = rows.get(slug);
          const previous = row && row.data && typeof row.data === "object" && "sections" in (row.data as object) ? (row.data as unknown as Snapshot) : undefined;
          try {
            const { snapshot, news, error } = await readApp(userId, slug, READERS[slug], previous);
            const now = new Date().toISOString();
            await db.from("app_snapshots").upsert({
              user_id: userId,
              app: slug,
              data: snapshot as unknown as Json,
              summary: snapshot.summary.slice(0, 500),
              changes: news.slice(0, 10) as unknown as Json,
              error,
              synced_at: now,
              changed_at: news.length ? now : (row?.changed_at ?? null),
            });
            synced.push(slug);
          } catch (err) {
            console.error(`[context] ${slug}`, (err as Error).message);
          }
        }),
      );
    }
    return { synced, skipped: false };
  } finally {
    running.delete(userId);
  }
}

// ---- What Jarvis reads ----------------------------------------------------------

const MAX_CONTEXT_CHARS = 14_000;

/**
 * Shares the budget fairly between apps: small blocks keep everything, and
 * what they don't use goes to the larger ones, which are cut at a line. Every
 * app keeps its header and account line, so one busy inbox can't push the
 * others (their follower counts, events…) out of Jarvis's context.
 */
function fitBlocks(blocks: string[], budget: number) {
  const out = [...blocks];
  let left = budget;
  const order = blocks.map((b, i) => ({ i, length: b.length })).sort((a, b) => a.length - b.length);
  order.forEach(({ i, length }, n) => {
    const share = Math.floor(left / (order.length - n));
    if (length > share) {
      const lines = blocks[i].split("\n");
      let kept = "";
      for (const line of lines) {
        if (kept && kept.length + line.length + 1 > share - 12) break;
        kept += (kept ? "\n" : "") + line;
      }
      out[i] = `${kept}\n…(more)`;
    }
    left -= out[i].length;
  });
  return out;
}

function ago(iso: string) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
}

function line(item: Item) {
  // Images are for the app's page, not for Jarvis's context.
  const { id: _id, link, image: _image, ...rest } = item;
  void _id;
  void _image;
  const parts = Object.entries(rest).map(([k, v]) => (k === "unread" || k === "important" ? `[${k}]` : `${k}: ${v}`));
  return `- ${parts.join(" · ")}${link ? ` · ${link}` : ""}`;
}

/**
 * The snapshot as text for Jarvis's instructions (empty when there's none).
 * Reads only the database, so it never slows a reply down.
 */
export async function loadAccountContext(db: DbClient, userId: string) {
  const [snapshots, actions] = await Promise.all([loadSnapshots(db, userId), loadRecentActions(db, userId)]);
  return [snapshots, actions].filter(Boolean).join("\n\n");
}

/**
 * What Jarvis itself did in the user's apps lately, across every chat and
 * call (emails sent and to whom, posts, documents, events), so it can answer
 * "did you send it?" in a new conversation.
 */
async function loadRecentActions(db: DbClient, userId: string) {
  const since = new Date(Date.now() - 72 * 3600_000).toISOString();
  const { data, error } = await db
    .from("messages")
    .select("metadata, created_at")
    .eq("user_id", userId)
    .eq("role", "assistant")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error || !data) return "";
  const lines: string[] = [];
  for (const message of data) {
    const tools = ((message.metadata as { tools?: { name?: string; status?: string; label?: string; detail?: string }[] } | null)?.tools ?? []).filter(
      (t) => t.name === "run_app_action",
    );
    for (const t of tools.reverse()) {
      const when = new Date(message.created_at).toISOString().slice(0, 16).replace("T", " ");
      const what = (t.label ?? "").replace(/^Ran /, "").replace(/^Could not run /, "");
      lines.push(`- ${when} UTC · ${t.status === "done" ? "done" : "failed"} · ${what}${t.detail ? ` · ${t.detail.replace(/\s+/g, " ").slice(0, 160)}` : ""}`);
    }
    if (lines.length >= 25) break;
  }
  if (!lines.length) return "";
  return `# Actions you took in the user's apps recently (all conversations, newest first)
When the user asks whether you sent, posted or created something ("did you send that email?", "I didn't get it"), answer straight away from this list: what ran, when, and exactly who it went to. If they didn't receive it, point out the exact address it went to (a misheard address is the usual cause) and offer to resend to the right one. Workflows are separate (use workflow_status for those).
${lines.join("\n")}`;
}

async function loadSnapshots(db: DbClient, userId: string) {
  const { data, error } = await db.from("app_snapshots").select("*").eq("user_id", userId);
  if (error || !data?.length) return "";
  const rows = [...data].sort((a, b) => (READERS[a.app] ? Object.keys(READERS).indexOf(a.app) : 99) - (READERS[b.app] ? Object.keys(READERS).indexOf(b.app) : 99));
  const blocks = rows.map((row: AppSnapshotRow) => {
    const snapshot = row.data as unknown as Snapshot;
    const lines = [`## ${snapshot.name ?? row.app} (synced ${ago(row.synced_at)}): ${row.summary}`];
    if (snapshot.profile && Object.keys(snapshot.profile).length) {
      lines.push(`Account: ${Object.entries(snapshot.profile).filter(([k]) => k !== "id").map(([k, v]) => `${k}: ${v}`).join(" · ")}`);
    }
    for (const section of snapshot.sections ?? []) {
      if (!section.items.length) continue;
      lines.push(`${section.title}:`, ...section.items.map(line));
    }
    if (row.error) lines.push(`(Some of this couldn't refresh: ${row.error})`);
    return lines.join("\n");
  });
  const text = fitBlocks(blocks, MAX_CONTEXT_CHARS).join("\n\n");
  return `# The user's connected accounts (live snapshot)
Refreshed in the background (Gmail every minute, calendar every 2 minutes, others every 5–30 minutes). When the answer is here (follower and post counts, likes and comments on recent posts, latest emails, drafts, upcoming events, recent files), answer from it straight away, without calling tools, and say it's as of the last sync if timing matters. Use the app tools only for what isn't here: older items, full content, or to change something. If a tool returns less than this snapshot (e.g. no like counts), answer from the snapshot instead of saying you can't tell. Times are as the app reported them; convert to the user's time zone when you mention them.

${text}`;
}

/** Whether Jarvis keeps a live summary of this app. */
export const syncsApp = (slug: string) => slug in READERS;

/** One app's full snapshot, for its page. */
export async function getAppSnapshot(db: DbClient, userId: string, app: string) {
  const { data } = await db.from("app_snapshots").select("*").eq("user_id", userId).eq("app", app).maybeSingle();
  if (!data || !data.data || typeof data.data !== "object") return null;
  const snapshot = data.data as unknown as Snapshot;
  return {
    name: snapshot.name,
    summary: data.summary,
    profile: snapshot.profile ?? null,
    sections: snapshot.sections ?? [],
    syncedAt: data.synced_at,
    error: data.error,
  };
}

/** Per-app sync status, for the UI. */
export async function accountContextStatus(db: DbClient, userId: string) {
  const { data } = await db.from("app_snapshots").select("app, summary, synced_at, error").eq("user_id", userId);
  return (data ?? []).map((r) => ({ app: r.app, summary: r.summary, syncedAt: r.synced_at, error: r.error }));
}
