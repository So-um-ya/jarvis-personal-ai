"use client";

import { AudioLines, Paperclip } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef } from "react";
import type { ChatMessage } from "@/hooks/use-messages";
import { formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RichText } from "./rich-text";
import { parseAttachments } from "@/lib/upload";
import { useFilePreview } from "@/components/files/file-preview";
import { WorkflowCard } from "@/components/workflows/workflow-card";
import { ToolSteps } from "./tool-steps";

interface TranscriptProps {
  messages: ChatMessage[];
  assistantName: string;
  variant?: "panel" | "chat";
  emptyHint?: string;
  className?: string;
}

export function Transcript({
  messages,
  assistantName,
  variant = "panel",
  emptyHint = "Your conversation will appear here.",
  className,
}: TranscriptProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const last = messages[messages.length - 1];

  // Follow new content only while the reader is already at the bottom.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages.length, last?.content]);

  return (
    <div
      ref={scrollRef}
      onScroll={(e) => {
        const el = e.currentTarget;
        stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
      }}
      className={cn("scrollbar-thin min-h-0 flex-1 overflow-y-auto", className)}
      aria-label="Conversation transcript"
      role="log"
    >
      {messages.length === 0 ? (
        <p className="px-5 py-8 text-center text-[13px] text-subtle-foreground">{emptyHint}</p>
      ) : (
        <ol
          className={cn(
            "flex flex-col",
            variant === "chat" ? "mx-auto w-full max-w-3xl gap-6 px-4 py-6 md:px-6" : "gap-4 p-4",
          )}
        >
          <AnimatePresence initial={false}>
            {messages.map((message) => (
              <motion.li
                key={message.id}
                layout="position"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
              >
                <TranscriptMessage message={message} assistantName={assistantName} variant={variant} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      )}
    </div>
  );
}

function TranscriptMessage({
  message,
  assistantName,
  variant,
}: {
  message: ChatMessage;
  assistantName: string;
  variant: "panel" | "chat";
}) {
  const isUser = message.role === "user";
  // User messages may end with an "[Attached: …]" line; show it as file chips.
  const { text, files } = isUser ? parseAttachments(message.content) : { text: message.content, files: [] };
  const empty = !text;
  const hasSteps = Boolean(message.tools?.length);
  // Workflows this message started or reported on get a live card.
  const workflowIds = Array.from(
    new Set((message.tools ?? []).flatMap((t) => (t.ref?.type === "workflow" ? [t.ref.id] : []))),
  );

  return (
    <article className={cn("flex flex-col gap-1.5", isUser && variant === "chat" && "items-end")}>
      <header className="flex items-center gap-2 font-mono text-[10.5px] tracking-wide text-subtle-foreground">
        <span className={cn("uppercase", !isUser && "text-signal/80")}>
          {isUser ? "You" : assistantName}
        </span>
        <time dateTime={message.createdAt} suppressHydrationWarning>
          {formatTime(message.createdAt)}
        </time>
        {message.source === "voice" && <AudioLines className="size-3" aria-label="Spoken" />}
        {message.interrupted && <span>· interrupted</span>}
      </header>
      {hasSteps && <ToolSteps steps={message.tools!.filter((t) => t.name !== "workflow")} className="mb-1" />}
      {workflowIds.map((id) => (
        <WorkflowCard key={id} id={id} className="mb-1" />
      ))}
      {files.length > 0 && (
        <ul className={cn("flex flex-wrap gap-1.5", variant === "chat" && "justify-end")} aria-label="Attached files">
          {files.map((file) => (
            <li key={file.id}>
              <AttachmentChip file={file} files={files} />
            </li>
          ))}
        </ul>
      )}
      {(!empty || (message.pending && !hasSteps)) && (
      <div
        className={cn(
          "text-[14px] leading-relaxed",
          (isUser || empty) && "whitespace-pre-wrap",
          variant === "chat" && isUser && "max-w-[85%] rounded-2xl rounded-tr-md bg-surface-2 px-4 py-2.5",
          variant === "chat" && !isUser && "max-w-full",
          variant === "panel" && (isUser ? "text-muted-foreground" : "text-foreground"),
        )}
      >
        {empty && message.pending ? (
          <TypingDots />
        ) : (
          <>
            {isUser ? text : <RichText text={text} pending={message.pending} />}
            {message.pending && isUser && (
              <span className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse bg-signal" aria-hidden />
            )}
          </>
        )}
      </div>
      )}
    </article>
  );
}

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1 py-1" aria-label="Working on a reply">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="size-1.5 rounded-full bg-muted-foreground"
          animate={{ opacity: [0.3, 1, 0.3] }}
          transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.15 }}
        />
      ))}
    </span>
  );
}

function AttachmentChip({ file, files }: { file: { id: string; name: string }; files: { id: string; name: string }[] }) {
  const preview = useFilePreview();
  return (
    <button
      type="button"
      onClick={() => preview.open(file, files)}
      className="flex max-w-60 items-center gap-1.5 rounded-lg border bg-surface-1 px-2.5 py-1.5 text-[12px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Paperclip className="size-3 shrink-0" />
      <span className="truncate">{file.name}</span>
    </button>
  );
}
