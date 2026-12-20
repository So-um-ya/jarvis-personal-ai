"use client";

import {
  Check,
  ExternalLink,
  Globe,
  Heart,
  Loader2,
  Lock,
  Mail,
  Maximize2,
  MessageCircle,
  Minimize2,
  RefreshCw,
  Repeat2,
  Send,
  ThumbsUp,
  TriangleAlert,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useFilePreview } from "@/components/files/file-preview";
import { RichText } from "@/components/jarvis/rich-text";
import { useRealtimeConfig } from "@/components/shell/realtime-provider";
import { api } from "@/lib/client-api";
import { getSupabaseBrowserClient, subscribeAsUser } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import type { PreviewContent, PreviewRef, WorkflowDetail, WorkflowStep } from "@/types/api";

/**
 * The in-app preview window: a small browser-style window that shows what
 * Jarvis wrote in the user's apps (read back from the app), and, before
 * anything is published, how the post will look on each platform. It opens
 * on its own when Jarvis writes something or a post is waiting for approval,
 * wherever the user is in the app.
 */

type Item = { key: string } & ({ type: "app"; ref: PreviewRef } | { type: "post"; workflowId: string; stepId?: string });

interface PreviewApi {
  openApp: (ref: PreviewRef) => void;
  openPost: (workflowId: string, stepId?: string) => void;
}

const PreviewContext = createContext<PreviewApi>({ openApp: () => undefined, openPost: () => undefined });
export const usePreview = () => useContext(PreviewContext);

export function PreviewProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const [active, setActive] = useState<string | null>(null);
  // A post preview opens on its own once per waiting step.
  const shownPosts = useRef(new Set<string>());

  const add = useCallback((item: Item) => {
    setItems((list) => [...list.filter((i) => i.key !== item.key), item].slice(-6));
    setActive(item.key);
  }, []);

  const api_ = useMemo<PreviewApi>(
    () => ({
      openApp: (ref) => add({ key: `app:${ref.app}:${ref.kind}:${ref.id ?? ref.url ?? ref.title}`, type: "app", ref }),
      openPost: (workflowId, stepId) => {
        if (stepId) shownPosts.current.add(stepId);
        add({ key: `post:${workflowId}:${stepId ?? ""}`, type: "post", workflowId, stepId });
      },
    }),
    [add],
  );

  const close = (key: string) => {
    setItems((list) => {
      const next = list.filter((i) => i.key !== key);
      if (active === key) setActive(next.at(-1)?.key ?? null);
      return next;
    });
  };

  return (
    <PreviewContext.Provider value={api_}>
      {children}
      <PostApprovalWatcher onWaiting={(workflowId, stepId) => !shownPosts.current.has(stepId) && api_.openPost(workflowId, stepId)} />
      <AnimatePresence>
        {items.length > 0 && active && (
          <PreviewWindow
            items={items}
            active={items.find((i) => i.key === active) ?? items.at(-1)!}
            onSelect={setActive}
            onClose={close}
            onCloseAll={() => {
              setItems([]);
              setActive(null);
            }}
          />
        )}
      </AnimatePresence>
    </PreviewContext.Provider>
  );
}

