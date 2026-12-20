"use client";

import {
  Activity,
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  Check,
  Eye,
  Heart,
  LayoutGrid,
  Loader2,
  MessageCircle,
  MessageSquareText,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  Unplug,
  Workflow,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { toast } from "sonner";
import { usePreview } from "@/components/preview/preview";
import { useRealtimeConfig } from "@/components/shell/realtime-provider";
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
import { StatusPill, WORKFLOW_STATUS } from "@/components/workflows/workflow-meta";
import { TemplateFlow } from "@/components/workflows/template-flow";
import { api } from "@/lib/client-api";
import { formatRelative } from "@/lib/format";
import { getSupabaseBrowserClient, subscribeAsUser } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import type { AppActivityItem, AppPageData, PreviewRef } from "@/types/api";
import { AskJarvis, type AskHandle } from "./ask-jarvis";

type Tab = "overview" | "activity" | "actions" | "workflows";

const TABS: { id: Tab; label: string; icon: typeof Activity }[] = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "activity", label: "Activity", icon: Activity },
  { id: "actions", label: "Actions", icon: Zap },
  { id: "workflows", label: "Workflows", icon: Workflow },
];

export function AppView({
  data,
  assistantName,
  initialTab,
  returned,
}: {
  data: AppPageData;
  assistantName: string;
  initialTab: Tab;
  returned: { failed: boolean } | null;
}) {
  const { app, snapshot } = data;
  const connected = app.status === "connected";
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(initialTab);
  const ask = useRef<AskHandle>(null);

  useLiveRefresh(app.slug, connected);

  // Back from Composio's sign-in.
  const shownReturn = useRef(false);
  useEffect(() => {
    if (!returned || shownReturn.current) return;
    shownReturn.current = true;
    if (returned.failed || !connected) toast.error(`${app.name} wasn’t connected. Try again.`);
    else toast.success(`${app.name} connected. ${assistantName} can use it now.`);
    router.replace(`/apps/${app.slug}`, { scroll: false });
  }, [returned, connected, app.name, app.slug, assistantName, router]);

  // First visit after connecting: read the account straight away.
  const syncing = useAutoSync(connected && data.syncs && !snapshot);

  const askAbout = (text: string, send = false) => ask.current?.ask(text, send);

  if (!connected) return <NotConnected data={data} assistantName={assistantName} />;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="grid min-w-0 content-start gap-6">
        <AppHeader data={data} />
        <Stats data={data} />

        <nav aria-label={`${app.name} sections`} className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-full border bg-surface-2 p-1">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                window.history.replaceState(null, "", id === "overview" ? `/apps/${app.slug}` : `/apps/${app.slug}?tab=${id}`);
              }}
              aria-current={tab === id ? "page" : undefined}
              className={cn(
                "label-mono flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[11px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                tab === id ? "bg-surface-1 text-foreground shadow-raised" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-3.5" />
              {label}
              {id === "activity" && data.activity.length > 0 && <span className="text-subtle-foreground">{data.activity.length}</span>}
            </button>
          ))}
        </nav>

        {tab === "overview" && <Overview data={data} syncing={syncing} onAsk={askAbout} assistantName={assistantName} />}
        {tab === "activity" && <ActivityList items={data.activity} appName={app.name} assistantName={assistantName} onAsk={askAbout} />}
        {tab === "actions" && <Actions data={data} onAsk={askAbout} />}
        {tab === "workflows" && <Workflows data={data} />}
      </div>

      <aside className="lg:sticky lg:top-0 lg:h-[calc(100dvh-7.5rem)]">
        <AskJarvis ref={ask} app={app} assistantName={assistantName} quick={data.quick} />
      </aside>
    </div>
  );
}

// ---- Live data ------------------------------------------------------------------

