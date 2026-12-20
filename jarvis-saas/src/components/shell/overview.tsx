"use client";

import {
  ArrowRight,
  AudioLines,
  Globe,
  LayoutDashboard,
  Loader2,
  Maximize2,
  MessageSquareText,
  Minus,
  Network,
  Plug,
  Workflow,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Orb } from "@/components/jarvis/orb";
import { AGENT_META } from "@/components/workflows/workflow-meta";
import { api } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import type { AppIntegration, OverviewResponse } from "@/types/api";
import { Logo } from "./logo";

/**
 * The full-screen overview shown once after each sign-in: Jarvis, its
 * agents and every connected app, with live state. Minimise keeps a pill to
 * bring it back; close returns to the app. The dashboard can reopen it.
 */

const OPEN_EVENT = "jarvis:open-overview";

/** Opens the overview from anywhere (e.g. the dashboard's Overview button). */
export function openOverview() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

type View = "closed" | "open" | "minimized";
const MINIMIZED_KEY = "jarvis-overview-minimized";

export function OverviewLauncher({
  userId,
  signedInAt,
  userName,
  assistantName,
}: {
  userId: string;
  signedInAt: string | null;
  userName: string | null;
  assistantName: string;
}) {
  const [view, setView] = useState<View>("closed");
  const pathname = usePathname();
  // Saving the minimised state waits until it has been restored on load.
  const restored = useRef(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        // Once per sign-in: remember which sign-in this browser has shown it for.
        const key = `jarvis-overview:${userId}`;
        if (signedInAt && window.localStorage.getItem(key) !== signedInAt) {
          window.localStorage.setItem(key, signedInAt);
          setView("open");
        } else if (window.sessionStorage.getItem(MINIMIZED_KEY) === userId) {
          // A minimised overview stays minimised across reloads in this tab.
          setView("minimized");
        }
      } catch {
        // Storage unavailable: don't show it on every page load.
      }
      restored.current = true;
    }, 0);
    const open = () => setView("open");
    window.addEventListener(OPEN_EVENT, open);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(OPEN_EVENT, open);
    };
  }, [userId, signedInAt]);

  useEffect(() => {
    if (!restored.current) return;
    try {
      if (view === "minimized") window.sessionStorage.setItem(MINIMIZED_KEY, userId);
      else window.sessionStorage.removeItem(MINIMIZED_KEY);
    } catch {
      // Not remembered; it simply won't come back after a reload.
    }
  }, [view, userId]);

  return (
    <>
      <AnimatePresence>
        {view === "open" && (
          <OverviewScreen
            key="overview"
            userName={userName}
            assistantName={assistantName}
            onMinimize={() => setView("minimized")}
            onClose={() => setView("closed")}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {view === "minimized" && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className={cn(
              // Bottom-left of the content area, clear of composers and page actions.
              "fixed bottom-4 left-4 z-[65] flex items-center gap-1 rounded-full border bg-surface-1 p-1 shadow-float md:left-[17rem]",
              // The builder's assistant dock uses that corner.
              pathname.startsWith("/workflows/builder") && "bottom-[5.25rem]",
            )}
          >
            <button
              type="button"
              onClick={() => setView("open")}
              className="flex items-center gap-2 rounded-full py-1 pr-3 pl-1 text-[12.5px] font-medium outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Restore the overview"
            >
              <span data-theme="dark" className="size-7 overflow-hidden rounded-full bg-[#141414]">
                <Orb status="idle" className="pointer-events-none size-full" />
              </span>
              Jarvis overview
              <Maximize2 className="size-3.5 text-muted-foreground" />
            </button>
            <button
              type="button"
              onClick={() => setView("closed")}
              aria-label="Close the overview"
              className="rounded-full p-1.5 text-muted-foreground outline-none hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function greeting() {
  const hour = new Date().getHours();
  return hour < 5 ? "Good evening" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

function OverviewScreen({
  userName,
  assistantName,
  onMinimize,
  onClose,
}: {
  userName: string | null;
  assistantName: string;
  onMinimize: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [hello] = useState(greeting);
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [apps, setApps] = useState<AppIntegration[] | null>(null);
  const [appsError, setAppsError] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    api.getOverview().then(setData).catch(() => undefined);
    api
      .listIntegrations()
      .then(setApps)
      .catch(() => {
        setApps([]);
        setAppsError(true);
      });
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const connected = (apps ?? []).filter((a) => a.status === "connected");
  const others = (apps ?? []).filter((a) => a.status !== "connected");
  const working = data?.agents.filter((a) => a.working.length).length ?? 0;

  /** Navigate and close the overview. */
  const go = (href: string) => {
    onClose();
    if (href !== pathname) router.push(href);
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Jarvis overview"
      data-theme="dark"
      initial={{ opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.985 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className="bg-dots fixed inset-0 z-[70] flex flex-col text-foreground"
    >
      <header className="flex h-14 shrink-0 items-center gap-3 border-b bg-background/70 px-4 backdrop-blur-md sm:px-6">
        <Logo name={assistantName} />
        <span className="label-mono hidden rounded-full border px-2.5 py-1 text-[10px] text-muted-foreground sm:inline">Overview</span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={onMinimize}
          className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] text-muted-foreground outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Minus className="size-4" /> <span className="hidden sm:inline">Minimise</span>
        </button>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close the overview"
          className="flex size-9 items-center justify-center rounded-full border text-muted-foreground outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" />
        </button>
      </header>

      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-8 sm:px-6 sm:py-10">
          {/* Jarvis */}
          <section className="grid justify-items-center gap-4 text-center" aria-label={assistantName}>
            <motion.button
              type="button"
              onClick={() => go("/chat")}
              aria-label={`Talk to ${assistantName}`}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5, ease: "easeOut" }}
              className="group relative size-52 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-60"
            >
              <span className="absolute inset-6 rounded-full bg-signal/20 blur-3xl transition-opacity group-hover:opacity-80" aria-hidden />
              <Orb status="idle" className="pointer-events-none relative size-full transition-transform duration-300 group-hover:scale-[1.04]" />
            </motion.button>
            <div>
              <h1 className="text-2xl font-medium tracking-tight sm:text-3xl">
                {hello}
                {userName ? `, ${userName}` : ""}.
              </h1>
              <p className="mt-1.5 text-[14px] text-muted-foreground">
                {assistantName} and {data ? data.agents.filter((a) => a.available).length : "…"} agents are ready
                {working ? `, ${working} working right now` : ""}.
              </p>
            </div>
            <ul className="flex flex-wrap justify-center gap-2" aria-label="Status">
              <Chip icon={AudioLines} on label="Voice & chat" />
              <Chip icon={Globe} on={data?.assistant.webEnabled} label={data?.assistant.webEnabled ? "Web browsing on" : "Web browsing off"} loading={!data} />
              <Chip icon={Plug} on={connected.length > 0} label={apps ? `${connected.length} app${connected.length === 1 ? "" : "s"} connected` : "Apps"} loading={!apps} />
              <Chip icon={Workflow} on={(data?.workflows.running ?? 0) > 0} label={data ? `${data.workflows.running} workflow${data.workflows.running === 1 ? "" : "s"} running` : "Workflows"} loading={!data} />
              {(data?.workflows.needsYou ?? 0) > 0 && (
                <li>
                  <button
                    type="button"
                    onClick={() => go("/workflows")}
                    className="label-mono flex h-8 items-center gap-1.5 rounded-full border border-warning/40 bg-warning/10 px-3 text-[10.5px] text-warning outline-none hover:bg-warning/15 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="size-1.5 animate-pulse rounded-full bg-warning" /> {data!.workflows.needsYou} need{data!.workflows.needsYou === 1 ? "s" : ""} you
                  </button>
                </li>
              )}
            </ul>
            <div className="mt-1 flex flex-wrap justify-center gap-2">
              <Action icon={MessageSquareText} label={`Talk to ${assistantName}`} primary onClick={() => go("/chat")} />
              <Action icon={Network} label="Neural network" onClick={() => go("/network")} />
              <Action icon={Workflow} label="Build a workflow" onClick={() => go("/workflows/builder")} />
              <Action icon={LayoutDashboard} label="Go to dashboard" onClick={() => go("/dashboard")} />
            </div>
          </section>

          {/* Agents */}
          <section aria-labelledby="overview-agents" className="grid gap-3">
            <SectionTitle id="overview-agents" title="Agents" detail={data ? `${data.agents.filter((a) => a.available).length} of ${data.agents.length} available` : undefined} />
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {(data?.agents ?? Array.from({ length: 5 }, () => null)).map((agent, index) => (
                <motion.li
                  key={agent?.kind ?? index}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.05 * index, duration: 0.25 }}
                >
                  {agent ? <AgentCard agent={agent} /> : <div className="h-44 animate-pulse rounded-2xl border bg-surface-1/60" />}
                </motion.li>
              ))}
            </ul>
          </section>

          {/* Apps */}
          <section aria-labelledby="overview-apps" className="grid gap-3">
            <SectionTitle
              id="overview-apps"
              title="Connected apps"
              detail={apps && !appsError ? `${connected.length} of ${apps.length} connected` : undefined}
              action={
                <button type="button" onClick={() => go("/connections")} className="inline-flex items-center gap-1 text-[12.5px] text-signal outline-none hover:underline focus-visible:underline">
                  Manage <ArrowRight className="size-3.5" />
                </button>
              }
            />
            {apps === null ? (
              <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                {Array.from({ length: 6 }, (_, i) => (
                  <li key={i} className="h-24 animate-pulse rounded-2xl border bg-surface-1/60" />
                ))}
              </ul>
            ) : appsError || apps.length === 0 ? (
              <p className="rounded-2xl border border-dashed p-6 text-center text-[13px] text-muted-foreground">
                Apps aren’t available on this server yet.
              </p>
            ) : (
              <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                {[...connected, ...others].map((app, index) => (
                  <motion.li key={app.slug} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.03 * index, duration: 0.22 }}>
                    <AppTile app={app} onOpen={() => go(`/apps/${app.slug}`)} />
                  </motion.li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </motion.div>
  );
}

function SectionTitle({ id, title, detail, action }: { id: string; title: string; detail?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="flex items-baseline gap-2.5">
        <h2 id={id} className="text-[15px] font-medium">
          {title}
        </h2>
        {detail && <span className="label-mono text-[10px] text-subtle-foreground">{detail}</span>}
      </div>
      {action}
    </div>
  );
}

function Chip({ icon: Icon, label, on, loading }: { icon: typeof Globe; label: string; on?: boolean; loading?: boolean }) {
  return (
    <li className={cn("label-mono flex h-8 items-center gap-1.5 rounded-full border bg-surface-1/70 px-3 text-[10.5px]", on ? "text-foreground" : "text-muted-foreground")}>
      {loading ? <Loader2 className="size-3 animate-spin" /> : <span className={cn("size-1.5 rounded-full", on ? "bg-success" : "bg-border-strong")} />}
      <Icon className="size-3.5" /> {label}
    </li>
  );
}

function Action({ icon: Icon, label, primary, onClick }: { icon: typeof Globe; label: string; primary?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-10 items-center gap-2 rounded-full px-4 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        primary ? "bg-primary text-primary-foreground hover:bg-primary/85" : "border bg-surface-1 hover:bg-surface-2",
      )}
    >
      <Icon className="size-4" /> {label}
    </button>
  );
}

function AgentCard({ agent }: { agent: OverviewResponse["agents"][number] }) {
  const Icon = AGENT_META[agent.kind].icon;
  const busy = agent.working.length > 0;
  return (
    <article
      className={cn(
        "flex h-full flex-col gap-3 rounded-2xl border bg-surface-1 p-4 shadow-raised",
        busy && "border-signal/50 shadow-[0_0_0_4px_color-mix(in_srgb,var(--signal)_12%,transparent)]",
        !agent.available && "opacity-70",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={cn("relative flex size-10 items-center justify-center rounded-xl border-2 bg-surface-2", busy ? "border-signal text-signal" : agent.kind === "publisher" ? "border-signal/40 text-signal" : "border-border-strong")}>
          <Icon className="size-[18px]" />
          {busy && <span className="absolute inset-0 animate-ping rounded-xl border-2 border-signal/40" />}
        </span>
        <span className="label-mono text-[9.5px] text-subtle-foreground">{agent.done} done</span>
      </div>
      <div className="grid gap-1">
        <h3 className="text-[14px] font-medium">{agent.label}</h3>
        <p className="line-clamp-3 text-[12px] leading-relaxed text-muted-foreground">{agent.role}</p>
      </div>
      <p className={cn("mt-auto flex items-start gap-1.5 text-[11.5px]", busy ? "text-signal" : agent.available ? "text-success" : "text-muted-foreground")}>
        <span className={cn("mt-1 size-1.5 shrink-0 rounded-full", busy ? "animate-pulse bg-signal" : agent.available ? "bg-success" : "bg-border-strong")} />
        <span className="line-clamp-2">{busy ? `Working: ${agent.working[0]}` : agent.available ? "Ready" : agent.reason}</span>
      </p>
    </article>
  );
}

function AppTile({ app, onOpen }: { app: AppIntegration; onOpen: () => void }) {
  const on = app.status === "connected";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={on ? `Open ${app.name}` : `Connect ${app.name}`}
      className={cn(
        "flex h-full w-full flex-col items-start gap-2.5 rounded-2xl border bg-surface-1 p-3.5 text-left outline-none transition-all hover:-translate-y-0.5 hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring",
        on ? "shadow-raised" : "opacity-60 hover:opacity-100",
      )}
    >
      <span className="flex size-9 items-center justify-center overflow-hidden rounded-lg bg-white p-1.5">
        {app.logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={app.logo} alt="" className="size-full object-contain" loading="lazy" />
        ) : (
          <span className="text-[13px] font-semibold text-neutral-700">{app.name.charAt(0)}</span>
        )}
      </span>
      <span className="grid min-w-0 gap-0.5">
        <span className="truncate text-[13px] font-medium">{app.name}</span>
        {on ? (
          <span className="flex items-center gap-1.5 text-[11.5px] text-success">
            <span className="size-1.5 rounded-full bg-success" /> Connected
          </span>
        ) : (
          <span className="text-[11.5px] text-signal">Connect</span>
        )}
      </span>
    </button>
  );
}
