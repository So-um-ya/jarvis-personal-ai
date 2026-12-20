import { api, ClientApiError } from "@/lib/client-api";
import type { UserFile } from "@/types/api";

export type UploadPhase = "uploading" | "processing" | "ready" | "failed";

/**
 * Uploads one file: registers it, sends the bytes straight to Supabase
 * Storage through the signed URL (so large files never pass through the app
 * server), then asks the server to read it.
 */
export async function uploadFile(
  file: File,
  onProgress: (phase: UploadPhase, fraction: number) => void,
  signal?: AbortSignal,
): Promise<UserFile> {
  const mimeType = file.type || "application/octet-stream";
  const ticket = await api.createUpload({ name: file.name, sizeBytes: file.size, mimeType });

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", ticket.uploadUrl);
    xhr.setRequestHeader("Content-Type", mimeType);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress("uploading", event.loaded / event.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let message = "The upload was rejected by storage.";
      try {
        const body = JSON.parse(xhr.responseText) as { message?: string; error?: string };
        message = body.message ?? body.error ?? message;
      } catch {
        // Keep the generic message.
      }
      reject(new ClientApiError(xhr.status, "upload_failed", message));
    };
    xhr.onerror = () => reject(new ClientApiError(0, "upload_failed", "Network error while uploading."));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  }).catch(async (error) => {
    // Don't leave a half-registered file behind.
    await api.deleteFile(ticket.file.id).catch(() => undefined);
    throw error;
  });

  onProgress("processing", 1);
  const processed = await api.completeUpload(ticket.file.id);
  onProgress(processed.status === "ready" ? "ready" : "failed", 1);
  return processed;
}

/** Text appended to a chat message so Jarvis knows which files were attached. */
export function attachmentLine(files: { id: string; name: string }[]) {
  return files.length ? `[Attached: ${files.map((f) => `${f.name} (jarvis-file:${f.id})`).join(", ")}]` : "";
}

const ATTACHMENT_LINE = /\n*\[Attached: (.+)\]\s*$/;
const ATTACHMENT_ITEM = /(.+?) \(jarvis-file:([0-9a-f-]{36})\)(?:, |$)/gi;

/** Splits a stored message into its text and the files attached to it. */
export function parseAttachments(content: string) {
  const match = content.match(ATTACHMENT_LINE);
  if (!match) return { text: content, files: [] as { id: string; name: string }[] };
  const files = [...match[1].matchAll(ATTACHMENT_ITEM)].map((m) => ({ name: m[1], id: m[2] }));
  return { text: content.slice(0, match.index).trimEnd(), files };
}