/** Re-renders with fresh server data when this app's snapshot or activity changes. */
function useLiveRefresh(slug: string, enabled: boolean) {
  const router = useRouter();
  const { userId, url, anonKey } = useRealtimeConfig();
  useEffect(() => {
    if (!enabled) return;
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => router.refresh(), 1200);
    };
    const supabase = getSupabaseBrowserClient(url, anonKey);
    const channel = supabase
      .channel(`app-page:${userId}:${slug}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "app_snapshots", filter: `user_id=eq.${userId}` }, (payload) => {
        if ((payload.new as { app?: string })?.app === slug) refresh();
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "tool_events", filter: `user_id=eq.${userId}` }, (payload) => {
        if ((payload.new as { node?: string })?.node === slug) refresh();
      });
    const unsubscribe = subscribeAsUser(supabase, channel);
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [slug, enabled, userId, url, anonKey, router]);
}

function useAutoSync(needed: boolean) {
  const router = useRouter();
  const [syncing, setSyncing] = useState(needed);
  const started = useRef(false);
  useEffect(() => {
    if (!needed || started.current) return;
    started.current = true;
    api
      .refreshAccountContext()
      .catch(() => undefined)
      .finally(() => {
        setSyncing(false);
        router.refresh();
      });
  }, [needed, router]);
  return syncing && needed;
}

// ---- Header ---------------------------------------------------------------------

function AppLogo({ logo, size = "md" }: { logo: string | null; size?: "md" | "lg" }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center overflow-hidden bg-white/95 shadow-raised", size === "lg" ? "size-16 rounded-2xl p-2.5" : "size-12 rounded-xl p-2")}>
      {logo ? (
        // Logos come from Composio's CDN; a plain img avoids allow-listing remote hosts.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt="" className="size-full object-contain" />
      ) : (
        <Share2 className="size-5 text-black/60" />
      )}
    </span>
  );
}

/** The profile's text fields (handle, name, email…) as one line under the name. */
function identity(profile: Record<string, string> | null) {
  if (!profile) return null;
  const handle = profile.username ? `@${profile.username.replace(/^@/, "")}` : null;
  return [handle, profile.name, profile.email, profile.headline, profile.title].filter((v, i, a) => v && a.indexOf(v) === i).join(" · ") || null;
}

function AppHeader({ data }: { data: AppPageData }) {
  const { app, snapshot } = data;
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<"reconnect" | "disconnect" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const who = identity(snapshot?.profile ?? null);

  async function refresh() {
    setRefreshing(true);
    try {
      await api.refreshAccountContext();
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  async function reconnect() {
    setBusy("reconnect");
    try {
      window.location.assign(await api.connectIntegration(app.slug, "app"));
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(null);
    }
  }

  async function disconnect() {
    if (!app.connectionId) return;
    setBusy("disconnect");
    try {
      await api.disconnectIntegration(app.connectionId);
      toast.success(`${app.name} disconnected`);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  return (
    <header className="flex flex-wrap items-center gap-4 rounded-2xl border bg-surface-1 p-5 shadow-raised">
      <AppLogo logo={app.logo} size="lg" />
      <div className="min-w-0 flex-1">
        <h1 className="text-xl font-medium tracking-tight">{app.name}</h1>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-success" /> Connected
          </span>
          {who && <span className="truncate text-foreground/80">{who}</span>}
          {snapshot && (
            <span className="text-subtle-foreground" suppressHydrationWarning>
              · synced {formatRelative(snapshot.syncedAt)}
            </span>
          )}
        </p>
        {snapshot?.error && (
          <p className="mt-1 line-clamp-2 flex items-start gap-1 text-[12px] text-warning">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" /> Some of it couldn’t refresh: {snapshot.error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {data.syncs && (
          <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={refreshing}>
            <RefreshCw className={cn(refreshing && "animate-spin")} /> {refreshing ? "Syncing…" : "Sync now"}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => void reconnect()} disabled={busy !== null}>
          {busy === "reconnect" ? <Loader2 className="animate-spin" /> : <ArrowUpRight />} Reconnect
        </Button>
        <Button variant="outline" size="sm" onClick={() => setConfirming(true)} disabled={busy !== null} className="text-muted-foreground">
          <Unplug /> Disconnect
        </Button>
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {app.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Jarvis will stop reading and acting in this account, and workflows that post or send through it will stop at that step. You can connect it again any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void disconnect()}>{busy === "disconnect" ? "Disconnecting…" : "Disconnect"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </header>
  );
}

// ---- Stats ------------------------------------------------------------------------

const humanize = (key: string) => key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const isNumber = (v: string) => /^-?\d+(\.\d+)?$/.test(v.trim());
const formatNumber = (v: string) => new Intl.NumberFormat().format(Number(v));

function Stats({ data }: { data: AppPageData }) {
  const profile = data.snapshot?.profile ?? {};
  const numbers = Object.entries(profile).filter(([k, v]) => k !== "id" && isNumber(v));
  const tiles: { label: string; value: string }[] = [
    ...numbers.map(([k, v]) => ({ label: humanize(k), value: formatNumber(v) })),
    { label: "Used today", value: String(data.usesToday) },
    { label: "Actions · 30d", value: String(data.activity.length) },
    { label: "Workflows", value: String(data.workflows.length) },
  ].slice(0, 6);
  // Columns that divide the tiles evenly, so no row is left with an empty gap.
  const smColumns = tiles.length % 3 === 0 ? 3 : 2;
  const columns = { "--sm": smColumns, "--lg": tiles.length } as CSSProperties;
  // With an odd count in two columns, the last tile takes the whole row.
  const lastSpan = tiles.length % 2 === 1 ? cn("col-span-2 xl:col-span-1", smColumns === 3 && "sm:col-span-1") : "";
  return (
    <ul
      style={columns}
      className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border sm:[grid-template-columns:repeat(var(--sm),minmax(0,1fr))] xl:[grid-template-columns:repeat(var(--lg),minmax(0,1fr))]"
    >
      {tiles.map((t, i) => (
        <li key={t.label} className={cn("bg-surface-1 px-4 py-3.5", i === tiles.length - 1 && lastSpan)}>
          <p className="label-mono truncate text-[9.5px] text-subtle-foreground">{t.label}</p>
          <p className="mt-1 text-xl font-medium tabular-nums">{t.value}</p>
        </li>
      ))}
    </ul>
  );
}

// ---- Overview ---------------------------------------------------------------------

const PRIMARY = ["subject", "title", "name", "summary", "caption", "text"];
const HIDDEN = new Set(["id", "link", "image", "unread", "important", "preview", ...PRIMARY]);

function niceValue(key: string, value: string) {
  if (/^\d{4}-\d{2}-\d{2}/.test(value) && !Number.isNaN(Date.parse(value))) return formatRelative(value);
  if (/^\d{12,13}$/.test(value) && /date|time|at$/i.test(key)) return formatRelative(new Date(Number(value)).toISOString());
  return isNumber(value) ? formatNumber(value) : value;
}

function Overview({
  data,
  syncing,
  onAsk,
  assistantName,
}: {
  data: AppPageData;
  syncing: boolean;
  onAsk: (text: string, send?: boolean) => void;
  assistantName: string;
}) {
  const { app, snapshot } = data;
  if (syncing) {
    return (
      <Panel>
        <p className="flex items-center gap-2 p-6 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-signal" /> Reading your {app.name} account…
        </p>
      </Panel>
    );
  }
  if (!snapshot) {
    return (
      <Panel>
        <div className="grid gap-3 p-6">
          <p className="text-[13.5px]">
            {data.syncs
              ? `${assistantName} hasn’t read this account yet. Press “Sync now”, or ask below.`
              : `${assistantName} doesn’t keep a live summary of ${app.name}, but it can read and act there whenever you ask.`}
          </p>
          <div className="flex flex-wrap gap-2">
            {data.quick.slice(0, 3).map((q) => (
              <QuickChip key={q} text={q} onAsk={onAsk} />
            ))}
          </div>
        </div>
      </Panel>
    );
  }
  const sections = snapshot.sections.filter((s) => s.title !== "Account" && s.title !== "Profile");
  return (
    <div className="grid gap-4">
      <p className="flex items-start gap-2 rounded-xl border bg-surface-2/50 px-4 py-3 text-[13px]">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-signal" />
        <span>
          <span className="text-muted-foreground">{assistantName} knows: </span>
          {snapshot.summary || "Connected"}
        </span>
      </p>
      {sections.length === 0 && <Panel><p className="p-6 text-[13px] text-muted-foreground">Nothing new to show from {app.name} yet.</p></Panel>}
      {sections.map((section) => (
        <Section key={section.title} title={section.title} count={section.items.length}>
          {section.items.length === 0 ? (
            <p className="px-4 py-5 text-[13px] text-muted-foreground">Nothing here right now.</p>
          ) : section.items.some((i) => i.image) ? (
            <MediaGrid app={app.slug} items={section.items} />
          ) : (
            <ItemList app={app.slug} items={section.items} onAsk={onAsk} />
          )}
        </Section>
      ))}
    </div>
  );
}

function MediaGrid({ app, items }: { app: string; items: Record<string, string>[] }) {
  const preview = usePreview();
  return (
    <ul className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-3">
      {items.map((item, index) => (
        <li key={item.id ?? index}>
          <button
            type="button"
            onClick={() => item.id && preview.openApp({ type: "preview", app, kind: "post", id: item.id, url: item.link, title: item.caption?.slice(0, 80) || "Post" })}
            className="group block w-full overflow-hidden rounded-xl border bg-surface-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="relative block aspect-square overflow-hidden">
              {item.image ? (
                // Signed CDN images; a plain img avoids allow-listing remote hosts.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.image} alt={item.caption ?? ""} className="size-full object-cover transition-transform group-hover:scale-[1.03]" loading="lazy" />
              ) : (
                <span className="flex size-full items-center justify-center text-[12px] text-muted-foreground">{item.type ?? "Post"}</span>
              )}
              <span className="absolute inset-x-0 bottom-0 flex gap-3 bg-gradient-to-t from-black/70 to-transparent px-2.5 pt-6 pb-2 text-[12px] text-white">
                {item.likes !== undefined && (
                  <span className="inline-flex items-center gap-1">
                    <Heart className="size-3.5" /> {formatNumber(item.likes)}
                  </span>
                )}
                {item.comments !== undefined && (
                  <span className="inline-flex items-center gap-1">
                    <MessageCircle className="size-3.5" /> {formatNumber(item.comments)}
                  </span>
                )}
              </span>
            </span>
            <span className="block px-2.5 py-2">
              <span className="line-clamp-2 text-[12.5px] leading-snug">{item.caption || "No caption"}</span>
              {item.date && (
                <span className="mt-0.5 block text-[11px] text-subtle-foreground" suppressHydrationWarning>
                  {niceValue("date", item.date)}
                </span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function ItemList({ app, items, onAsk }: { app: string; items: Record<string, string>[]; onAsk: (text: string, send?: boolean) => void }) {
  const preview = usePreview();
  return (
    <ul className="divide-y">
      {items.map((item, index) => {
        const key = PRIMARY.find((k) => item[k]);
        const primary = key ? item[key] : "(untitled)";
        const meta = Object.entries(item).filter(([k, v]) => !HIDDEN.has(k) && v);
        const link = item.link && /^https?:\/\//.test(item.link) ? item.link : null;
        return (
          <li key={item.id ?? index} className="group flex items-start gap-3 px-4 py-3">
            <span className={cn("mt-2 size-1.5 shrink-0 rounded-full", item.unread ? "bg-signal" : "bg-transparent")} aria-label={item.unread ? "Unread" : undefined} />
            <div className="min-w-0 flex-1">
              <p className={cn("truncate text-[13.5px]", item.unread && "font-medium")}>
                {item.important && <span className="mr-1.5 text-warning" aria-label="Important">★</span>}
                {primary}
              </p>
              {meta.length > 0 && (
                <p className="mt-0.5 truncate text-[12px] text-muted-foreground" suppressHydrationWarning>
                  {meta.map(([k, v]) => niceValue(k, v)).join(" · ")}
                </p>
              )}
              {item.preview && <p className="mt-1 line-clamp-2 text-[12.5px] leading-snug text-subtle-foreground">{item.preview}</p>}
            </div>
            <div className="flex shrink-0 gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
              {link && (
                <IconButton label="Preview" onClick={() => preview.openApp({ type: "preview", app, kind: "link", url: link, title: primary })}>
                  <Eye />
                </IconButton>
              )}
              <IconButton label={`Ask Jarvis about “${primary}”`} onClick={() => onAsk(`About “${primary}”: `)}>
                <MessageSquareText />
              </IconButton>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ---- Activity ---------------------------------------------------------------------

function ActivityList({
  items,
  appName,
  assistantName,
  onAsk,
}: {
  items: AppActivityItem[];
  appName: string;
  assistantName: string;
  onAsk: (text: string, send?: boolean) => void;
}) {
  const preview = usePreview();
  if (!items.length) {
    return (
      <Panel>
        <div className="grid gap-3 p-6">
          <p className="text-[13.5px]">{assistantName} hasn’t done anything in {appName} in the last 30 days.</p>
          <div>
            <QuickChip text={`What can you do in ${appName}?`} onAsk={onAsk} send />
          </div>
        </div>
      </Panel>
    );
  }
  return (
    <Panel>
      <ol className="divide-y" aria-label={`${assistantName}’s activity in ${appName}`}>
        {items.map((item) => (
          <li key={item.id} className="flex items-start gap-3 px-4 py-3">
            <span className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border", item.status === "error" ? "border-destructive/40 text-destructive" : "border-success/40 text-success")}>
              {item.status === "error" ? <AlertCircle className="size-3.5" /> : <Check className="size-3.5" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px]">
                {item.title}
                {item.status === "error" && <span className="ml-1.5 text-[12px] text-destructive">failed</span>}
              </p>
              {item.detail && <p className="mt-0.5 line-clamp-2 text-[12px] text-muted-foreground">{item.detail}</p>}
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11.5px] text-subtle-foreground">
                <span suppressHydrationWarning>{formatRelative(item.at)}</span>
                <span>·</span>
                <Link href={item.source.href} className="inline-flex items-center gap-1 hover:text-foreground hover:underline">
                  {item.source.kind === "chat" ? (
                    <>
                      <MessageSquareText className="size-3" /> In a conversation
                    </>
                  ) : (
                    <>
                      <Workflow className="size-3" /> {item.source.title}
                    </>
                  )}
                </Link>
              </p>
            </div>
            {item.ref && (
              <button
                type="button"
                onClick={() => preview.openApp(item.ref as PreviewRef)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] text-signal outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Eye className="size-3" /> Preview
              </button>
            )}
          </li>
        ))}
      </ol>
    </Panel>
  );
}

// ---- Actions ----------------------------------------------------------------------

function Actions({ data, onAsk }: { data: AppPageData; onAsk: (text: string, send?: boolean) => void }) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data.actions;
    return data.actions.filter((a) => `${a.name} ${a.description} ${a.slug}`.toLowerCase().includes(q));
  }, [data.actions, query]);
  const shown = showAll || query ? filtered : filtered.slice(0, 24);

  return (
    <div className="grid gap-6">
      <section aria-labelledby="quick-actions" className="grid gap-3">
        <h2 id="quick-actions" className="text-sm font-medium">
          Quick actions
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {data.quick.map((q) => (
            <li key={q}>
              <button
                type="button"
                onClick={() => onAsk(q.replace(/…$/, " "), !q.endsWith("…"))}
                className="flex h-full w-full items-center gap-3 rounded-xl border bg-surface-1 px-4 py-3 text-left text-[13.5px] shadow-raised outline-none transition-all hover:-translate-y-0.5 hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-signal/10 text-signal">
                  <Zap className="size-4" />
                </span>
                <span className="min-w-0 flex-1">{q}</span>
                <ArrowRight className="size-4 shrink-0 text-subtle-foreground" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="all-actions" className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="all-actions" className="text-sm font-medium">
            Everything Jarvis can do in {data.app.name}
            <span className="ml-2 text-[12px] font-normal text-subtle-foreground">{data.actions.length} actions</span>
          </h2>
          <label className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-subtle-foreground" />
            <span className="sr-only">Search actions</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search actions"
              className="h-9 w-full rounded-full border bg-surface-1 pr-3 pl-8 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
        </div>
        {data.actions.length === 0 ? (
          <Panel>
            <p className="p-5 text-[13px] text-muted-foreground">Couldn’t load the list of actions right now. You can still ask for anything on the right.</p>
          </Panel>
        ) : (
          <Panel>
            <ul className="divide-y">
              {shown.map((action) => (
                <li key={action.slug}>
                  <button
                    type="button"
                    onClick={() => onAsk(`${action.name}: `)}
                    className="flex w-full items-start gap-3 px-4 py-3 text-left outline-none hover:bg-surface-2/60 focus-visible:bg-surface-2/60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px]">{action.name}</span>
                      {action.description && <span className="mt-0.5 line-clamp-2 block text-[12px] text-muted-foreground">{action.description}</span>}
                    </span>
                    <span
                      className={cn(
                        "label-mono mt-0.5 shrink-0 rounded-full border px-2 py-0.5 text-[9px]",
                        action.readOnly ? "text-subtle-foreground" : "border-signal/30 text-signal",
                      )}
                    >
                      {action.readOnly ? "Reads" : "Changes"}
                    </span>
                  </button>
                </li>
              ))}
              {shown.length === 0 && <li className="px-4 py-5 text-[13px] text-muted-foreground">No action matches “{query}”.</li>}
            </ul>
            {!showAll && !query && filtered.length > shown.length && (
              <button type="button" onClick={() => setShowAll(true)} className="w-full border-t px-4 py-2.5 text-[12.5px] text-signal hover:bg-surface-2/60">
                Show all {filtered.length} actions
              </button>
            )}
          </Panel>
        )}
      </section>
    </div>
  );
}

// ---- Workflows --------------------------------------------------------------------

function Workflows({ data }: { data: AppPageData }) {
  const { app } = data;
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm">
          <Link href="/workflows/builder">
            <Plus /> Build a workflow
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/workflows?tab=templates">
            <LayoutGrid /> All templates
          </Link>
        </Button>
      </div>

      <Section title={`Templates for ${app.name}`} count={data.templates.length}>
        {data.templates.length === 0 ? (
          <p className="px-4 py-5 text-[13px] text-muted-foreground">No templates use {app.name} yet. Build one and save it as a template.</p>
        ) : (
          <ul className="grid gap-3 p-3 sm:grid-cols-2">
            {data.templates.map((t) => (
              <li key={t.id}>
                <Link
                  href={`/workflows?tab=templates&use=${encodeURIComponent(t.id)}`}
                  className="flex h-full flex-col gap-3 rounded-xl border bg-surface-1 p-4 outline-none transition-all hover:-translate-y-0.5 hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <TemplateFlow steps={t.steps.map((s) => ({ ...s, instructions: "" }))} />
                  <span>
                    <span className="block text-[13.5px] leading-snug font-medium">
                      {t.name}
                      {t.custom && <span className="label-mono ml-2 text-[9px] text-signal">Yours</span>}
                    </span>
                    <span className="mt-1 line-clamp-2 block text-[12px] text-muted-foreground">{t.description}</span>
                  </span>
                  <span className="mt-auto inline-flex items-center gap-1 text-[12.5px] text-signal">
                    Use template <ArrowRight className="size-3.5" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Your workflows" count={data.workflows.length}>
        {data.workflows.length === 0 ? (
          <p className="px-4 py-5 text-[13px] text-muted-foreground">None of your workflows use {app.name} yet.</p>
        ) : (
          <ul className="divide-y">
            {data.workflows.map((w) => (
              <li key={w.id}>
                <Link href={`/workflows/${w.id}`} className="flex items-center gap-3 px-4 py-3 outline-none hover:bg-surface-2/60 focus-visible:bg-surface-2/60">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px]">{w.title}</span>
                    <span className="block text-[11.5px] text-subtle-foreground" suppressHydrationWarning>
                      {w.completedSteps}/{w.stepCount} steps · {formatRelative(w.updatedAt)}
                    </span>
                  </span>
                  <StatusPill meta={WORKFLOW_STATUS[w.status]} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Schedules" count={data.schedules.length}>
        {data.schedules.length === 0 ? (
          <p className="px-4 py-5 text-[13px] text-muted-foreground">Nothing scheduled for {app.name}. Open any workflow and press Schedule to run it later or on repeat.</p>
        ) : (
          <ul className="divide-y">
            {data.schedules.map((s) => (
              <li key={s.id}>
                <Link href="/workflows?tab=schedules" className="flex items-center gap-3 px-4 py-3 outline-none hover:bg-surface-2/60 focus-visible:bg-surface-2/60">
                  <CalendarClock className="size-4 shrink-0 text-signal" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px]">{s.name}</span>
                    <span className="block truncate text-[11.5px] text-subtle-foreground" suppressHydrationWarning>
                      {s.description}
                      {s.enabled && s.nextRunAt ? ` · next ${formatRelative(s.nextRunAt)}` : s.enabled ? "" : " · paused"}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

// ---- Not connected ----------------------------------------------------------------

function NotConnected({ data, assistantName }: { data: AppPageData; assistantName: string }) {
  const { app } = data;
  const [busy, setBusy] = useState(false);
  async function connect() {
    setBusy(true);
    try {
      window.location.assign(await api.connectIntegration(app.slug, "app"));
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto grid max-w-2xl gap-6 py-6">
      <div className="flex flex-col items-center gap-4 rounded-2xl border bg-surface-1 p-8 text-center shadow-raised">
        <AppLogo logo={app.logo} size="lg" />
        <div>
          <h1 className="text-xl font-medium tracking-tight">
            {app.status === "expired" ? `Reconnect ${app.name}` : `Connect ${app.name}`}
          </h1>
          <p className="mx-auto mt-1.5 max-w-md text-[13.5px] text-muted-foreground">
            {app.status === "expired"
              ? `${assistantName} lost access to ${app.name}. Sign in again to pick up where you left off.`
              : (app.description ?? `Let ${assistantName} read and act in your ${app.name} account.`)}{" "}
            You sign in with {app.name} directly; {assistantName} never sees your password.
          </p>
        </div>
        <Button onClick={() => void connect()} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <ArrowUpRight />} {app.status === "expired" ? "Reconnect" : "Connect"} {app.name}
        </Button>
      </div>
      <Section title={`Once connected, ask ${assistantName}`} count={data.quick.length}>
        <ul className="divide-y">
          {data.quick.map((q) => (
            <li key={q} className="flex items-center gap-3 px-4 py-2.5 text-[13px] text-muted-foreground">
              <Zap className="size-3.5 text-signal" /> {q}
            </li>
          ))}
        </ul>
      </Section>
      {data.templates.length > 0 && (
        <p className="text-center text-[12.5px] text-muted-foreground">
          {data.templates.length} workflow template{data.templates.length === 1 ? "" : "s"} use {app.name}.{" "}
          <Link href="/workflows?tab=templates" className="text-signal hover:underline">
            Browse templates
          </Link>
        </p>
      )}
    </div>
  );
}

// ---- Bits -------------------------------------------------------------------------

function Panel({ children }: { children: ReactNode }) {
  return <div className="overflow-hidden rounded-2xl border bg-surface-1 shadow-raised">{children}</div>;
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border bg-surface-1 shadow-raised">
      <h2 className="flex items-center gap-2 border-b px-4 py-3 text-[13px] font-medium">
        {title}
        {count !== undefined && <span className="label-mono text-[9.5px] text-subtle-foreground">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5"
    >
      {children}
    </button>
  );
}

function QuickChip({ text, onAsk, send }: { text: string; onAsk: (text: string, send?: boolean) => void; send?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => onAsk(text.replace(/…$/, " "), send ?? !text.endsWith("…"))}
      className="inline-flex items-center gap-1.5 rounded-full border bg-surface-1 px-3 py-1.5 text-[12.5px] outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Zap className="size-3 text-signal" /> {text}
    </button>
  );
}