/** Opens the post preview the moment a publishing step starts waiting for the user's yes. */
function PostApprovalWatcher({ onWaiting }: { onWaiting: (workflowId: string, stepId: string) => void }) {
  const { userId, url, anonKey } = useRealtimeConfig();
  const latest = useRef(onWaiting);
  useEffect(() => {
    latest.current = onWaiting;
  });
  useEffect(() => {
    const supabase = getSupabaseBrowserClient(url, anonKey);
    const channel = supabase
      .channel(`post-preview:${userId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "workflow_steps", filter: `user_id=eq.${userId}` }, (payload) => {
        const row = payload.new as { id: string; workflow_id: string; agent: string; status: string; approval: string; started_at: string | null };
        if (row.agent === "publisher" && row.status === "awaiting_approval" && row.approval === "confirm" && !row.started_at) latest.current(row.workflow_id, row.id);
      });
    const unsubscribe = subscribeAsUser(supabase, channel);
    return () => {
      unsubscribe();
    };
  }, [userId, url, anonKey]);
  return null;
}

// ---- The window --------------------------------------------------------------

function PreviewWindow({
  items,
  active,
  onSelect,
  onClose,
  onCloseAll,
}: {
  items: Item[];
  active: Item;
  onSelect: (key: string) => void;
  onClose: (key: string) => void;
  onCloseAll: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [address, setAddress] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  return (
    <motion.section
      role="dialog"
      aria-label="Preview"
      initial={{ opacity: 0, y: 18, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 18, scale: 0.98 }}
      transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
      className={cn(
        "fixed z-[75] flex flex-col overflow-hidden rounded-2xl border border-border-strong bg-surface-1 shadow-float",
        expanded ? "inset-3 md:inset-10" : "right-3 bottom-3 h-[min(78dvh,46rem)] w-[min(calc(100vw-1.5rem),30rem)] sm:right-5 sm:bottom-5",
      )}
    >
      <header className="flex h-11 shrink-0 items-center gap-2 border-b bg-surface-2/70 pr-1.5 pl-3">
        <span className="flex gap-1.5" aria-hidden>
          <span className="size-2.5 rounded-full bg-[#ff5f57]" />
          <span className="size-2.5 rounded-full bg-[#febc2e]" />
          <span className="size-2.5 rounded-full bg-[#28c840]" />
        </span>
        <div className="mx-1 flex min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-background/70 px-2.5 py-1 font-mono text-[11px] text-muted-foreground">
          {address?.startsWith("https:") ? <Lock className="size-3 shrink-0" /> : <Globe className="size-3 shrink-0" />}
          <span className="truncate" title={address ?? undefined}>
            {address ? address.replace(/^https?:\/\//, "") : "Preview"}
          </span>
        </div>
        <WindowButton label="Refresh" onClick={() => setReload((n) => n + 1)}>
          <RefreshCw />
        </WindowButton>
        {address && (
          <WindowButton label="Open in a new tab" onClick={() => window.open(address, "_blank", "noopener,noreferrer")}>
            <ExternalLink />
          </WindowButton>
        )}
        <WindowButton label={expanded ? "Smaller" : "Larger"} onClick={() => setExpanded((v) => !v)}>
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </WindowButton>
        <WindowButton label="Close preview" onClick={onCloseAll}>
          <X />
        </WindowButton>
      </header>

      {items.length > 1 && (
        <nav aria-label="Previews" className="scrollbar-thin flex shrink-0 gap-1 overflow-x-auto border-b bg-surface-2/40 px-2 py-1.5">
          {items.map((item) => (
            <span
              key={item.key}
              className={cn(
                "flex max-w-48 shrink-0 items-center gap-1 rounded-lg border pl-2.5 text-[11.5px]",
                item.key === active.key ? "border-signal/40 bg-surface-1 text-foreground" : "border-transparent text-muted-foreground hover:bg-surface-1",
              )}
            >
              <button type="button" onClick={() => onSelect(item.key)} className="truncate py-1 outline-none">
                {item.type === "post" ? "Post preview" : (item.ref.title ?? item.ref.app)}
              </button>
              <button type="button" onClick={() => onClose(item.key)} aria-label="Close tab" className="rounded p-1 text-subtle-foreground hover:text-foreground">
                <X className="size-3" />
              </button>
            </span>
          ))}
        </nav>
      )}

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto bg-background">
        {active.type === "app" ? (
          <AppPreview key={`${active.key}:${reload}`} refValue={active.ref} onAddress={setAddress} />
        ) : (
          <PostPreview key={`${active.key}:${reload}`} workflowId={active.workflowId} stepId={active.stepId} onAddress={setAddress} onDone={() => onClose(active.key)} />
        )}
      </div>
    </motion.section>
  );
}

function WindowButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-surface-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5"
    >
      {children}
    </button>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div className="grid h-full min-h-60 place-items-center text-[13px] text-muted-foreground">
      <span className="flex items-center gap-2">
        <Loader2 className="size-4 animate-spin text-signal" /> {label}
      </span>
    </div>
  );
}

// ---- What Jarvis wrote --------------------------------------------------------

const APP_NAMES: Record<string, string> = {
  googledocs: "Google Docs",
  googlesheets: "Google Sheets",
  googledrive: "Google Drive",
  notion: "Notion",
  gmail: "Gmail",
  googlecalendar: "Google Calendar",
  instagram: "Instagram",
  twitter: "X",
  linkedin: "LinkedIn",
  youtube: "YouTube",
};

function AppPreview({ refValue, onAddress }: { refValue: PreviewRef; onAddress: (url: string | null) => void }) {
  const [content, setContent] = useState<PreviewContent | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    onAddress(refValue.url ?? null);
    api
      .getPreview(refValue)
      .then((c) => {
        if (!alive) return;
        setContent(c);
        if (c.url) onAddress(c.url);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [refValue, onAddress]);

  const appName = APP_NAMES[refValue.app] ?? refValue.app;
  if (error) {
    return (
      <div className="grid gap-3 p-6 text-center text-[13px]">
        <TriangleAlert className="mx-auto size-6 text-warning" />
        <p>Couldn’t load the preview from {appName}.</p>
        <p className="text-muted-foreground">{error}</p>
        {refValue.url && (
          <a href={refValue.url} target="_blank" rel="noreferrer" className="mx-auto inline-flex items-center gap-1 text-signal hover:underline">
            Open in {appName} <ExternalLink className="size-3.5" />
          </a>
        )}
      </div>
    );
  }
  if (!content) return <Loading label={`Opening ${appName}…`} />;

  return (
    <article className="grid gap-4 p-4 sm:p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="label-mono text-[9.5px] text-signal">Written by Jarvis · {appName}</p>
          <h2 className="mt-1 text-[16px] leading-snug font-medium">{content.title}</h2>
        </div>
        {content.url && (
          <a href={content.url} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-[12px] hover:bg-surface-2">
            Open in {appName} <ExternalLink className="size-3" />
          </a>
        )}
      </header>

      {content.fields && Object.keys(content.fields).length > 0 && (
        <dl className="grid gap-x-4 gap-y-2 rounded-xl border bg-surface-1 px-4 py-3 sm:grid-cols-2">
          {Object.entries(content.fields).map(([label, value]) => (
            <div key={label} className="grid min-w-0 gap-0.5">
              <dt className="label-mono text-[9.5px] text-subtle-foreground">{label}</dt>
              <dd className="truncate text-[13px]" title={value}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {content.embedUrl ? (
        <iframe
          src={content.embedUrl}
          title={content.title}
          className="h-[34rem] w-full rounded-xl border bg-white"
          sandbox="allow-scripts allow-same-origin allow-popups"
          loading="lazy"
        />
      ) : content.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={content.imageUrl} alt={content.title} className="w-full rounded-xl border object-contain" referrerPolicy="no-referrer" />
      ) : null}

      {content.rows && (
        <div className="scrollbar-thin overflow-auto rounded-xl border bg-white text-neutral-900">
          <table className="w-full border-collapse text-[12px]">
            <tbody>
              {content.rows.length ? (
                content.rows.map((row, r) => (
                  <tr key={r} className={r === 0 ? "bg-neutral-100 font-medium" : undefined}>
                    {row.map((cell, c) => (
                      <td key={c} className="border border-neutral-200 px-2 py-1 whitespace-nowrap">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="p-4 text-neutral-500">The sheet is empty.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {content.text !== undefined && (
        <div className={cn("rounded-xl border bg-white px-6 py-6 text-neutral-900 shadow-raised", refValue.kind === "email" && "px-5")}>
          {refValue.kind === "email" ? (
            <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap">{content.text || "(No body text)"}</p>
          ) : content.text ? (
            <RichText text={content.text} className="[&_*]:!text-neutral-900" />
          ) : (
            <p className="text-[13px] text-neutral-500">This is empty.</p>
          )}
        </div>
      )}
      {content.note && <p className="text-[12px] text-muted-foreground">{content.note}</p>}
    </article>
  );
}

// ---- How a post will look, before it's published ---------------------------------

type Platform = "instagram" | "linkedin" | "x" | "facebook" | "email" | "other";

function platformOf(step: WorkflowStep): Platform {
  const text = `${step.title} ${step.instructions}`.toLowerCase();
  if (/instagram/.test(text)) return "instagram";
  if (/linkedin/.test(text)) return "linkedin";
  if (/\btwitter\b|\bx\b|tweet/.test(text)) return "x";
  if (/facebook/.test(text)) return "facebook";
  if (/e-?mail|gmail/.test(text)) return "email";
  return "other";
}

const SECTION = /^\s*\**(Instagram|LinkedIn|X|Twitter|Facebook|Email)\**\s*:\s*/im;

/** The caption written for this platform (from a "LinkedIn:" section), or the latest text. */
function captionFor(steps: WorkflowStep[], platform: Platform) {
  const texts = steps.filter((s) => s.output.text && s.agent !== "publisher").map((s) => s.output.text!);
  for (const text of [...texts].reverse()) {
    if (!SECTION.test(text)) continue;
    const parts = text.split(/^\s*\**(Instagram|LinkedIn|X|Twitter|Facebook|Email)\**\s*:\s*/im);
    for (let i = 1; i < parts.length; i += 2) {
      const name = parts[i].toLowerCase();
      if (name === platform || (platform === "x" && name === "twitter")) return parts[i + 1].trim();
    }
  }
  const copy = [...steps].reverse().find((s) => s.agent === "copywriter" && s.output.text);
  return copy?.output.text ?? texts.at(-1) ?? "";
}

function PostPreview({ workflowId, stepId, onAddress, onDone }: { workflowId: string; stepId?: string; onAddress: (url: string | null) => void; onDone: () => void }) {
  const [workflow, setWorkflow] = useState<WorkflowDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const files = useFilePreview();

  useEffect(() => {
    let alive = true;
    api
      .getWorkflow(workflowId)
      .then((w) => alive && setWorkflow(w))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [workflowId]);

  const step = workflow?.steps.find((s) => s.id === stepId) ?? workflow?.steps.find((s) => s.agent === "publisher" && s.status === "awaiting_approval") ?? workflow?.steps.find((s) => s.agent === "publisher" && s.status === "pending");
  const platform = step ? platformOf(step) : "other";
  useEffect(() => {
    if (workflow) onAddress(`${window.location.origin}/workflows/${workflow.id}`);
  }, [workflow, onAddress]);

  if (error) return <p className="p-6 text-center text-[13px] text-destructive">{error}</p>;
  if (!workflow) return <Loading label="Preparing the post preview…" />;
  if (!step) return <p className="p-6 text-center text-[13px] text-muted-foreground">Nothing in this workflow is waiting to be published.</p>;

  const before = workflow.steps.filter((s) => s.position < step.position);
  const images = before.flatMap((s) => s.output.files ?? []).filter((f) => f.kind === "image");
  const caption = captionFor(before, platform);
  const waiting = step.status === "awaiting_approval" && step.approval === "confirm" && !step.startedAt;
  const image = images.at(-1);
  const src = image ? `/api/files/${image.id}/download?inline=1` : null;

  async function approve() {
    setBusy(true);
    try {
      await api.workflowAction(workflowId, { action: "approve_step", stepId: step!.id });
      toast.success(platform === "email" ? "Approved: sending now" : "Approved: publishing now");
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <article className="grid gap-4 p-4 sm:p-5">
      <header>
        <p className="label-mono text-[9.5px] text-signal">{waiting ? "Before it goes out" : "Preview"} · {workflow.title}</p>
        <h2 className="mt-1 text-[16px] leading-snug font-medium">{step.title}</h2>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          This is how it will look. {waiting ? "Nothing is published until you approve." : ""}
        </p>
      </header>

      {platform === "instagram" && !src && (
        <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/8 px-3 py-2 text-[12.5px] text-warning">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> Instagram needs an image, and this workflow hasn’t made one. Add an image step before approving.
        </p>
      )}

      <div className="mx-auto w-full max-w-[26rem]">
        {platform === "instagram" ? (
          <InstagramMock src={src} caption={caption} />
        ) : platform === "linkedin" ? (
          <LinkedInMock src={src} caption={caption} />
        ) : platform === "x" ? (
          <XMock src={src} caption={caption} />
        ) : platform === "facebook" ? (
          <FacebookMock src={src} caption={caption} />
        ) : platform === "email" ? (
          <EmailMock step={step} body={caption} />
        ) : (
          <GenericMock src={src} caption={caption} />
        )}
      </div>

      {images.length > 0 && (
        <section className="grid gap-2">
          <p className="label-mono text-[9.5px] text-subtle-foreground">Generated images</p>
          <ul className="flex gap-2">
            {images.map((f) => (
              <li key={f.id}>
                <button type="button" onClick={() => files.open(f, images)} className="block overflow-hidden rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`View ${f.name} full size`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/files/${f.id}/download?inline=1`} alt={f.name} className="size-16 object-cover" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur sm:-mx-5 sm:px-5">
        {waiting ? (
          <button
            type="button"
            onClick={() => void approve()}
            disabled={busy || (platform === "instagram" && !src)}
            className="flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-[13.5px] font-medium text-primary-foreground hover:bg-primary/85 disabled:opacity-50"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} {platform === "email" ? "Approve & send" : "Approve & publish"}
          </button>
        ) : (
          <span className="text-[12.5px] text-muted-foreground">This step isn’t waiting for approval.</span>
        )}
        <Link href={`/workflows/${workflow.id}`} className="flex h-10 items-center rounded-full border px-4 text-[13px] hover:bg-surface-2">
          Edit in the workflow
        </Link>
      </footer>
    </article>
  );
}

