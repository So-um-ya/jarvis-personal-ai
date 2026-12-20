"use client";

import { ChevronLeft, ChevronRight, Download, FileText, Loader2, MessageSquarePlus, Minimize2, ScanText, X, ZoomIn } from "lucide-react";
import Link from "next/link";
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/client-api";
import { formatBytes, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { FileKind } from "@/types/database";
import { FileIcon, KIND_LABEL } from "./file-icon";

/**
 * In-app file preview. Any component can open a file with
 * useFilePreview().open(file, siblings); the dialog picks the best viewer
 * for the type and can also show the text Jarvis extracted from it.
 */

interface PreviewTarget {
  id: string;
  name: string;
  kind?: FileKind;
  mimeType?: string;
  sizeBytes?: number;
  createdAt?: string;
  note?: string | null;
}

interface PreviewContextValue {
  open: (file: PreviewTarget, siblings?: PreviewTarget[]) => void;
}

const PreviewContext = createContext<PreviewContextValue | null>(null);

export function useFilePreview() {
  const value = use(PreviewContext);
  if (!value) throw new Error("useFilePreview must be used inside FilePreviewProvider");
  return value;
}

export function FilePreviewProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ list: PreviewTarget[]; index: number } | null>(null);

  const open = useCallback((file: PreviewTarget, siblings?: PreviewTarget[]) => {
    const list = siblings?.length ? siblings : [file];
    const index = Math.max(0, list.findIndex((f) => f.id === file.id));
    setState({ list: index === -1 ? [file, ...list] : list, index });
  }, []);
  const value = useMemo(() => ({ open }), [open]);

  return (
    <PreviewContext value={value}>
      {children}
      <Dialog open={state !== null} onOpenChange={(isOpen) => !isOpen && setState(null)}>
        {state && (
          <PreviewDialog
            key={state.list[state.index].id}
            file={state.list[state.index]}
            position={{ index: state.index, total: state.list.length }}
            onNavigate={(delta) =>
              setState((s) => (s ? { ...s, index: (s.index + delta + s.list.length) % s.list.length } : s))
            }
            onClose={() => setState(null)}
          />
        )}
      </Dialog>
    </PreviewContext>
  );
}

const MEDIA_KINDS = new Set<FileKind>(["image", "video", "audio", "pdf"]);
const TEXT_KINDS = new Set<FileKind>(["document", "presentation", "spreadsheet", "text", "code"]);

