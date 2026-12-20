"use client";

import { AlertCircle, Download, Loader2, MessageSquarePlus, RotateCw, Search, Sparkles, Trash2, UploadCloud, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useUploads } from "@/hooks/use-uploads";
import { api } from "@/lib/client-api";
import { formatBytes, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { UserFile } from "@/types/api";
import { FileIcon, KIND_LABEL } from "./file-icon";
import { useFilePreview } from "./file-preview";

// Uploads that never finished (tab closed mid-upload) are shown as interrupted.
const STALE_MS = 10 * 60 * 1000;

export function FilesView({ initialFiles, maxUploadMb }: { initialFiles: UserFile[]; maxUploadMb: number }) {
  const [files, setFiles] = useState(initialFiles);
  const preview = useFilePreview();
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<UserFile | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  // Captured once so render stays pure; enough to spot long-abandoned uploads.
  const [loadedAt] = useState(() => Date.now());
  const uploads = useUploads({
    maxBytes: maxUploadMb * 1024 * 1024,
    onUploaded: (file) => setFiles((list) => [file, ...list.filter((f) => f.id !== file.id)]),
  });
  const inFlight = uploads.items.filter((item) => item.phase !== "ready");

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? files.filter((f) => f.name.toLowerCase().includes(q)) : files;
  }, [files, query]);

  async function remove(file: UserFile) {
    try {
      await api.deleteFile(file.id);
      setFiles((list) => list.filter((f) => f.id !== file.id));
      toast.success(`${file.name} deleted`);
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  async function retry(file: UserFile) {
    setRetrying(file.id);
    try {
      const updated = await api.completeUpload(file.id);
      setFiles((list) => list.map((f) => (f.id === file.id ? updated : f)));
      if (updated.status === "failed") toast.error(updated.note ?? "Jarvis still couldn’t read this file.");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setRetrying(null);
    }
  }

  return (
    <div className="grid gap-8">
      <Dropzone maxUploadMb={maxUploadMb} onFiles={uploads.add} />

      {inFlight.length > 0 && (
        <section aria-label="Uploads in progress" className="grid gap-2">
          {inFlight.map((item) => (
            <div key={item.localId} className="flex items-center gap-3 rounded-lg border bg-surface-1 px-4 py-3">
              {item.phase === "failed" ? (
                <AlertCircle className="size-4 shrink-0 text-destructive" />
              ) : (
                <Loader2 className="size-4 shrink-0 animate-spin text-signal" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px]">{item.name}</p>
                {item.phase === "uploading" ? (
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-3">
                    <div className="h-full bg-signal transition-[width]" style={{ width: `${Math.round(item.progress * 100)}%` }} />
                  </div>
                ) : (
                  <p className={cn("text-[12px]", item.phase === "failed" ? "text-destructive" : "text-muted-foreground")}>
                    {item.phase === "failed" ? item.error : "Reading the file…"}
                  </p>
                )}
              </div>
              <span className="shrink-0 font-mono text-[11px] text-subtle-foreground">
                {item.phase === "uploading" ? `${Math.round(item.progress * 100)}%` : formatBytes(item.size)}
              </span>
              <button
                type="button"
                onClick={() => uploads.remove(item.localId)}
                aria-label={item.phase === "failed" ? "Dismiss" : `Cancel ${item.name}`}
                className="rounded-md p-1 text-muted-foreground outline-none hover:bg-surface-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </section>
      )}

      <section aria-labelledby="library" className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="library" className="text-sm font-medium">
            Your files <span className="ml-1 font-mono text-[11px] text-subtle-foreground">{files.length}</span>
          </h2>
          {files.length > 0 && (
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by name"
                aria-label="Filter files by name"
                className="h-8 pl-8 text-[13px]"
              />
            </div>
          )}
        </div>

        {files.length === 0 ? (
          <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            No files yet. Upload documents, spreadsheets, slides, PDFs, images or recordings and ask Jarvis about them.
          </p>
        ) : visible.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">No files match “{query}”.</p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border bg-surface-1">
            {visible.map((file) => {
              const stale = file.status !== "ready" && file.status !== "failed" && loadedAt - new Date(file.createdAt).getTime() > STALE_MS;
              return (
                <li key={file.id} className="group flex items-center gap-3 px-4 py-3 sm:gap-4">
                  {file.status === "ready" ? (
                    <button
                      type="button"
                      onClick={() => preview.open(file, visible.filter((f) => f.status === "ready"))}
                      aria-label={`Preview ${file.name}`}
                      className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <FileIcon kind={file.kind} />
                    </button>
                  ) : (
                    <FileIcon kind={file.kind} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {file.status === "ready" ? (
                        <button
                          type="button"
                          onClick={() => preview.open(file, visible.filter((f) => f.status === "ready"))}
                          className="truncate text-left text-[13.5px] font-medium outline-none hover:underline focus-visible:underline"
                        >
                          {file.name}
                        </button>
                      ) : (
                        <span className="truncate text-[13.5px] font-medium">{file.name}</span>
                      )}
                      {file.source === "assistant" && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-signal-dim px-1.5 py-0.5 text-[10.5px] text-signal">
                          <Sparkles className="size-2.5" /> Jarvis
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[12px] text-muted-foreground">
                      {KIND_LABEL[file.kind]} · {formatBytes(file.sizeBytes)} ·{" "}
                      <span suppressHydrationWarning>{formatRelative(file.createdAt)}</span>
                      {file.status === "failed" ? (
                        <span className="text-destructive"> · {file.note ?? "Couldn’t be read"}</span>
                      ) : stale ? (
                        <span className="text-warning"> · {file.status === "uploading" ? "Upload didn’t finish" : "Processing stopped"}</span>
                      ) : file.status !== "ready" ? (
                        <span className="text-signal"> · Processing…</span>
                      ) : file.note ? (
                        <span className="text-subtle-foreground"> · {file.note}</span>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {file.status === "ready" && (
                      <Button asChild variant="ghost" size="sm" className="text-muted-foreground max-sm:hidden">
                        <Link href={`/chat?attach=${file.id}`}>
                          <MessageSquarePlus /> Ask Jarvis
                        </Link>
                      </Button>
                    )}
                    {(file.status === "failed" || (stale && file.status === "processing")) && (
                      <IconAction label="Try reading again" onClick={() => retry(file)} disabled={retrying === file.id}>
                        <RotateCw className={cn(retrying === file.id && "animate-spin")} />
                      </IconAction>
                    )}
                    {file.status !== "uploading" && (
                      <IconAction label="Download" href={`/api/files/${file.id}/download`}>
                        <Download />
                      </IconAction>
                    )}
                    <IconAction label="Delete" onClick={() => setDeleting(file)}>
                      <Trash2 />
                    </IconAction>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The file is removed from storage and Jarvis can no longer read it. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => deleting && remove(deleting)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Dropzone({ maxUploadMb, onFiles }: { maxUploadMb: number; onFiles: (files: File[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    if (event.dataTransfer.files.length) onFiles([...event.dataTransfer.files]);
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn(
        "flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center transition-colors",
        over ? "border-signal bg-signal-dim" : "border-border-strong bg-surface-1/50",
      )}
    >
      <span className={cn("flex size-11 items-center justify-center rounded-full", over ? "bg-signal/20 text-signal" : "bg-surface-2 text-muted-foreground")}>
        <UploadCloud className="size-5" />
      </span>
      <div>
        <p className="text-[14px] font-medium">{over ? "Drop to upload" : "Drag files here"}</p>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          Any file up to {maxUploadMb} MB. Jarvis reads PDFs, Word, Excel, PowerPoint, text, code, images and audio.
        </p>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
        Choose files
      </Button>
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) onFiles([...e.target.files]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function IconAction({
  label,
  onClick,
  href,
  disabled,
  children,
}: {
  label: string;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const className =
    "flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-surface-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 [&_svg]:size-4";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {href ? (
          <a href={href} aria-label={label} className={className}>
            {children}
          </a>
        ) : (
          <button type="button" onClick={onClick} disabled={disabled} aria-label={label} className={className}>
            {children}
          </button>
        )}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