function CaptionText({ text, clamp = true }: { text: string; clamp?: boolean }) {
  const [open, setOpen] = useState(!clamp);
  if (!text) return <span className="text-neutral-400">(No caption yet)</span>;
  return (
    <>
      <span className={cn("whitespace-pre-wrap", !open && "line-clamp-4")}>{text}</span>
      {!open && text.length > 180 && (
        <button type="button" onClick={() => setOpen(true)} className="text-neutral-500">
          … more
        </button>
      )}
    </>
  );
}

function Avatar({ letter, className }: { letter: string; className?: string }) {
  return <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-pink-500 to-amber-400 text-[12px] font-semibold text-white", className)}>{letter}</span>;
}

function MockImage({ src, aspect }: { src: string | null; aspect: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="Post image" className={cn("w-full bg-neutral-100 object-cover", aspect)} />
  ) : (
    <div className={cn("flex w-full items-center justify-center bg-neutral-100 text-[12px] text-neutral-400", aspect)}>No image</div>
  );
}

function InstagramMock({ src, caption }: { src: string | null; caption: string }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-white text-[13px] text-neutral-900 shadow-raised">
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <Avatar letter="Y" className="ring-2 ring-pink-500 ring-offset-1" />
        <span className="font-semibold">your_account</span>
      </div>
      <MockImage src={src} aspect="aspect-[4/5]" />
      <div className="flex items-center gap-3.5 px-3 pt-2.5 text-neutral-800">
        <Heart className="size-5" /> <MessageCircle className="size-5" /> <Send className="size-5" />
      </div>
      <p className="px-3 pt-1.5 pb-3 leading-snug">
        <span className="mr-1.5 font-semibold">your_account</span>
        <CaptionText text={caption} />
      </p>
    </div>
  );
}

