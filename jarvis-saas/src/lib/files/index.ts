import "server-only";
import { ApiError, notFound } from "@/lib/api";
import { getServerEnv } from "@/lib/env/server";
import type { SupabaseServerClient } from "@/lib/supabase/server";
import type { UserFile } from "@/types/api";
import type { FileRow } from "@/types/database";
import { detectKind, extractContent, MAX_CONTENT_CHARS } from "./extract";

/**
 * The user's file library. Every call uses the request's Supabase client, so
 * table RLS and Storage policies scope everything to the signed-in user.
 */

const FILES_BUCKET = "files";
const PART_CHARS = 12000;
const LIST_COLUMNS =
  "id, user_id, name, mime_type, size_bytes, storage_path, kind, status, source, content_chars, note, created_at, updated_at";

type ListRow = Omit<FileRow, "content">;

function toUserFile(row: ListRow): UserFile {
  return {
    id: row.id,
    name: row.name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    kind: row.kind,
    status: row.status,
    source: row.source,
    contentChars: row.content_chars,
    note: row.note,
    createdAt: row.created_at,
  };
}

function dbError(error: { message: string }, action: string): never {
  console.error(`[files] ${action}`, error.message);
  throw new ApiError(500, "files_error", `Could not ${action}.`);
}

/** Keeps names readable while making them safe as Storage object keys. */
function storageName(name: string) {
  const clean = name
    .normalize("NFKD")
    .replace(/[^\w.\- ]+/g, "")
    .replace(/\s+/g, "-")
    .replace(/^[.-]+/, "")
    .slice(-120);
  return clean || "file";
}

function displayName(name: string) {
  return name.replace(/[\\/]/g, "-").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 255) || "Untitled";
}