function PreviewDialog({
  file: initial,
  position,
  onNavigate,
  onClose,
}: {
  file: PreviewTarget;
  position: { index: number; total: number };
  onNavigate: (delta: number) => void;
  onClose: () => void;
}) {
  const [file, setFile] = useState(initial);
  const [view, setView] = useState<"preview" | "text">("preview");

  // Callers that only know id and name (e.g. chat chips) get full details here.
  useEffect(() => {
    if (initial.kind) return;
    let cancelled = false;
    api
      .getFile(initial.id)
      .then((full) => !cancelled && setFile({ ...initial, ...full }))
      .catch(() => !cancelled && setFile((f) => ({ ...f, kind: "other" })));
    return () => {
      cancelled = true;
    };
  }, [initial]);

  useEffect(() => {
    if (position.total < 2) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest("input, textarea")) return;
      if (event.key === "ArrowRight") onNavigate(1);
      if (event.key === "ArrowLeft") onNavigate(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [position.total, onNavigate]);

  const kind = file.kind;
  const src = `/api/files/${file.id}/download?inline=1`;
  const hasMedia = kind ? MEDIA_KINDS.has(kind) : false;
  const showText = kind && (TEXT_KINDS.has(kind) || view === "text");

  return (
    <DialogContent
      showCloseButton={false}
      className="flex h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[min(90dvh,920px)] sm:w-[min(96vw,1180px)] sm:max-w-none sm:rounded-xl"
    >
      <header className="flex shrink-0 items-center gap-3 border-b px-4 py-3">
        <FileIcon kind={kind ?? "other"} className="size-8" />
        <div className="min-w-0 flex-1">
          <DialogTitle className="truncate text-[14px] font-medium">{file.name}</DialogTitle>
          <DialogDescription className="truncate text-[12px] text-muted-foreground" suppressHydrationWarning>
            {kind ? KIND_LABEL[kind] : "Loading…"}
            {file.sizeBytes !== undefined && ` · ${formatBytes(file.sizeBytes)}`}
            {file.createdAt && ` · ${formatRelative(file.createdAt)}`}
            {position.total > 1 && ` · ${position.index + 1} of ${position.total}`}
          </DialogDescription>
        </div>
        {hasMedia && kind !== "video" && (
          <div role="radiogroup" aria-label="Preview mode" className="hidden h-8 items-center rounded-lg border bg-surface-1 p-0.5 sm:flex">
            {(
              [
                ["preview", "Preview", FileText],
                ["text", "What Jarvis reads", ScanText],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={view === value}
                onClick={() => setView(value)}
                className={cn(
                  "flex h-full items-center gap-1.5 rounded-md px-2.5 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  view === value ? "bg-surface-3 text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" /> {label}
              </button>
            ))}
          </div>
        )}
        <HeaderButton label="Ask Jarvis about this file" asLink={`/chat?attach=${file.id}`} onClick={onClose}>
          <MessageSquarePlus />
        </HeaderButton>
        <HeaderButton label="Download" asDownload={`/api/files/${file.id}/download`}>
          <Download />
        </HeaderButton>
        <HeaderButton label="Close" onClick={onClose}>
          <X />
        </HeaderButton>
      </header>

      <div className="relative min-h-0 flex-1 bg-background">
        {!kind ? (
          <Centered>
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </Centered>
        ) : showText ? (
          <TextView fileId={file.id} kind={kind} name={file.name} />
        ) : kind === "image" ? (
          <ImageView src={src} name={file.name} />
        ) : kind === "video" ? (
          <Centered>
            <video src={src} controls preload="metadata" className="max-h-full max-w-full rounded-lg bg-black" />
          </Centered>
        ) : kind === "audio" ? (
          <div className="flex h-full flex-col">
            <div className="flex shrink-0 justify-center border-b p-5">
              <audio src={src} controls preload="metadata" className="w-full max-w-xl" />
            </div>
            <div className="min-h-0 flex-1">
              <TextView fileId={file.id} kind={kind} name={file.name} heading="Transcript" />
            </div>
          </div>
        ) : kind === "pdf" ? (
          <iframe src={`${src}#view=FitH`} title={file.name} className="size-full border-0 bg-white" />
        ) : (
          <Centered>
            <div className="grid max-w-sm justify-items-center gap-3 text-center">
              <FileIcon kind={kind} className="size-14 [&_svg]:size-6" />
              <p className="text-[14px] font-medium">No preview for this file type</p>
              <p className="text-[13px] text-muted-foreground">
                {file.note ?? "Download it to open it, or ask Jarvis to use it in a workflow or attach it to an email."}
              </p>
              <a href={`/api/files/${file.id}/download`} className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-lg bg-foreground px-3 text-[13px] font-medium text-background">
                <Download className="size-4" /> Download
              </a>
            </div>
          </Centered>
        )}

        {position.total > 1 && (
          <>
            <NavButton side="left" onClick={() => onNavigate(-1)} />
            <NavButton side="right" onClick={() => onNavigate(1)} />
          </>
        )}
      </div>
    </DialogContent>
  );
}

function HeaderButton({
  label,
  onClick,
  asLink,
  asDownload,
  children,
}: {
  label: string;
  onClick?: () => void;
  asLink?: string;
  asDownload?: string;
  children: ReactNode;
}) {
  const className =
    "flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-surface-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4";
  if (asLink) {
    return (
      <Link href={asLink} onClick={onClick} aria-label={label} title={label} className={className}>
        {children}
      </Link>
    );
  }
  if (asDownload) {
    return (
      <a href={asDownload} aria-label={label} title={label} className={className}>
        {children}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={className}>
      {children}
    </button>
  );
}

function NavButton({ side, onClick }: { side: "left" | "right"; onClick: () => void }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === "left" ? "Previous file" : "Next file"}
      className={cn(
        "absolute top-1/2 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-border-strong bg-surface-1/85 text-muted-foreground shadow-raised backdrop-blur outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        side === "left" ? "left-3" : "right-3",
      )}
    >
      <Icon className="size-5" />
    </button>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex size-full items-center justify-center p-4 sm:p-8">{children}</div>;
}

function ImageView({ src, name }: { src: string; name: string }) {
  const [zoomed, setZoomed] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  return (
    <div className={cn("relative size-full", zoomed ? "scrollbar-thin overflow-auto" : "flex items-center justify-center p-4 sm:p-8")}>
      {state === "loading" && (
        <div className="absolute inset-0 flex items-center justify-center" aria-label="Loading image">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      )}
      {state === "error" ? (
        <div className="grid justify-items-center gap-2 text-center">
          <p className="text-[14px] font-medium">This image couldn’t be displayed</p>
          <a href={src.replace("?inline=1", "")} className="text-[13px] text-signal hover:underline">
            Download it instead
          </a>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setZoomed((z) => !z)}
          aria-label={zoomed ? "Fit to screen" : "View full size"}
          className={cn(
            "group relative outline-none transition-opacity duration-300 focus-visible:ring-2 focus-visible:ring-ring",
            zoomed ? "cursor-zoom-out" : "max-h-full max-w-full cursor-zoom-in",
            state === "loading" && "opacity-0",
          )}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={name}
            onLoad={() => setState("ready")}
            onError={() => setState("error")}
            className={cn("rounded-lg", zoomed ? "max-w-none" : "max-h-[calc(min(90dvh,920px)-9rem)] max-w-full object-contain")}
          />
          <span className="pointer-events-none absolute right-2 bottom-2 flex size-7 items-center justify-center rounded-md bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100">
            {zoomed ? <Minimize2 className="size-3.5" /> : <ZoomIn className="size-3.5" />}
          </span>
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Extracted text, rendered to suit the file type
// ---------------------------------------------------------------------------

function TextView({ fileId, kind, name, heading }: { fileId: string; kind: FileKind; name: string; heading?: string }) {
  const [pages, setPages] = useState<string[]>([]);
  const [total, setTotal] = useState(1);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    (part: number) => {
      setLoading(true);
      api
        .fileContent(fileId, part)
        .then((result) => {
          if (result.error) setError(result.error);
          setNote(result.note ?? null);
          setTotal(result.totalParts ?? 1);
          if (result.content) setPages((p) => [...p, result.content!]);
        })
        .catch((err: Error) => setError(err.message))
        .finally(() => setLoading(false));
    },
    [fileId],
  );

  useEffect(() => {
    let started = false;
    // Defer so the request starts after mount, not during render.
    const timer = window.setTimeout(() => {
      started = true;
      load(1);
    }, 0);
    return () => {
      if (!started) window.clearTimeout(timer);
    };
  }, [load]);

  const text = pages.join("");
  const isCsv = /\.(csv|tsv)$/i.test(name);

  return (
    <div className="scrollbar-thin size-full overflow-auto">
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-8">
        {heading && <p className="mb-3 font-mono text-[10.5px] tracking-[0.12em] text-subtle-foreground uppercase">{heading}</p>}
        {note && <p className="mb-4 rounded-lg border bg-surface-1 px-3 py-2 text-[12.5px] text-muted-foreground">{note}</p>}
        {error ? (
          <p className="text-[13px] text-destructive">{error}</p>
        ) : !text && loading ? (
          <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />
        ) : !text ? (
          <p className="text-[13px] text-muted-foreground">There’s no readable text in this file.</p>
        ) : kind === "spreadsheet" ? (
          <SheetView text={text} />
        ) : isCsv ? (
          <CsvView text={text} separator={/\.tsv$/i.test(name) ? "\t" : ","} />
        ) : kind === "presentation" ? (
          <SlidesView text={text} />
        ) : (
          <pre
            className={cn(
              "text-[13.5px] leading-relaxed break-words whitespace-pre-wrap",
              kind === "code" ? "font-mono text-[12.5px]" : "font-sans",
            )}
          >
            {text}
          </pre>
        )}
        {pages.length > 0 && pages.length < total && (
          <button
            type="button"
            onClick={() => load(pages.length + 1)}
            disabled={loading}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg border py-2 text-[13px] text-muted-foreground hover:bg-surface-1"
          >
            {loading && <Loader2 className="size-3.5 animate-spin" />} Load more ({pages.length} of {total})
          </button>
        )}
      </div>
    </div>
  );
}

function Table({ rows }: { rows: string[][] }) {
  const width = Math.max(...rows.map((r) => r.length), 1);
  return (
    <div className="scrollbar-thin overflow-auto rounded-lg border">
      <table className="w-full border-collapse text-[12.5px]">
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className={cn("border-b last:border-b-0", i === 0 && "bg-surface-2 font-medium")}>
              <td className="w-10 border-r bg-surface-1 px-2 py-1.5 text-right font-mono text-[10.5px] text-subtle-foreground">{i + 1}</td>
              {Array.from({ length: width }, (_, j) => (
                <td key={j} className="max-w-72 truncate border-r px-2.5 py-1.5 last:border-r-0" title={row[j]}>
                  {row[j] ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Spreadsheets arrive as "[Sheet: Name] (n rows)" followed by "row: a | b | c" lines. */
function SheetView({ text }: { text: string }) {
  const sheets = useMemo(() => {
    const result: { name: string; rows: string[][] }[] = [];
    for (const line of text.split("\n")) {
      const header = line.match(/^\[Sheet: (.+?)\]/);
      if (header) {
        result.push({ name: header[1], rows: [] });
      } else if (line.trim() && result.length) {
        result[result.length - 1].rows.push(line.replace(/^\d+:\s?/, "").split(" | "));
      }
    }
    return result;
  }, [text]);
  const [active, setActive] = useState(0);
  if (!sheets.length) return <pre className="text-[13px] whitespace-pre-wrap">{text}</pre>;
  const sheet = sheets[Math.min(active, sheets.length - 1)];
  return (
    <div className="grid gap-3">
      {sheets.length > 1 && (
        <div role="tablist" className="flex flex-wrap gap-1.5">
          {sheets.map((s, i) => (
            <button
              key={s.name + i}
              type="button"
              role="tab"
              aria-selected={i === active}
              onClick={() => setActive(i)}
              className={cn(
                "rounded-md border px-2.5 py-1 text-[12px]",
                i === active ? "border-signal/50 bg-signal-dim text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
      <Table rows={sheet.rows.slice(0, 1000)} />
      {sheet.rows.length > 1000 && <p className="text-[12px] text-muted-foreground">Showing the first 1,000 rows.</p>}
    </div>
  );
}

function parseCsv(text: string, separator: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length && rows.length < 1000; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === separator) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

function CsvView({ text, separator }: { text: string; separator: string }) {
  const rows = useMemo(() => parseCsv(text, separator), [text, separator]);
  return <Table rows={rows} />;
}

/** Presentations arrive as "[Slide N]" sections, optionally with "Notes:". */
function SlidesView({ text }: { text: string }) {
  const slides = text.split(/\n*(?=\[Slide \d+\])/).filter((s) => s.trim());
  return (
    <ol className="grid gap-3">
      {slides.map((slide, i) => {
        const [first, ...rest] = slide.split("\n");
        const body = rest.join("\n");
        const [content, notes] = body.split(/\nNotes: /);
        return (
          <li key={i} className="rounded-xl border bg-surface-1 p-4">
            <p className="mb-2 font-mono text-[10.5px] tracking-[0.12em] text-subtle-foreground uppercase">{first.replace(/[[\]]/g, "")}</p>
            <p className="text-[14px] leading-relaxed whitespace-pre-wrap">{content}</p>
            {notes && <p className="mt-3 border-t pt-2 text-[12.5px] text-muted-foreground">Notes: {notes}</p>}
          </li>
        );
      })}
    </ol>
  );
}