function LinkedInMock({ src, caption }: { src: string | null; caption: string }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-white text-[13px] text-neutral-900 shadow-raised">
      <div className="flex items-center gap-2.5 px-3.5 pt-3">
        <Avatar letter="Y" className="size-10 rounded-full" />
        <div className="leading-tight">
          <p className="font-semibold">You</p>
          <p className="text-[11.5px] text-neutral-500">Now · 🌐</p>
        </div>
      </div>
      <p className="px-3.5 py-2.5 leading-relaxed">
        <CaptionText text={caption} />
      </p>
      {src && <MockImage src={src} aspect="aspect-[1.91/1]" />}
      <div className="flex justify-around border-t px-3 py-2 text-[12px] text-neutral-600">
        <span className="flex items-center gap-1">
          <ThumbsUp className="size-4" /> Like
        </span>
        <span className="flex items-center gap-1">
          <MessageCircle className="size-4" /> Comment
        </span>
        <span className="flex items-center gap-1">
          <Repeat2 className="size-4" /> Repost
        </span>
        <span className="flex items-center gap-1">
          <Send className="size-4" /> Send
        </span>
      </div>
    </div>
  );
}

function XMock({ src, caption }: { src: string | null; caption: string }) {
  const over = caption.length > 280;
  return (
    <div className="flex gap-3 rounded-xl border bg-white p-3.5 text-[14px] text-neutral-900 shadow-raised">
      <Avatar letter="Y" className="size-10" />
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px]">
          <span className="font-semibold">You</span> <span className="text-neutral-500">@you · now</span>
        </p>
        <p className="mt-0.5 leading-snug whitespace-pre-wrap">{caption || <span className="text-neutral-400">(No text yet)</span>}</p>
        {src && <MockImage src={src} aspect="mt-2.5 aspect-[16/9] rounded-2xl border" />}
        <div className="mt-2.5 flex justify-between pr-6 text-neutral-500">
          <MessageCircle className="size-4" /> <Repeat2 className="size-4" /> <Heart className="size-4" /> <Send className="size-4" />
        </div>
        <p className={cn("mt-2 text-right text-[11px]", over ? "font-medium text-red-600" : "text-neutral-400")}>
          {caption.length}/280{over ? ": too long for X" : ""}
        </p>
      </div>
    </div>
  );
}