export async function listFiles(supabase: SupabaseServerClient, userId: string, limit = 200): Promise<UserFile[]> {
  const { data, error } = await supabase
    .from("files")
    .select(LIST_COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) dbError(error, "load your files");
  return (data as ListRow[]).map(toUserFile);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getRow(supabase: SupabaseServerClient, userId: string, id: string) {
  // Ids can come from the model ("none", a file name…): answer "not found", not a database error.
  if (!UUID.test(id)) throw notFound("File");
  const { data, error } = await supabase
    .from("files")
    .select(LIST_COLUMNS)
    .eq("user_id", userId)
    .eq("id", id)
    .maybeSingle();
  if (error) dbError(error, "load the file");
  if (!data) throw notFound("File");
  return data as ListRow;
}

export async function getFile(supabase: SupabaseServerClient, userId: string, id: string) {
  return toUserFile(await getRow(supabase, userId, id));
}

/** Registers an upload and returns a one-time URL the browser uploads to directly. */
export async function createUpload(
  supabase: SupabaseServerClient,
  userId: string,
  input: { name: string; sizeBytes: number; mimeType: string },
) {
  const maxMb = getServerEnv().FILES_MAX_UPLOAD_MB;
  if (input.sizeBytes > maxMb * 1024 * 1024) {
    throw new ApiError(413, "file_too_large", `Files can be up to ${maxMb} MB.`);
  }
  const id = crypto.randomUUID();
  const name = displayName(input.name);
  const mimeType = input.mimeType || "application/octet-stream";
  const path = `${userId}/${id}/${storageName(name)}`;

  const { data: row, error } = await supabase
    .from("files")
    .insert({
      id,
      user_id: userId,
      name,
      mime_type: mimeType,
      size_bytes: input.sizeBytes,
      storage_path: path,
      kind: detectKind(name, mimeType),
      status: "uploading",
    })
    .select(LIST_COLUMNS)
    .single();
  if (error) dbError(error, "start the upload");

  const { data: signed, error: signError } = await supabase.storage.from(FILES_BUCKET).createSignedUploadUrl(path);
  if (signError || !signed) {
    await supabase.from("files").delete().eq("id", id);
    console.error("[files] signed upload", signError?.message);
    throw new ApiError(502, "storage_unavailable", "File storage is unavailable. Has supabase/schema.sql been run?");
  }
  return { file: toUserFile(row as ListRow), uploadUrl: signed.signedUrl };
}

async function downloadRow(supabase: SupabaseServerClient, row: ListRow) {
  const { data, error } = await supabase.storage.from(FILES_BUCKET).download(row.storage_path);
  if (error || !data) {
    throw new ApiError(404, "file_missing", "The uploaded file could not be found in storage.");
  }
  return new Uint8Array(await data.arrayBuffer());
}

/** Called once the browser finished uploading: reads the file and stores its text. */
export async function processUpload(supabase: SupabaseServerClient, userId: string, id: string) {
  const row = await getRow(supabase, userId, id);
  if (row.status === "ready") return toUserFile(row);

  await supabase.from("files").update({ status: "processing", note: null }).eq("id", id).eq("user_id", userId);
  let update: Partial<FileRow>;
  try {
    const bytes = await downloadRow(supabase, row);
    const extracted = await extractContent(bytes, row.name, row.mime_type, row.kind);
    update = {
      status: "ready",
      size_bytes: bytes.byteLength,
      content: extracted.content,
      content_chars: extracted.content?.length ?? 0,
      note: extracted.note,
    };
  } catch (error) {
    console.error(`[files] processing ${id}`, error);
    update = {
      status: "failed",
      content: null,
      content_chars: 0,
      note:
        error instanceof ApiError
          ? error.message
          : "Jarvis couldn't read this file. It may be corrupted, encrypted or password-protected.",
    };
  }

  const { data, error } = await supabase
    .from("files")
    .update(update)
    .eq("id", id)
    .eq("user_id", userId)
    .select(LIST_COLUMNS)
    .single();
  if (error) dbError(error, "save the file");
  return toUserFile(data as ListRow);
}

export async function deleteFile(supabase: SupabaseServerClient, userId: string, id: string) {
  const row = await getRow(supabase, userId, id);
  const { error: storageError } = await supabase.storage.from(FILES_BUCKET).remove([row.storage_path]);
  if (storageError) console.error("[files] storage remove", storageError.message);
  const { error } = await supabase.from("files").delete().eq("id", id).eq("user_id", userId);
  if (error) dbError(error, "delete the file");
}

export async function downloadUrl(supabase: SupabaseServerClient, userId: string, id: string, inline = false) {
  const row = await getRow(supabase, userId, id);
  const { data, error } = await supabase.storage
    .from(FILES_BUCKET)
    // Previews stream (video/audio seek with range requests), so they get an
    // hour; downloads only need the link long enough to start.
    .createSignedUrl(row.storage_path, inline ? 3600 : 60, inline ? undefined : { download: row.name });
  if (error || !data) throw new ApiError(502, "storage_unavailable", "Could not create a download link.");
  return data.signedUrl;
}

/** Raw bytes for attaching a file to an app action (e.g. an email). */
export async function fileBytes(supabase: SupabaseServerClient, userId: string, id: string) {
  const row = await getRow(supabase, userId, id);
  if (row.status === "uploading") throw new ApiError(409, "file_not_ready", `${row.name} hasn't finished uploading.`);
  return { name: row.name, mimeType: row.mime_type, bytes: await downloadRow(supabase, row) };
}

// ---------------------------------------------------------------------------
// Reading and writing used by the assistant's tools
// ---------------------------------------------------------------------------

export async function readFile(supabase: SupabaseServerClient, userId: string, id: string, part: number, chunk = PART_CHARS) {
  const { data, error } = await supabase
    .from("files")
    .select("id, name, kind, status, note, content, content_chars, created_at")
    .eq("user_id", userId)
    .eq("id", id)
    .maybeSingle();
  if (error) dbError(error, "read the file");
  if (!data) return { error: `No file with id ${id}. Use list_files or search_files to find it.` };
  if (data.status !== "ready") {
    return { error: `${data.name} is ${data.status === "failed" ? "unreadable" : "still processing"}.${data.note ? ` ${data.note}` : ""}` };
  }
  if (!data.content) {
    return { file: data.name, kind: data.kind, note: data.note ?? "This file has no readable text.", content: null };
  }
  const totalParts = Math.max(1, Math.ceil(data.content.length / chunk));
  const index = Math.min(Math.max(1, part), totalParts);
  return {
    file: data.name,
    kind: data.kind,
    ...(data.note ? { note: data.note } : {}),
    part: index,
    totalParts,
    content: data.content.slice((index - 1) * chunk, index * chunk),
  };
}

export async function searchFiles(supabase: SupabaseServerClient, userId: string, query: string, maxResults = 8) {
  const { data, error } = await supabase.rpc("search_files", { query, owner: userId, max_results: maxResults });
  if (error) dbError(error, "search your files");
  return data.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    uploaded: r.created_at.slice(0, 10),
    snippet: r.snippet.replace(/\s+/g, " ").trim(),
  }));
}

const WRITABLE: Record<string, string> = {
  md: "text/markdown",
  txt: "text/plain",
  csv: "text/csv",
  json: "application/json",
  html: "text/html",
  xml: "application/xml",
  yaml: "application/yaml",
  yml: "application/yaml",
};

