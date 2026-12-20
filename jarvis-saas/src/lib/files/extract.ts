import "server-only";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import mammoth from "mammoth";
import { toFile } from "openai";
import { extractText as extractPdfText } from "unpdf";
import { getServerEnv } from "@/lib/env/server";
import { getOpenAI } from "@/lib/openai/client";
import type { FileKind } from "@/types/database";

/**
 * Turns an uploaded file into text Jarvis can read. Documents are parsed
 * locally; images and scanned PDFs are read by an OpenAI vision model and
 * audio is transcribed. Anything else is stored but has no readable content.
 */

export const MAX_CONTENT_CHARS = 1_000_000;
const MAX_SHEET_ROWS = 5000;
const VISION_MAX_BYTES = 20 * 1024 * 1024;
const TRANSCRIBE_MAX_BYTES = 25 * 1024 * 1024;

const EXT = {
  text: ["txt", "md", "markdown", "csv", "tsv", "log", "rtf", "srt", "vtt", "ini", "cfg", "conf", "env"],
  code: [
    "json", "xml", "yaml", "yml", "toml", "html", "htm", "css", "scss", "js", "jsx", "ts", "tsx", "mjs", "cjs",
    "py", "rb", "go", "rs", "java", "kt", "swift", "c", "h", "cpp", "hpp", "cs", "php", "sh", "bash", "zsh",
    "sql", "r", "lua", "dart", "scala", "vue", "svelte", "graphql", "proto", "dockerfile", "makefile",
  ],
  document: ["docx"],
  spreadsheet: ["xlsx", "xlsm"],
  presentation: ["pptx"],
  pdf: ["pdf"],
  image: ["png", "jpg", "jpeg", "gif", "webp"],
  audio: ["mp3", "m4a", "wav", "webm", "ogg", "oga", "flac", "mpga", "mpeg", "aac"],
  video: ["mp4", "mov", "avi", "mkv", "m4v"],
  archive: ["zip", "rar", "7z", "tar", "gz", "tgz"],
} satisfies Partial<Record<FileKind, string[]>>;

function extension(name: string) {
  const lower = name.toLowerCase();
  const base = lower.split("/").pop() ?? lower;
  if (base === "dockerfile" || base === "makefile") return base;
  return base.includes(".") ? base.split(".").pop()! : "";
}

export function detectKind(name: string, mime: string): FileKind {
  const ext = extension(name);
  for (const [kind, list] of Object.entries(EXT) as [FileKind, string[]][]) {
    if (list.includes(ext)) return kind;
  }
  if (mime === "application/pdf") return "pdf";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("text/")) return "text";
  if (mime === "application/json" || mime.endsWith("+json") || mime.endsWith("+xml")) return "code";
  return "other";
}

interface Extracted {
  content: string | null;
  note: string | null;
}

const cap = (text: string): Extracted => {
  const clean = text.replace(/\r\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim();
  if (clean.length <= MAX_CONTENT_CHARS) return { content: clean || null, note: clean ? null : "The file has no text." };
  return {
    content: clean.slice(0, MAX_CONTENT_CHARS),
    note: `Very large file: only the first ${MAX_CONTENT_CHARS.toLocaleString("en")} characters are readable.`,
  };
};

function decodeText(bytes: Uint8Array) {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function htmlToText(html: string) {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ");
}

async function readPdf(bytes: Uint8Array) {
  // pdf.js takes ownership of (detaches) the buffer it is given, so pass a
  // copy: the original is still needed for OCR of scanned documents.
  const { text, totalPages } = await extractPdfText(bytes.slice(), { mergePages: false });
  return { text: text.map((page, i) => `[Page ${i + 1}]\n${page.trim()}`).join("\n\n"), totalPages };
}

async function readDocx(bytes: Uint8Array) {
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
  return value;
}

async function readXlsx(bytes: Uint8Array) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  const sheets: string[] = [];
  let truncated = false;
  workbook.eachSheet((sheet) => {
    const rows: string[] = [];
    sheet.eachRow({ includeEmpty: false }, (row, number) => {
      if (rows.length >= MAX_SHEET_ROWS) {
        truncated = true;
        return;
      }
      const values = (row.values as unknown[]).slice(1).map((cell) => cellText(cell));
      rows.push(`${number}: ${values.join(" | ")}`);
    });
    sheets.push(`[Sheet: ${sheet.name}] (${sheet.rowCount} rows)\n${rows.join("\n")}`);
  });
  return { text: sheets.join("\n\n"), truncated };
}

function cellText(cell: unknown): string {
  if (cell === null || cell === undefined) return "";
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  if (typeof cell === "object") {
    const value = cell as { result?: unknown; text?: string; richText?: { text: string }[]; hyperlink?: string };
    if (value.richText) return value.richText.map((r) => r.text).join("");
    if (value.text !== undefined) return String(value.text);
    if (value.result !== undefined) return cellText(value.result);
    return JSON.stringify(cell);
  }
  return String(cell).replace(/\s+/g, " ");
}

async function readPptx(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const slideFiles = Object.keys(zip.files)
    .filter((path) => /^ppt\/(slides|notesSlides)\/(slide|notesSlide)\d+\.xml$/.test(path))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)![1]) - Number(b.match(/(\d+)\.xml$/)![1]));
  const slides = new Map<number, { text: string[]; notes: string[] }>();
  for (const path of slideFiles) {
    const xml = await zip.file(path)!.async("string");
    const number = Number(path.match(/(\d+)\.xml$/)![1]);
    const runs = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => htmlToText(m[1]).trim()).filter(Boolean);
    const entry = slides.get(number) ?? { text: [], notes: [] };
    if (path.includes("notesSlides")) entry.notes.push(...runs);
    else entry.text.push(...runs);
    slides.set(number, entry);
  }
  return [...slides.entries()]
    .sort(([a], [b]) => a - b)
    .map(([n, s]) => `[Slide ${n}]\n${s.text.join("\n")}${s.notes.length ? `\nNotes: ${s.notes.join(" ")}` : ""}`)
    .join("\n\n");
}

