"use client";

import { ArrowRight, ArrowUpRight, Brain, Globe, Loader2, RefreshCw, Share2, ShieldCheck, Unplug } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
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
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/client-api";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { APP_GROUPS, type AppIntegration, type ConnectionStatus } from "@/types/api";

interface ConnectionsViewProps {
  configured: { browser: boolean; apps: boolean };
  enabled: { browser: boolean; apps: boolean; confirm: boolean };
  initialIntegrations: AppIntegration[];
  loadError: string | null;
  /** Set when the user returns from Composio's sign-in page. */
  returnedFrom: { app: string; failed: boolean } | null;
}

export function ConnectionsView({
  configured,
  enabled: initialEnabled,
  initialIntegrations,
  loadError,
  returnedFrom,
}: ConnectionsViewProps) {
  const router = useRouter();
  const [integrations, setIntegrations] = useState(initialIntegrations);
  const [enabled, setEnabled] = useState(initialEnabled);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<AppIntegration | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // What Jarvis currently knows about each connected app (background sync).
  const [knowledge, setKnowledge] = useState(new Map<string, Knowledge>());
  const loadKnowledge = useCallback(async () => {
    const apps = await api.accountContext().catch(() => null);
    if (apps) setKnowledge(new Map(apps.map((a) => [a.app, a])));
  }, []);
  const refreshKnowledge = useCallback(async () => {
    await api.refreshAccountContext().catch(() => undefined);
    await loadKnowledge();
  }, [loadKnowledge]);
  useEffect(() => {
    const first = window.setTimeout(() => void loadKnowledge(), 0);
    const timer = window.setInterval(() => void loadKnowledge(), 30_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [loadKnowledge]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      setIntegrations(await api.listIntegrations());
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setRefreshing(false);
    }
  }, []);

  // Coming back from the hosted sign-in: report the result, then clean the URL.
  useEffect(() => {
    if (!returnedFrom) return;
    if (returnedFrom.failed) {
      toast.error(`Connecting ${returnedFrom.app} didn’t complete. You can try again.`);
    } else {
      const name = initialIntegrations.find((i) => i.slug === returnedFrom.app)?.name ?? returnedFrom.app;
      const connected = initialIntegrations.some((i) => i.slug === returnedFrom.app && i.status === "connected");
      if (connected) toast.success(`${name} connected. Jarvis can use it now.`);
    }
    router.replace("/connections", { scroll: false });
  }, [returnedFrom, initialIntegrations, router]);

  async function toggle(key: "browser" | "apps" | "confirm", value: boolean) {
    setEnabled((e) => ({ ...e, [key]: value }));
    try {
      await api.updateSettings(
        key === "browser" ? { browserEnabled: value } : key === "apps" ? { appsEnabled: value } : { confirmActions: value },
      );
    } catch (error) {
      setEnabled((e) => ({ ...e, [key]: !value }));
      toast.error((error as Error).message);
    }
  }

  async function connect(app: AppIntegration) {
    setBusy(app.slug);
    try {
      window.location.assign(await api.connectIntegration(app.slug));
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(null);
    }
  }

  async function disconnect(app: AppIntegration) {
    if (!app.connectionId) return;
    setBusy(app.slug);
    try {
      await api.disconnectIntegration(app.connectionId);
      toast.success(`${app.name} disconnected`);
      await refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-10">
      <section aria-labelledby="capabilities" className="grid gap-3">
        <h2 id="capabilities" className="text-sm font-medium">Capabilities</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <CapabilityCard
            icon={Globe}
            title="Web browsing"
            provider="Browserbase"
            description="Jarvis searches the web and reads pages in a live cloud browser you can watch from the chat."
            configured={configured.browser}
            missing="BROWSERBASE_API_KEY and BROWSERBASE_PROJECT_ID"
            checked={enabled.browser}
            onChange={(v) => toggle("browser", v)}
          />
          <CapabilityCard
            icon={Share2}
            title="Connected apps"
            provider="Composio"
            description="Jarvis reads and analyses your email, files, docs and social accounts, and acts on them only after you confirm."
            configured={configured.apps}
            missing="COMPOSIO_API_KEY"
            checked={enabled.apps}
            onChange={(v) => toggle("apps", v)}
          />
        </div>
        {configured.apps && enabled.apps && (
          <div className="flex gap-4 rounded-xl border bg-surface-1 p-5">
            <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", enabled.confirm ? "bg-signal-dim text-signal" : "bg-warning/12 text-warning")}>
              <ShieldCheck className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="confirm-actions" className="text-[13.5px] font-medium">Ask before making changes</label>
                <Switch id="confirm-actions" checked={enabled.confirm} onCheckedChange={(v) => toggle("confirm", v)} />
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                Jarvis can always read and search your apps. With this on, it confirms with you before sending, posting,
                editing or deleting anything.
              </p>
              {!enabled.confirm && (
                <p role="alert" className="mt-2 text-[12px] leading-relaxed text-warning">
                  Jarvis will send, edit and delete on your behalf without asking. Content it reads, such as an email, could
                  try to trick it into an action you didn’t want.
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      {configured.apps && (
        <section aria-labelledby="apps" className="grid gap-3">
          <div className="flex items-center justify-between">
            <h2 id="apps" className="text-sm font-medium">Apps</h2>
            <Button variant="ghost" size="sm" onClick={refresh} disabled={refreshing} className="text-muted-foreground">
              <RefreshCw className={cn(refreshing && "animate-spin")} /> Refresh
            </Button>
          </div>
          {loadError ? (
            <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-[13px] text-destructive">
              {loadError}
            </p>
          ) : (
            <div className="grid gap-8">
              {APP_GROUPS.map((group) => {
                const apps = integrations.filter((app) => app.group === group);
                if (!apps.length) return null;
                return (
                  <div key={group} className="grid gap-3">
                    <h3 className="font-mono text-[10.5px] tracking-[0.12em] text-subtle-foreground uppercase">
                      {group}
                      <span className="ml-2 text-subtle-foreground/70">
                        {apps.filter((a) => a.status === "connected").length}/{apps.length} connected
                      </span>
                    </h3>
                    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {apps.map((app) => (
                        <li key={app.slug}>
                          <AppCard
                            app={app}
                            knowledge={knowledge.get(app.slug)}
                            onRefresh={refreshKnowledge}
                            busy={busy === app.slug}
                            disabled={!enabled.apps}
                            onConnect={() => connect(app)}
                            onDisconnect={() => setConfirming(app)}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <AlertDialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {confirming?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Jarvis will lose access to this account. You can reconnect at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => confirming && disconnect(confirming)}>
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function CapabilityCard({
  icon: Icon,
  title,
  provider,
  description,
  configured,
  missing,
  checked,
  onChange,
}: {
  icon: typeof Globe;
  title: string;
  provider: string;
  description: string;
  configured: boolean;
  missing: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const id = `capability-${title.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <div className="flex gap-4 rounded-xl border bg-surface-1 p-5">
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", configured && checked ? "bg-signal-dim text-signal" : "bg-surface-2 text-muted-foreground")}>
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={id} className="text-[13.5px] font-medium">
            {title}
            <span className="ml-2 font-mono text-[10.5px] font-normal tracking-wide text-subtle-foreground uppercase">{provider}</span>
          </label>
          {configured && <Switch id={id} checked={checked} onCheckedChange={onChange} />}
        </div>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{description}</p>
        {!configured && (
          <p className="mt-2 text-[12px] text-warning">
            Not configured. Set <code className="font-mono">{missing}</code> on the server.
          </p>
        )}
      </div>
    </div>
  );
}

const STATUS_COPY: Record<ConnectionStatus, string> = {
  connected: "Connected",
  pending: "Finishing sign-in",
  expired: "Needs reconnecting",
  disconnected: "Not connected",
};

type Knowledge = { summary: string; syncedAt: string; error: string | null };

function AppCard({
  app,
  knowledge,
  onRefresh,
  busy,
  disabled,
  onConnect,
  onDisconnect,
}: {
  app: AppIntegration;
  knowledge?: Knowledge;
  onRefresh: () => Promise<void>;
  busy: boolean;
  disabled: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
}) {
  const connected = app.status === "connected";
  const [refreshing, setRefreshing] = useState(false);
  return (
    <article className={cn("flex h-full flex-col gap-4 rounded-xl border bg-surface-1 p-5 transition-colors", connected && "border-signal/25")}>
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/95 p-1.5">
          {app.logo ? (
            // Logos come from Composio's CDN; a plain img avoids allow-listing remote hosts.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={app.logo} alt="" className="size-full object-contain" loading="lazy" />
          ) : (
            <Share2 className="size-4 text-black/60" />
          )}
        </span>
        <div className="min-w-0">
          <h3 className="truncate text-[14px] font-medium">{app.name}</h3>
          <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
            <span
              className={cn(
                "size-1.5 rounded-full",
                connected ? "bg-success" : app.status === "expired" ? "bg-warning" : app.status === "pending" ? "bg-signal" : "bg-subtle-foreground",
              )}
            />
            {STATUS_COPY[app.status]}
            {connected && app.connectedAt && (
              <span className="text-subtle-foreground" suppressHydrationWarning>· {formatRelative(app.connectedAt)}</span>
            )}
          </p>
        </div>
      </header>
      {app.description && <p className="line-clamp-2 text-[12.5px] leading-relaxed text-muted-foreground">{app.description}</p>}
      {connected && (
        <div className="grid gap-1 rounded-lg border bg-surface-2/50 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[11px] text-subtle-foreground">
            <Brain className="size-3.5 text-signal" />
            <span className="label-mono text-[9.5px]">Jarvis knows</span>
            {knowledge && (
              <span className="ml-auto" suppressHydrationWarning>
                synced {formatRelative(knowledge.syncedAt)}
              </span>
            )}
          </p>
          <p className="text-[12.5px] leading-snug">{knowledge ? knowledge.summary || "Connected" : "Reading this account…"}</p>
          {knowledge?.error && <p className="line-clamp-2 text-[11.5px] text-warning">Some of it couldn’t refresh: {knowledge.error}</p>}
          <button
            type="button"
            onClick={async () => {
              setRefreshing(true);
              await onRefresh();
              setRefreshing(false);
            }}
            disabled={refreshing}
            className="mt-0.5 flex w-fit items-center gap-1 text-[11.5px] text-signal outline-none hover:underline focus-visible:underline disabled:opacity-60"
          >
            <RefreshCw className={cn("size-3", refreshing && "animate-spin")} /> {refreshing ? "Refreshing…" : "Refresh now"}
          </button>
        </div>
      )}
      <div className="mt-auto flex gap-2">
        {connected ? (
          <>
            <Button asChild size="sm">
              <Link href={`/apps/${app.slug}`}>
                Open <ArrowRight />
              </Link>
            </Button>
            <Button variant="outline" size="sm" onClick={onDisconnect} disabled={busy} className="text-muted-foreground">
              {busy ? <Loader2 className="animate-spin" /> : <Unplug />} Disconnect
            </Button>
          </>
        ) : (
          <Button size="sm" onClick={onConnect} disabled={busy || disabled}>
            {busy ? <Loader2 className="animate-spin" /> : <ArrowUpRight />}
            {app.status === "expired" ? "Reconnect" : "Connect"}
          </Button>
        )}
      </div>
    </article>
  );
}