/** Saves a file Jarvis produced (a generated image, a report, …) to the user's library. */
export async function createAssistantFile(
  supabase: SupabaseServerClient,
  userId: string,
  input: { name: string; mimeType: string; bytes: Uint8Array; content: string | null; note?: string | null },
) {
  const name = displayName(input.name);
  const id = crypto.randomUUID();
  const path = `${userId}/${id}/${storageName(name)}`;
  const text = input.content?.slice(0, MAX_CONTENT_CHARS) ?? null;

  const { error: uploadError } = await supabase.storage
    .from(FILES_BUCKET)
    .upload(path, new Blob([input.bytes as Uint8Array<ArrayBuffer>], { type: input.mimeType }), {
      contentType: input.mimeType.startsWith("text/") ? `${input.mimeType}; charset=utf-8` : input.mimeType,
    });
  if (uploadError) {
    console.error("[files] create upload", uploadError.message);
    throw new ApiError(502, "storage_unavailable", "Could not save the file.");
  }
  const { data, error } = await supabase
    .from("files")
    .insert({
      id,
      user_id: userId,
      name,
      mime_type: input.mimeType,
      size_bytes: input.bytes.byteLength,
      storage_path: path,
      kind: detectKind(name, input.mimeType),
      status: "ready",
      source: "assistant",
      content: text,
      content_chars: text?.length ?? 0,
      note: input.note ?? null,
    })
    .select(LIST_COLUMNS)
    .single();
  if (error) {
    await supabase.storage.from(FILES_BUCKET).remove([path]);
    dbError(error, "save the file");
  }
  return toUserFile(data as ListRow);
}

/** Saves a text file Jarvis wrote (a summary, report, CSV export, …). */
export async function createTextFile(supabase: SupabaseServerClient, userId: string, rawName: string, content: string) {
  let name = displayName(rawName);
  let ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (!WRITABLE[ext]) {
    name = `${name}.md`;
    ext = "md";
  }
  const text = content.slice(0, MAX_CONTENT_CHARS);
  return createAssistantFile(supabase, userId, {
    name,
    mimeType: WRITABLE[ext],
    bytes: new TextEncoder().encode(text),
    content: text,
  });
}

/**
 * Converts an image into a JPEG that social platforms accept, saved as a new
 * file. With `instagram`, it also pads it into Instagram's allowed aspect
 * ratio range (4:5 to 1.91:1) and width range (320–1440 px) without cropping.
 */
export async function prepareImage(
  supabase: SupabaseServerClient,
  userId: string,
  id: string,
  options: { instagram: boolean; background?: string },
) {
  const { default: sharp } = await import("sharp");
  const source = await fileBytes(supabase, userId, id);
  if (!source.mimeType.startsWith("image/")) {
    throw new ApiError(422, "not_an_image", `${source.name} is not an image.`);
  }
  const background = /^#[0-9a-f]{6}$/i.test(options.background ?? "") ? options.background! : "#ffffff";
  let image = sharp(Buffer.from(source.bytes)).rotate().flatten({ background });
  const meta = await image.metadata();
  let width = meta.autoOrient?.width ?? meta.width ?? 0;
  let height = meta.autoOrient?.height ?? meta.height ?? 0;
  if (!width || !height) throw new ApiError(422, "unreadable_image", `${source.name} couldn't be read as an image.`);

  if (options.instagram) {
    const ratio = width / height;
    // Pad (never crop) into the allowed range.
    const targetW = ratio < 0.8 ? Math.round(height * 0.8) : width;
    const targetH = ratio > 1.91 ? Math.round(width / 1.91) : height;
    if (targetW !== width || targetH !== height) {
      const padX = targetW - width;
      const padY = targetH - height;
      image = sharp(await image.toBuffer()).extend({
        left: Math.floor(padX / 2),
        right: Math.ceil(padX / 2),
        top: Math.floor(padY / 2),
        bottom: Math.ceil(padY / 2),
        background,
      });
      width = targetW;
      height = targetH;
    }
    const finalWidth = Math.min(1440, Math.max(320, width));
    if (finalWidth !== width) image = sharp(await image.toBuffer()).resize({ width: finalWidth });
  }

  const bytes = new Uint8Array(await image.jpeg({ quality: 90, mozjpeg: true }).toBuffer());
  const base = source.name.replace(/\.[^.]+$/, "");
  return createAssistantFile(supabase, userId, {
    name: `${base}${options.instagram ? "-instagram" : ""}.jpg`,
    mimeType: "image/jpeg",
    bytes,
    content: `JPEG version of ${source.name}${options.instagram ? ", prepared for Instagram" : ""}.`,
    note: "Prepared by Jarvis for posting.",
  });
}

/**
 * A time-limited public link to a file, for services that must fetch it by
 * URL (e.g. some social platforms when posting an image).
 */
export async function shareLink(supabase: SupabaseServerClient, userId: string, id: string, hours: number) {
  const row = await getRow(supabase, userId, id);
  if (row.status === "uploading") throw new ApiError(409, "file_not_ready", `${row.name} hasn't finished uploading.`);
  const seconds = Math.round(Math.min(Math.max(hours, 1), 24) * 3600);
  const { data, error } = await supabase.storage.from(FILES_BUCKET).createSignedUrl(row.storage_path, seconds);
  if (error || !data) throw new ApiError(502, "storage_unavailable", "Could not create a link to the file.");
  return { url: data.signedUrl, name: row.name, mimeType: row.mime_type, expiresInHours: seconds / 3600 };
}
