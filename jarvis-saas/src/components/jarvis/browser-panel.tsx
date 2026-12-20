"use client";

import { Globe, Hand, Lock, Maximize2, Minimize2, Minus, X } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { BrowserView } from "@/types/api";

interface BrowserPanelProps {
  view: BrowserView;
  /** True while Jarvis is actively using a tool, to show a working indicator. */
  busy: boolean;
  onClose: () => void;
  className?: string;
}

/**
 * Live view of the user's Browserbase session, so they can watch Jarvis
 * research. View-only by default; "Take control" lets the user interact.
 */
export function BrowserPanel({ view, busy, onClose, className }: BrowserPanelProps) {
  const [minimized, setMinimized] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [interactive, setInteractive] = useState(false);
  const host = view.pageUrl ? safeHost(view.pageUrl) : null;

  return (
    <motion.section
      layout
      initial={{ opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 16, scale: 0.98 }}
      transition={{ duration: 0.25, ease: [0.32, 0.72, 0, 1] }}
      aria-label="Jarvis's browser"
      className={cn(
        "z-30 flex flex-col overflow-hidden rounded-xl border border-border-strong bg-surface-1 shadow-float",
        expanded
          ? "fixed inset-3 md:inset-8"
          : minimized
            ? "w-72"
            : "w-[min(100%-2rem,34rem)]",
        className,
      )}
    >
      <header className="flex h-10 shrink-0 items-center gap-2 border-b bg-surface-2/60 pr-1 pl-3">
        <span className="relative flex size-2 shrink-0">
          {busy && <span className="absolute inset-0 animate-ping rounded-full bg-signal opacity-60" />}
          <span className={cn("relative size-2 rounded-full", busy ? "bg-signal" : "bg-success")} />
        </span>
        <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md bg-background/60 px-2 py-1 font-mono text-[11px] text-muted-foreground">
          {view.pageUrl?.startsWith("https:") ? <Lock className="size-3 shrink-0" /> : <Globe className="size-3 shrink-0" />}
          <span className="truncate" title={view.pageUrl ?? undefined}>
            {host ?? "Starting browser…"}
          </span>
        </div>
        {!minimized && (
          <PanelButton
            label={interactive ? "Return control to Jarvis" : "Take control"}
            onClick={() => setInteractive((v) => !v)}
            active={interactive}
          >
            <Hand />
          </PanelButton>
        )}
        <PanelButton label={minimized ? "Show browser" : "Minimize"} onClick={() => { setMinimized((v) => !v); setExpanded(false); }}>
          <Minus />
        </PanelButton>
        <PanelButton label={expanded ? "Exit full screen" : "Full screen"} onClick={() => { setExpanded((v) => !v); setMinimized(false); }}>
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </PanelButton>
        <PanelButton label="Close browser" onClick={onClose}>
          <X />
        </PanelButton>
      </header>

      {!minimized && (
        <div className={cn("relative bg-black", expanded ? "flex-1" : "aspect-[16/10]")}>
          <iframe
            key={view.sessionId}
            src={view.liveUrl}
            title="Live browser"
            sandbox="allow-same-origin allow-scripts"
            allow="clipboard-read; clipboard-write"
            className={cn("absolute inset-0 size-full border-0", !interactive && "pointer-events-none")}
          />
          {interactive && (
            <p className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1 text-[11px] text-white/80">
              You’re in control
            </p>
          )}
        </div>
      )}
    </motion.section>
  );
}

function PanelButton({
  label,
  onClick,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          aria-pressed={active}
          className={cn(
            "flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors [&_svg]:size-3.5",
            "hover:bg-surface-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            active && "bg-signal-dim text-signal",
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function safeHost(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, "") + (parsed.pathname === "/" ? "" : parsed.pathname);
  } catch {
    return url;
  }
}
