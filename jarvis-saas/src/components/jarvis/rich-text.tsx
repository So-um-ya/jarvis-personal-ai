"use client";

import {
  CalendarDays,
  CheckSquare,
  ExternalLink,
  FileText,
  Link2,
  Mail,
  MessageSquare,
  Paperclip,
  ShoppingBag,
  Sparkles,
  User,
  type LucideIcon,
} from "lucide-react";
import { memo, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { z } from "zod";
import { cn } from "@/lib/utils";

/**
 * Renders the assistant's replies: Markdown (headings, lists, tables, code,
 * links) styled for the app, and ```jarvis-cards blocks, which Jarvis uses
 * for records it pulls from apps or the web (emails, drafts, events, files…),
 * as cards with labelled fields.
 */

const KIND_ICONS: Record<string, LucideIcon> = {
  email: Mail,
  draft: Mail,
  event: CalendarDays,
  file: FileText,
  document: FileText,
  post: MessageSquare,
  message: MessageSquare,
  task: CheckSquare,
  contact: User,
  person: User,
  link: Link2,
  result: Link2,
  product: ShoppingBag,
};

const cardSchema = z.object({
  title: z.string().optional(),
  kind: z.string().optional(),
  items: z
    .array(
      z.object({
        title: z.string().default("Untitled"),
        subtitle: z.string().optional(),
        kind: z.string().optional(),
        fields: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
        attachments: z.array(z.string()).optional(),
        badges: z.array(z.string()).optional(),
        body: z.string().optional(),
        /** Longer labelled text, e.g. "What it says", "Why it matters". */
        sections: z.array(z.object({ label: z.string(), text: z.string() })).optional(),
        url: z.string().optional(),
      }),
    )
    .default([]),
});
type CardsData = z.infer<typeof cardSchema>;

function parseCards(source: string): CardsData | null {
  try {
    const parsed = cardSchema.safeParse(JSON.parse(source));
    return parsed.success && parsed.data.items.length ? parsed.data : null;
  } catch {
    return null;
  }
}

const safeUrl = (url?: string) => (url && /^https?:\/\//i.test(url) ? url : undefined);

// ---- Lists of records → cards ----------------------------------------------
// Models often present records as a list of bold titles, each with a nested
// list of "**Label:** value" lines. That shape is turned into cards, so the
// chat looks right whether or not the reply used a cards block.

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

const isEl = (node: HastNode, ...tags: string[]) => node.type === "element" && tags.includes(node.tagName ?? "");
const textOf = (node: HastNode): string => (node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(textOf).join(""));
/** A list item's inline content, looking through paragraph wrappers (loose lists). */
const inline = (nodes: HastNode[]) => nodes.flatMap((n) => (isEl(n, "p") ? (n.children ?? []) : [n]));
const hrefIn = (nodes: HastNode[]): string | undefined => {
  for (const n of nodes) {
    if (isEl(n, "a") && typeof n.properties?.href === "string") return n.properties.href;
    const inner = hrefIn(n.children ?? []);
    if (inner) return inner;
  }
  return undefined;
};

const LONG_FIELDS = /^(content|summary|body|description|snippet|preview|what it says|details|notes|why it matters|message|overview|key points?)$/i;
const LINK_FIELDS = /^(link|url|source link|read more|article|open)$/i;

function inferKind(labels: string[]) {
  const has = (re: RegExp) => labels.some((l) => re.test(l));
  if (has(/^(from|to|cc|subject|recipient)$/i)) return "email";
  if (has(/^(start|end|when|location|attendees|time)$/i)) return "event";
  if (has(/^(size|file type|format|pages)$/i)) return "file";
  if (has(/^(source|published|author|outlet)$/i)) return "link";
  return undefined;
}

function recordsFromList(list: HastNode): CardsData | null {
  const items = (list.children ?? []).filter((c) => isEl(c, "li"));
  if (!items.length) return null;
  const labels: string[] = [];
  const records: CardsData["items"] = [];
  for (const li of items) {
    const kids = li.children ?? [];
    const nested = kids.find((k) => isEl(k, "ul", "ol"));
    if (!nested) return null;
    const head = inline(kids.filter((k) => k !== nested));
    const strong = head.find((k) => isEl(k, "strong"));
    if (!strong) return null;
    const subtitle = head.filter((k) => k !== strong).map(textOf).join("").replace(/^[\s—–:|-]+/, "").trim();
    const lines = (nested.children ?? []).filter((c) => isEl(c, "li"));
    if (lines.length < 2) return null;
    const rawTitle = textOf(strong).replace(/:\s*$/, "").trim() || "Untitled";
    // "Draft 1 — Subject" → title "Subject" with a "Draft 1" badge.
    const prefixed = rawTitle.match(/^([A-Za-z]+ #?\d+)\s*[—–:|-]\s+(.+)$/);
    const record: CardsData["items"][number] = {
      title: prefixed ? prefixed[2] : rawTitle,
      ...(prefixed ? { badges: [prefixed[1]] } : {}),
      fields: {},
      sections: [],
      attachments: [],
    };
    if (subtitle) record.subtitle = subtitle;
    for (const line of lines) {
      const parts = inline(line.children ?? []);
      const label = parts.find((k) => isEl(k, "strong"));
      if (!label || parts.indexOf(label) > 1) return null;
      const name = textOf(label).replace(/:\s*$/, "").trim();
      const valueNodes = parts.filter((k) => k !== label);
      const value = valueNodes.map(textOf).join("").replace(/^\s*:\s*/, "").trim();
      const href = safeUrl(hrefIn(valueNodes));
      labels.push(name);
      if (href && (LINK_FIELDS.test(name) || !value || value === href)) {
        record.url ??= href;
        continue;
      }
      if (href) record.url ??= href;
      if (/attach/i.test(name)) {
        const files = value.match(/[\w()\[\] .-]+\.[a-z0-9]{2,5}\b/gi)?.map((f) => f.trim().replace(/^(yes,?\s*)/i, ""));
        if (files?.length) record.attachments!.push(...files);
        else if (!/^(no|none)\b/i.test(value)) record.fields![name] = value;
        continue;
      }
      if (!value) continue;
      if (LONG_FIELDS.test(name) || value.length > 90) record.sections!.push({ label: name, text: value });
      else record.fields![name] = value;
    }
    records.push(record);
  }
  return { kind: inferKind(labels), items: records };
}

function CardsBlock({ data }: { data: CardsData }) {
  return (
    <section className="my-3 grid grid-cols-1 gap-2.5 first:mt-0 last:mb-0" aria-label={data.title ?? "Results"}>
      {data.title && (
        <header className="flex items-center gap-2">
          <h4 className="text-[13px] font-medium">{data.title}</h4>
          <span className="label-mono rounded-full bg-surface-2 px-2 py-0.5 text-[9.5px] text-muted-foreground">{data.items.length}</span>
        </header>
      )}
      <ul className="grid grid-cols-1 gap-2.5">
        {data.items.map((item, index) => (
          <li key={index}>
            <RecordCard item={item} kind={item.kind ?? data.kind} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function RecordCard({ item, kind }: { item: CardsData["items"][number]; kind?: string }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = KIND_ICONS[(kind ?? "").toLowerCase()] ?? Sparkles;
  const fields = Object.entries(item.fields ?? {}).filter(([, v]) => v !== null && v !== "" && v !== undefined);
  const url = safeUrl(item.url);
  const long = (item.body?.length ?? 0) > 220;

  return (
    <article className="overflow-hidden rounded-2xl border bg-surface-1 shadow-raised">
      <header className="flex items-start gap-3 px-4 pt-3.5 pb-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border bg-surface-2 text-signal">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h5 className="text-[14px] leading-snug font-medium text-balance">{item.title}</h5>
          {item.subtitle && <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">{item.subtitle}</p>}
        </div>
        {item.badges && item.badges.length > 0 && (
          <div className="flex max-w-[45%] shrink-0 flex-wrap justify-end gap-1">
            {item.badges.slice(0, 3).map((badge) => (
              <span key={badge} className="label-mono rounded-full border px-2 py-0.5 text-[9.5px] whitespace-nowrap text-muted-foreground">
                {badge}
              </span>
            ))}
          </div>
        )}
      </header>

      {fields.length > 0 && (
        <dl className="grid grid-cols-1 gap-x-4 gap-y-2 border-t bg-surface-2/40 px-4 py-3 sm:grid-cols-2">
          {fields.map(([label, value]) => (
            <div key={label} className="grid min-w-0 gap-0.5">
              <dt className="label-mono text-[9.5px] text-subtle-foreground">{label}</dt>
              <dd className="truncate text-[12.5px]" title={String(value)}>
                {String(value)}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {item.sections && item.sections.length > 0 && (
        <div className="grid gap-2.5 border-t px-4 py-3">
          {item.sections.map((section) => (
            <div key={section.label} className="grid gap-0.5">
              <p className="label-mono text-[9.5px] text-subtle-foreground">{section.label}</p>
              <p className="text-[13px] leading-relaxed text-foreground/90">{section.text}</p>
            </div>
          ))}
        </div>
      )}

      {item.body && (
        <div className="border-t px-4 py-3">
          <p className={cn("text-[13px] leading-relaxed whitespace-pre-line text-foreground/90", !expanded && long && "line-clamp-3")}>{item.body}</p>
          {long && (
            <button type="button" onClick={() => setExpanded((v) => !v)} className="mt-1 text-[12px] text-signal outline-none hover:underline focus-visible:underline">
              {expanded ? "Show less" : "Show more"}
            </button>
          )}
        </div>
      )}

      {((item.attachments?.length ?? 0) > 0 || url) && (
        <footer className="flex flex-wrap items-center gap-1.5 border-t px-4 py-2.5">
          {item.attachments?.map((name) => (
            <span key={name} className="inline-flex max-w-60 items-center gap-1.5 rounded-lg border bg-surface-2/60 px-2 py-1 text-[11.5px] text-muted-foreground">
              <Paperclip className="size-3 shrink-0" />
              <span className="truncate">{name}</span>
            </span>
          ))}
          {url && (
            <a href={url} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-[12px] text-signal hover:underline">
              Open <ExternalLink className="size-3" />
            </a>
          )}
        </footer>
      )}
    </article>
  );
}

function CardsSkeleton() {
  return (
    <div className="my-3 grid grid-cols-1 gap-2.5" aria-label="Preparing results">
      {[0, 1].map((i) => (
        <div key={i} className="h-28 animate-pulse rounded-2xl border bg-surface-2/60" />
      ))}
    </div>
  );
}

function components(pending: boolean): Components {
  return {
    p: ({ children }) => <p className="my-2.5 first:mt-0 last:mb-0">{children}</p>,
    strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
    a: ({ href, children }) => (
      <a href={safeUrl(href)} target="_blank" rel="noreferrer" className="text-signal underline decoration-signal/40 underline-offset-2 hover:decoration-signal">
        {children}
      </a>
    ),
    h1: ({ children }) => <h3 className="mt-4 mb-2 text-[16px] font-semibold first:mt-0">{children}</h3>,
    h2: ({ children }) => <h3 className="mt-4 mb-2 text-[15px] font-semibold first:mt-0">{children}</h3>,
    h3: ({ children }) => <h4 className="mt-3.5 mb-1.5 text-[14px] font-semibold first:mt-0">{children}</h4>,
    h4: ({ children }) => <h5 className="mt-3 mb-1 text-[13.5px] font-semibold first:mt-0">{children}</h5>,
    ul: ({ node, children }) => {
      const records = node ? recordsFromList(node as unknown as HastNode) : null;
      if (records) return <CardsBlock data={records} />;
      return <ul className="my-2.5 grid list-disc gap-1.5 pl-5 marker:text-subtle-foreground first:mt-0 last:mb-0">{children}</ul>;
    },
    ol: ({ node, children }) => {
      const records = node ? recordsFromList(node as unknown as HastNode) : null;
      if (records) return <CardsBlock data={records} />;
      return <ol className="my-2.5 grid list-decimal gap-1.5 pl-5 marker:text-subtle-foreground first:mt-0 last:mb-0">{children}</ol>;
    },
    li: ({ children }) => <li className="pl-1 [&>ol]:mt-1.5 [&>p]:my-0 [&>ul]:mt-1.5">{children}</li>,
    blockquote: ({ children }) => <blockquote className="my-3 border-l-2 border-signal/40 pl-3.5 text-muted-foreground">{children}</blockquote>,
    hr: () => <hr className="my-4 border-border" />,
    table: ({ children }) => (
      <div className="scrollbar-thin my-3 overflow-x-auto rounded-xl border">
        <table className="w-full border-collapse text-[13px]">{children}</table>
      </div>
    ),
    thead: ({ children }) => <thead className="bg-surface-2/70">{children}</thead>,
    th: ({ children }) => <th className="label-mono px-3 py-2 text-left text-[10px] font-normal whitespace-nowrap text-muted-foreground">{children}</th>,
    td: ({ children }) => <td className="border-t px-3 py-2 align-top">{children}</td>,
    pre: ({ children }) => <>{children}</>,
    code: ({ className, children }) => {
      const language = /language-([\w-]+)/.exec(className ?? "")?.[1];
      const source = String(children ?? "").replace(/\n$/, "");
      if (language === "jarvis-cards") {
        const data = parseCards(source);
        if (data) return <CardsBlock data={data} />;
        if (pending) return <CardsSkeleton />;
      }
      if (!language && !source.includes("\n")) {
        return <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[12.5px]">{children}</code>;
      }
      return (
        <pre className="scrollbar-thin my-3 overflow-x-auto rounded-xl border bg-surface-2/60 p-3.5 font-mono text-[12.5px] leading-relaxed">
          <code>{source}</code>
        </pre>
      );
    },
  };
}

/** The assistant's reply, formatted. */
export const RichText = memo(function RichText({ text, pending = false, className }: { text: string; pending?: boolean; className?: string }) {
  return (
    <div className={cn("min-w-0 text-[14px] leading-relaxed break-words", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components(pending)}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