function FacebookMock({ src, caption }: { src: string | null; caption: string }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-white text-[13.5px] text-neutral-900 shadow-raised">
      <div className="flex items-center gap-2.5 px-3.5 pt-3">
        <Avatar letter="Y" className="size-10" />
        <div className="leading-tight">
          <p className="font-semibold">Your Page</p>
          <p className="text-[11.5px] text-neutral-500">Just now · 🌐</p>
        </div>
      </div>
      <p className="px-3.5 py-2.5 leading-snug">
        <CaptionText text={caption} />
      </p>
      {src && <MockImage src={src} aspect="aspect-square" />}
      <div className="flex justify-around border-t px-3 py-2 text-[12.5px] text-neutral-600">
        <span>Like</span>
        <span>Comment</span>
        <span>Share</span>
      </div>
    </div>
  );
}

function EmailMock({ step, body }: { step: WorkflowStep; body: string }) {
  const to = `${step.title} ${step.instructions}`.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0];
  const subject = body.match(/^\s*subject:\s*(.+)$/im)?.[1]?.trim();
  const text = subject ? body.replace(/^\s*subject:.*$/im, "").trim() : body;
  return (
    <div className="overflow-hidden rounded-xl border bg-white text-[13.5px] text-neutral-900 shadow-raised">
      <div className="grid gap-1 border-b px-4 py-3 text-[12.5px]">
        <p className="flex items-center gap-2 font-medium">
          <Mail className="size-4 text-neutral-500" /> {subject ?? "(Subject from the email step)"}
        </p>
        <p className="text-neutral-600">To: {to ?? "your own address (from the email step)"}</p>
      </div>
      <p className="px-4 py-4 leading-relaxed whitespace-pre-wrap">{text || <span className="text-neutral-400">(No message yet)</span>}</p>
    </div>
  );
}

function GenericMock({ src, caption }: { src: string | null; caption: string }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-white text-[13.5px] text-neutral-900 shadow-raised">
      {src && <MockImage src={src} aspect="aspect-video" />}
      <p className="px-4 py-3 leading-relaxed whitespace-pre-wrap">{caption || <span className="text-neutral-400">(Nothing written yet)</span>}</p>
    </div>
  );
}