/** Reads images and scanned PDFs with a vision-capable model. */
async function readWithVision(bytes: Uint8Array, name: string, mime: string, kind: "image" | "pdf") {
  const data = Buffer.from(bytes).toString("base64");
  const response = await getOpenAI().responses.create({
    model: getServerEnv().OPENAI_TEXT_MODEL,
    store: false,
    input: [
      {
        role: "user",
        content: [
          kind === "image"
            ? { type: "input_image", image_url: `data:${mime};base64,${data}`, detail: "high" }
            : { type: "input_file", filename: name, file_data: `data:application/pdf;base64,${data}` },
          {
            type: "input_text",
            text:
              "Transcribe all text in this file exactly, preserving structure (headings, lists, tables as rows). " +
              (kind === "image"
                ? "Then add a section 'Description:' describing the image in detail (people, objects, charts and their values, layout)."
                : "Mark each page as [Page N]."),
          },
        ],
      },
    ],
  });
  return response.output_text;
}

async function transcribe(bytes: Uint8Array, name: string) {
  const result = await getOpenAI().audio.transcriptions.create({
    file: await toFile(Buffer.from(bytes), name),
    model: getServerEnv().OPENAI_REALTIME_TRANSCRIPTION_MODEL,
  });
  return result.text;
}

export async function extractContent(bytes: Uint8Array, name: string, mime: string, kind: FileKind): Promise<Extracted> {
  switch (kind) {
    case "text":
    case "code": {
      const text = decodeText(bytes);
      return cap(/^(html?|xml)$/.test(extension(name)) || mime === "text/html" ? htmlToText(text) : text);
    }
    case "pdf": {
      const { text, totalPages } = await readPdf(bytes);
      const letters = text.replace(/\[Page \d+\]|\s/g, "").length;
      // Little or no text layer: a scanned document. Read it visually instead.
      if (letters < 40 * Math.max(1, Math.min(totalPages, 5))) {
        if (bytes.byteLength > VISION_MAX_BYTES) {
          return { content: text.trim() || null, note: "Scanned PDF too large to read with OCR (limit 20 MB)." };
        }
        const ocr = cap(await readWithVision(bytes, name, mime, "pdf"));
        return { content: ocr.content, note: ocr.note ?? "Scanned PDF, read with OCR." };
      }
      return cap(text);
    }
    case "document":
      return cap(await readDocx(bytes));
    case "spreadsheet": {
      const { text, truncated } = await readXlsx(bytes);
      const result = cap(text);
      return truncated ? { ...result, note: `Only the first ${MAX_SHEET_ROWS} rows of each sheet are readable.` } : result;
    }
    case "presentation":
      return cap(await readPptx(bytes));
    case "image": {
      if (bytes.byteLength > VISION_MAX_BYTES) return { content: null, note: "Image too large to read (limit 20 MB)." };
      const result = cap(await readWithVision(bytes, name, mime, "image"));
      return { content: result.content, note: result.note ?? "Image, read and described by AI." };
    }
    case "audio": {
      if (bytes.byteLength > TRANSCRIBE_MAX_BYTES) return { content: null, note: "Audio too large to transcribe (limit 25 MB)." };
      const result = cap(await transcribe(bytes, name));
      return { content: result.content, note: result.note ?? "Audio, transcribed by AI." };
    }
    default:
      return { content: null, note: "Stored. Jarvis can attach or share this file but can't read its contents." };
  }
}
