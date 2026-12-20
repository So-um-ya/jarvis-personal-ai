"use client";

import { AudioLines, Brain, FolderOpen, Globe, MessageSquareText, Send, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { Orb } from "@/components/jarvis/orb";
import { cn } from "@/lib/utils";

type App = { slug: string; name: string; logo: string | null };

const CORE: { label: string; icon: LucideIcon; angle: number }[] = [
  { label: "Voice", icon: AudioLines, angle: -90 },
  { label: "Chat", icon: MessageSquareText, angle: -18 },
  { label: "Files", icon: FolderOpen, angle: 54 },
  { label: "Memory", icon: Brain, angle: 126 },
  { label: "Web", icon: Globe, angle: 198 },
];

// Rounded, so the server and the browser render identical positions.
const round = (n: number) => Math.round(n * 100) / 100;
const point = (angle: number, radius: number) => ({
  x: round(50 + radius * Math.cos((angle * Math.PI) / 180)),
  y: round(50 + radius * Math.sin((angle * Math.PI) / 180)),
});

/** The hero's live picture of Jarvis: the orb, its abilities and the user's apps, with data flowing between them. */
export function HeroCanvas({ apps }: { apps: App[] }) {
  const outer = apps.slice(0, 10).map((app, i, list) => ({ app, ...point(-72 + (360 / list.length) * i, 43) }));
  const core = CORE.map((c) => ({ ...c, ...point(c.angle, 27) }));

  return (
    <div data-theme="dark" className="bg-dots relative aspect-square w-full overflow-hidden rounded-[1.75rem] border shadow-float sm:aspect-[6/5]">
      <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,color-mix(in_srgb,var(--signal)_16%,transparent),transparent_60%)]" />

      {/* Connectors */}
      <svg className="absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        {outer.map(({ app, x, y }, i) => (
          <line key={app.slug} x1="50" y1="50" x2={x} y2={y} stroke="var(--border-strong)" strokeWidth="0.25" className={cn(i % 3 === 0 && "animate-flow")} vectorEffect="non-scaling-stroke" />
        ))}
        {core.map(({ label, x, y }) => (
          <line key={label} x1="50" y1="50" x2={x} y2={y} stroke="var(--success)" strokeWidth="1.5" className="animate-flow" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>

      {/* Apps */}
      {outer.map(({ app, x, y }, i) => (
        <motion.span
          key={app.slug}
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.4 + i * 0.05, duration: 0.35 }}
          className="absolute flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center overflow-hidden rounded-full border bg-white p-1.5 shadow-raised sm:size-11 sm:p-2"
          style={{ left: `${x}%`, top: `${y}%` }}
          title={app.name}
        >
          {app.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={app.logo} alt={app.name} className="size-full object-contain" />
          ) : (
            <span className="text-[11px] font-semibold text-neutral-700">{app.name.slice(0, 2)}</span>
          )}
        </motion.span>
      ))}

      {/* Core abilities */}
      {core.map(({ label, icon: Icon, x, y }, i) => (
        <motion.span
          key={label}
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.2 + i * 0.06, duration: 0.35 }}
          className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1"
          style={{ left: `${x}%`, top: `${y}%` }}
        >
          <span className="flex size-10 items-center justify-center rounded-full border-2 border-success/70 bg-surface-1 text-foreground shadow-[0_0_18px_color-mix(in_srgb,var(--success)_35%,transparent)] sm:size-12">
            <Icon className="size-4 sm:size-5" />
          </span>
          <span className="label-mono text-[9px] text-muted-foreground sm:text-[10px]">{label}</span>
        </motion.span>
      ))}

      {/* Jarvis */}
      <div className="absolute top-1/2 left-1/2 size-[34%] -translate-x-1/2 -translate-y-1/2">
        <Orb status="speaking" className="pointer-events-none size-full" />
      </div>

      {/* What's happening */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.9, duration: 0.4 }}
        className="absolute top-4 left-4 hidden max-w-[15rem] rounded-2xl border bg-surface-1/90 px-3.5 py-2.5 text-[12px] leading-snug shadow-raised backdrop-blur sm:block"
      >
        <span className="label-mono mb-1 block text-[9px] text-subtle-foreground">You said</span>
        “Make an Instagram post from my beach photo and post it tonight.”
      </motion.div>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 1.2, duration: 0.4 }}
        className="absolute right-4 bottom-4 left-4 flex items-center gap-3 rounded-2xl border bg-surface-1/90 px-3.5 py-3 shadow-raised backdrop-blur sm:left-auto sm:w-[17rem]"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border-2 border-warning/70 text-warning">
          <Send className="size-4" />
        </span>
        <span className="grid min-w-0 gap-0.5">
          <span className="truncate text-[12.5px] font-medium">Post to Instagram</span>
          <span className="flex items-center gap-1.5 text-[11px] text-warning">
            <span className="size-1.5 animate-pulse rounded-full bg-warning" /> Waiting for your approval
          </span>
        </span>
      </motion.div>
    </div>
  );
}
