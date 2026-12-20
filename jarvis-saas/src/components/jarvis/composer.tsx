"use client";

import { AlertCircle, ArrowUp, Loader2, Paperclip, Square, X } from "lucide-react";
import { useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import { FileIcon } from "@/components/files/file-icon";
import { useFilePreview } from "@/components/files/file-preview";
import type { UploadItem } from "@/hooks/use-uploads";
import { LIMITS } from "@/lib/constants";
import { cn } from "@/lib/utils";

interface ComposerAttachments {
  items: UploadItem[];
  busy: boolean;
  add: (files: File[]) => void;
  remove: (localId: string) => void;
}

interface ComposerProps {
  onSend: (text: string) => void;
  onStop?: () => void;
  busy?: boolean;
  placeholder?: string;
  hint?: string;
  autoFocus?: boolean;
  /** Initial text (change `key` to reset the composer with a new value). */
  defaultValue?: string;
  /** Enables the paperclip, paste-to-attach and attachment chips. */
  attachments?: ComposerAttachments;
  className?: string;
}

export function Composer({
  onSend,
  onStop,
  busy = false,
  placeholder = "Message Jarvis…",
  hint,
  autoFocus,
  defaultValue = "",
  attachments,
  className,
}: ComposerProps) {
  const [value, setValue] = useState(defaultValue);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const preview = useFilePreview();
  const readyCount = attachments?.items.filter((i) => i.phase === "ready").length ?? 0;
  const canSend = (value.trim().length > 0 || readyCount > 0) && !busy && !attachments?.busy;

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) return;
    onSend(value.trim());
    setValue("");
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    if (!attachments || !event.clipboardData.files.length) return;
    event.preventDefault();
    attachments.add([...event.clipboardData.files]);
  }

  return (
    <form onSubmit={submit} className={cn("w-full", className)}>
      <div className="rounded-2xl border border-border-strong bg-surface-1 p-2 shadow-raised transition-colors focus-within:border-signal/40">
        {attachments && attachments.items.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 px-1 pt-1 pb-2" aria-label="Attachments">
            {attachments.items.map((item) => (
              <li
                key={item.localId}
                className={cn(
                  "flex max-w-56 items-center gap-2 rounded-lg border bg-surface-2 py-1 pr-1 pl-1.5 text-[12px]",
                  item.phase === "failed" && "border-destructive/40",
                )}
                title={item.error ?? item.name}
              >
                {item.phase === "uploading" || item.phase === "processing" ? (
                  <span className="relative flex size-6 shrink-0 items-center justify-center">
                    <Loader2 className="size-3.5 animate-spin text-signal" />
                  </span>
                ) : item.phase === "failed" ? (
                  <AlertCircle className="size-4 shrink-0 text-destructive" />
                ) : (
                  <FileIcon kind={item.file?.kind ?? "other"} className="size-6 rounded-md [&_svg]:size-3" />
                )}
                <span className="min-w-0">
                  {item.file && item.phase === "ready" ? (
                    <button
                      type="button"
                      onClick={() => preview.open(item.file!)}
                      className="block max-w-full truncate text-left outline-none hover:underline focus-visible:underline"
                    >
                      {item.name}
                    </button>
                  ) : (
                    <span className="block truncate">{item.name}</span>
                  )}
                  {item.phase !== "ready" && (
                    <span className={cn("block text-[10.5px]", item.phase === "failed" ? "text-destructive" : "text-subtle-foreground")}>
                      {item.phase === "uploading"
                        ? `${Math.round(item.progress * 100)}%`
                        : item.phase === "processing"
                          ? "Reading…"
                          : (item.error ?? "Failed")}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => attachments.remove(item.localId)}
                  aria-label={`Remove ${item.name}`}
                  className="rounded p-0.5 text-muted-foreground outline-none hover:bg-surface-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-2">
          {attachments && (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Attach files"
                className="flex size-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground outline-none transition-colors hover:bg-surface-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Paperclip className="size-4" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  if (e.target.files?.length) attachments.add([...e.target.files]);
                  e.target.value = "";
                }}
              />
            </>
          )}
          <label htmlFor="composer" className="sr-only">
            Message
          </label>
          <textarea
            id="composer"
            ref={textareaRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            rows={1}
            maxLength={LIMITS.userTextInput}
            placeholder={readyCount ? "Ask about the attached files…" : placeholder}
            autoFocus={autoFocus}
            className="field-sizing-content max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-[14px] leading-5 outline-none placeholder:text-subtle-foreground"
          />
          {busy && onStop ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop generating"
              className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-3 text-foreground outline-none transition-colors hover:bg-surface-3/80 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Square className="size-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!canSend}
              aria-label={attachments?.busy ? "Waiting for uploads" : "Send message"}
              className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-25"
            >
              <ArrowUp className="size-4" />
            </button>
          )}
        </div>
      </div>
      {hint && <p className="mt-2 px-1 text-center text-[11.5px] text-subtle-foreground">{hint}</p>}
    </form>
  );
}
