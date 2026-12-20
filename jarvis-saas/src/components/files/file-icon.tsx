import {
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { FileKind } from "@/types/database";

const ICONS: Record<FileKind, typeof File> = {
  pdf: FileText,
  document: FileText,
  spreadsheet: FileSpreadsheet,
  presentation: Presentation,
  text: FileText,
  code: FileCode,
  image: FileImage,
  audio: FileAudio,
  video: FileVideo,
  archive: FileArchive,
  other: File,
};

export const KIND_LABEL: Record<FileKind, string> = {
  pdf: "PDF",
  document: "Document",
  spreadsheet: "Spreadsheet",
  presentation: "Slides",
  text: "Text",
  code: "Code",
  image: "Image",
  audio: "Audio",
  video: "Video",
  archive: "Archive",
  other: "File",
};

export function FileIcon({ kind, className }: { kind: FileKind; className?: string }) {
  const Icon = ICONS[kind] ?? File;
  return (
    <span
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted-foreground",
        kind === "pdf" && "text-destructive/80",
        kind === "spreadsheet" && "text-success/80",
        kind === "presentation" && "text-warning/80",
        (kind === "image" || kind === "audio" || kind === "video") && "text-signal/80",
        className,
      )}
      aria-hidden
    >
      <Icon className="size-4" />
    </span>
  );
}
