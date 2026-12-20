import "server-only";
import { ApiError } from "@/lib/api";
import { runAction } from "@/lib/integrations/composio";
import type { PreviewContent, PreviewRef } from "@/types/api";

/**
 * Previews of what Jarvis wrote in the user's apps. `previewFor` recognises,
 * from an app action's result, the document/sheet/page/email/event/post it
 * created or changed; `readPreview` reads it back through the user's own
 * connected account, so the in-app preview shows the real content (private
 * Google and Notion pages can't be shown by an embedded browser).
 */

type Data = Record<string, unknown> | null | undefined;

const READ_ONLY = /_(GET|LIST|SEARCH|FETCH|FIND|READ|CHECK|COUNT|EXPORT|DOWNLOAD|LOOKUP|WHO_AM_I)(_|$)/;

/** The first string/number found at any of these paths. */
function pick(source: unknown, ...paths: string[]): string | undefined {
  for (const path of paths) {
    const value = path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), source);
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return undefined;
}

const clip = (text: string | undefined, max = 300) => (text && text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** What an app action created or changed, as something the preview window can show; null for reads. */
export function previewFor(action: string, args: Record<string, unknown>, data: Data): PreviewRef | null {
  const slug = action.toUpperCase();
  if (READ_ONLY.test(slug)) return null;
  const app = slug.split("_")[0].toLowerCase();
  const d = (data ?? {}) as Record<string, unknown>;

  if (app === "googledocs") {
    const id = pick(d, "documentId", "document_id", "id", "data.documentId", "data.id") ?? pick(args, "document_id", "documentId", "id");
    if (!id) return null;
    return { type: "preview", app, kind: "document", id, url: `https://docs.google.com/document/d/${id}/edit`, title: clip(pick(d, "title", "data.title") ?? pick(args, "title")) };
  }
  if (app === "googlesheets") {
    const id = pick(d, "spreadsheetId", "spreadsheet_id", "data.spreadsheetId", "id") ?? pick(args, "spreadsheet_id", "spreadsheetId");
    if (!id) return null;
    return { type: "preview", app, kind: "sheet", id, url: `https://docs.google.com/spreadsheets/d/${id}/edit`, title: clip(pick(d, "properties.title", "title") ?? pick(args, "title", "sheet_name")) };
  }
  if (app === "googledrive") {
    const id = pick(d, "id", "data.id", "file.id", "fileId") ?? pick(args, "file_id", "fileId");
    if (!id) return null;
    return { type: "preview", app, kind: "drive_file", id, url: pick(d, "webViewLink", "data.webViewLink") ?? `https://drive.google.com/file/d/${id}/view`, title: clip(pick(d, "name", "data.name", "title")) };
  }
  if (app === "notion") {
    const id = pick(d, "id", "data.id", "page_id") ?? pick(args, "page_id", "block_id", "parent_id");
    if (!id) return null;
    return { type: "preview", app, kind: "notion_page", id, url: pick(d, "url", "data.url") ?? `https://www.notion.so/${id.replace(/-/g, "")}`, title: clip(pick(args, "title")) };
  }
  if (app === "gmail" && /SEND|DRAFT|REPLY|FORWARD/.test(slug)) {
    const to = [pick(args, "recipient_email", "to"), ...(Array.isArray(args.extra_recipients) ? (args.extra_recipients as string[]) : [])].filter(Boolean).join(", ");
    const id = pick(d, "id", "data.id", "messageId", "draft.id");
    return {
      type: "preview",
      app,
      kind: "email",
      id,
      url: id ? `https://mail.google.com/mail/u/0/#${/DRAFT/.test(slug) ? "drafts" : "sent"}/${pick(d, "threadId", "message.threadId") ?? id}` : "https://mail.google.com/mail/u/0/#sent",
      title: clip(pick(args, "subject")) ?? "Email",
      fields: { ...(to ? { To: to } : {}), ...(pick(args, "cc") ? { Cc: String(args.cc) } : {}), Status: /DRAFT/.test(slug) ? "Saved as a draft" : "Sent" },
      body: clip(pick(args, "body", "message_body", "text"), 20000),
    };
  }
  if (app === "googlecalendar") {
    const url = pick(d, "htmlLink", "data.htmlLink", "response_data.htmlLink");
    const start = pick(d, "start.dateTime", "start.date", "data.start.dateTime", "response_data.start.dateTime") ?? pick(args, "start_datetime", "start_time");
    const end = pick(d, "end.dateTime", "end.date", "data.end.dateTime", "response_data.end.dateTime") ?? pick(args, "end_datetime", "end_time");
    return {
      type: "preview",
      app,
      kind: "event",
      id: pick(d, "id", "data.id", "response_data.id"),
      url: url ?? "https://calendar.google.com/",
      title: clip(pick(d, "summary", "data.summary", "response_data.summary") ?? pick(args, "summary", "title")) ?? "Event",
      fields: Object.fromEntries(
        Object.entries({ Starts: start, Ends: end, Location: pick(d, "location", "response_data.location") ?? pick(args, "location") }).filter(([, v]) => v),
      ) as Record<string, string>,
      body: clip(pick(d, "description", "response_data.description") ?? pick(args, "description"), 4000),
    };
  }
  if (app === "instagram" && /PUBLISH|CREATE_POST/.test(slug)) {
    const id = pick(d, "id", "data.id", "media_id");
    return id ? { type: "preview", app, kind: "post", id, title: "Instagram post" } : null;
  }
  if (app === "twitter") {
    const id = pick(d, "data.id", "id");
    return id && /POST|TWEET|CREATION/.test(slug) ? { type: "preview", app, kind: "post", id, url: `https://x.com/i/status/${id}`, title: "Post on X" } : null;
  }
  if (app === "linkedin" && /POST|SHARE/.test(slug)) {
    const id = pick(d, "id", "data.id", "urn", "data.urn", "x-restli-id");
    return id ? { type: "preview", app, kind: "post", id, url: `https://www.linkedin.com/feed/update/${id}`, title: "LinkedIn post" } : null;
  }
  if (app === "youtube" && /UPLOAD|INSERT/.test(slug)) {
    const id = pick(d, "id", "data.id");
    return id ? { type: "preview", app, kind: "post", id, url: `https://www.youtube.com/watch?v=${id}`, title: "YouTube video" } : null;
  }
  // Anything else that changed something and returned a link.
  const url = pick(d, "webViewLink", "url", "permalink", "permalink_url", "htmlLink", "link", "data.url", "data.permalink");
  return url && /^https?:\/\//.test(url) ? { type: "preview", app, kind: "link", url, title: clip(pick(d, "title", "name", "data.title")) ?? app } : null;
}

async function read(userId: string, action: string, args: Record<string, unknown>) {
  const result = await runAction(userId, action, args, {
    userConfirmed: false,
    requireConfirmation: false,
    resolveFile: () => Promise.reject(new Error("No files in previews.")),
  });
  if (!("success" in result) || !result.success) throw new ApiError(502, "preview_failed", String((result as { error?: unknown }).error ?? "Couldn't load the preview."));
  return (result as { data?: unknown }).data as Record<string, unknown>;
}

/** Reads the thing back from the app so the preview shows what's really there now. */
export async function readPreview(userId: string, ref: PreviewRef): Promise<PreviewContent> {
  const base = { title: ref.title ?? "Preview", url: ref.url ?? null };
  switch (ref.kind) {
    case "document": {
      const data = await read(userId, "GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT", { document_id: ref.id });
      return { ...base, title: pick(data, "title", "document_title") ?? base.title, text: pick(data, "text", "plaintext", "plain_text", "content", "data.text") ?? "" };
    }
    case "sheet": {
      const data = await read(userId, "GOOGLESHEETS_VALUES_GET", { spreadsheet_id: ref.id, range: "A1:Z60" });
      const nested = data as { values?: unknown; data?: { values?: unknown }; valueRanges?: { values?: unknown }[] };
      const values = nested.values ?? nested.data?.values ?? nested.valueRanges?.[0]?.values;
      const rows = Array.isArray(values) ? (values as unknown[][]).slice(0, 60).map((r) => r.slice(0, 26).map((c) => String(c ?? ""))) : [];
      return { ...base, rows };
    }
    case "drive_file": {
      const data = await read(userId, "GOOGLEDRIVE_GET_FILE_METADATA", { fileId: ref.id, fields: "id,name,mimeType,webViewLink,thumbnailLink,modifiedTime,size" });
      const mime = pick(data, "mimeType") ?? "";
      if (mime === "application/vnd.google-apps.document") return readPreview(userId, { ...ref, kind: "document", url: pick(data, "webViewLink") ?? ref.url });
      if (mime === "application/vnd.google-apps.spreadsheet") return readPreview(userId, { ...ref, kind: "sheet", url: pick(data, "webViewLink") ?? ref.url });
      return {
        ...base,
        title: pick(data, "name") ?? base.title,
        url: pick(data, "webViewLink") ?? base.url,
        imageUrl: pick(data, "thumbnailLink")?.replace(/=s\d+$/, "=s1200"),
        fields: Object.fromEntries(Object.entries({ Type: mime, Modified: pick(data, "modifiedTime"), Size: pick(data, "size") }).filter(([, v]) => v)) as Record<string, string>,
      };
    }
    case "notion_page": {
      const data = await read(userId, "NOTION_GET_PAGE_MARKDOWN", { page_id: ref.id });
      return { ...base, text: pick(data, "markdown", "content", "data.markdown") ?? "" };
    }
    case "post": {
      if (ref.app === "instagram") {
        const data = await read(userId, "INSTAGRAM_GET_IG_MEDIA", { ig_media_id: ref.id, fields: "id,permalink,caption,media_url,timestamp" });
        const permalink = pick(data, "permalink");
        return { ...base, url: permalink ?? null, embedUrl: permalink ? `${permalink.replace(/\/?$/, "/")}embed/captioned/` : undefined, imageUrl: pick(data, "media_url"), text: pick(data, "caption") };
      }
      if (ref.app === "twitter") return { ...base, embedUrl: `https://platform.twitter.com/embed/Tweet.html?id=${ref.id}` };
      if (ref.app === "linkedin") return { ...base, embedUrl: `https://www.linkedin.com/embed/feed/update/${ref.id}` };
      if (ref.app === "youtube") return { ...base, embedUrl: `https://www.youtube.com/embed/${ref.id}` };
      return base;
    }
    case "email":
    case "event":
    case "link":
    default:
      // Already known from the action itself.
      return { ...base, fields: ref.fields, text: ref.body };
  }
}
