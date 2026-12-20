"use client";

import { AudioLines, Bot, Brain, FolderOpen, Globe, MessageSquareText, Share2 } from "lucide-react";
import { AGENT_META } from "@/components/workflows/workflow-meta";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ActivityEvent, NetworkNode } from "@/types/api";

/**
 * Jarvis at the centre of a spider-web network of its capabilities and apps.
 * Thread styles reflect real state (connected / available / off) and bright
 * pulses travel along a thread only when real activity arrives for that node.
 */

type RGB = readonly [number, number, number];

/** Colours come from the theme tokens so the canvas matches the palette. */
interface Palette {
  signal: RGB; // pulses, working agents
  link: RGB; // live connections (n8n-style green)
  muted: RGB; // web structure, idle threads
  warn: RGB; // failed actions
}

const FALLBACK: Palette = { signal: [238, 136, 168], link: [76, 203, 124], muted: [140, 140, 140], warn: [227, 169, 59] };

function toRgb(value: string, fallback: RGB): RGB {
  const probe = document.createElement("canvas").getContext("2d");
  if (!probe || !value.trim()) return fallback;
  probe.fillStyle = "#000";
  probe.fillStyle = value.trim();
  const normalized = probe.fillStyle;
  const hex = normalized.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgb = normalized.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : fallback;
}

function readPalette(el: HTMLElement): Palette {
  const css = getComputedStyle(el);
  return {
    signal: toRgb(css.getPropertyValue("--signal"), FALLBACK.signal),
    link: toRgb(css.getPropertyValue("--success"), FALLBACK.link),
    muted: toRgb(css.getPropertyValue("--muted-foreground"), FALLBACK.muted),
    warn: toRgb(css.getPropertyValue("--warning"), FALLBACK.warn),
  };
}
const rgba = ([r, g, b]: RGB, a: number) => `rgba(${r},${g},${b},${a})`;

const SPOKES = 32;
const PULSE_MS = 950;
const RIPPLE_MS = 800;

const ICONS = {
  voice: AudioLines,
  text: MessageSquareText,
  memory: Brain,
  files: FolderOpen,
  browser: Globe,
  app: Share2,
  agent: Bot,
} as const;

/** What each agent works through, for drawing its links. */
const AGENT_LINKS: Record<string, (nodes: NetworkNode[]) => string[]> = {
  "agent:image": () => ["files"],
  "agent:copywriter": () => ["files", "text"],
  "agent:research": () => ["browser"],
  "agent:publisher": (nodes) => nodes.filter((n) => n.ring === "app" && n.status === "active").map((n) => n.id),
  "agent:assistant": (nodes) => ["files", "browser", ...nodes.filter((n) => n.ring === "app" && n.status === "active").map((n) => n.id)],
};

interface Pulse {
  node: string;
  start: number;
  error: boolean;
}

interface Ripple {
  x: number;
  y: number;
  start: number;
  error: boolean;
}

interface Layout {
  w: number;
  h: number;
  cx: number;
  cy: number;
  sx: number;
  rCore: number;
  rAgent: number;
  rApp: number;
  rWeb: number;
}

function computeLayout(w: number, h: number): Layout {
  const R = Math.min(w / 2, h / 2) - 8;
  // Stretch into an ellipse on wide screens so labels have room.
  const sx = Math.min(1.5, Math.max(1, (w / h) * 0.9));
  return { w, h, cx: w / 2, cy: h / 2, sx, rCore: R * 0.5, rAgent: R * 0.68, rApp: R * 0.86, rWeb: R * 1.02 };
}

export function NeuralWeb({
  nodes,
  activity,
  center,
  className,
}: {
  nodes: NetworkNode[];
  /** Real activity, newest first; each new id triggers one pulse. */
  activity: ActivityEvent[];
  center: ReactNode;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nodeEls = useRef(new Map<string, HTMLElement>());
  const nodesRef = useRef(nodes);
  const pulses = useRef<Pulse[]>([]);
  const seen = useRef(new Set(activity.map((a) => a.id)));
  const [layout, setLayout] = useState<Layout | null>(null);

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  // New real activity → a pulse along that node's thread.
  useEffect(() => {
    const now = performance.now();
    for (const event of activity) {
      if (seen.current.has(event.id)) continue;
      seen.current.add(event.id);
      pulses.current.push({ node: event.node, start: now, error: event.status === "error" });
    }
  }, [activity]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!container || !canvas || !ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let P = readPalette(container);
    const themeObserver = new MutationObserver(() => {
      P = readPalette(container);
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    let L = computeLayout(1, 1);
    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      L = computeLayout(rect.width, rect.height);
      setLayout(L);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const onPointer = (event: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      pointer.tx = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      pointer.ty = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    window.addEventListener("pointermove", onPointer);

    const ripples: Ripple[] = [];
    const start = performance.now();
    let frame = 0;

    /** Current position of a node: its ring slot, a slow float and parallax depth. */
    const positionOf = (node: NetworkNode, index: number, count: number, t: number) => {
      const ring = node.ring === "core";
      const step = (Math.PI * 2) / Math.max(count, 1);
      const offset = node.ring === "core" ? 0 : node.ring === "agent" ? step / 4 + 0.35 : step / 2;
      const angle = -Math.PI / 2 + index * step + offset;
      const radius = node.ring === "core" ? L.rCore : node.ring === "agent" ? L.rAgent : L.rApp;
      const float = reduceMotion ? 0 : Math.sin(t * 0.7 + index * 1.9 + (ring ? 0 : 1)) * (ring ? 3 : 5);
      const depth = ring ? 8 : 16;
      return {
        x: L.cx + Math.cos(angle) * radius * L.sx + pointer.x * depth,
        y: L.cy + Math.sin(angle) * radius + float + pointer.y * depth,
        angle,
      };
    };

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const t = (now - start) / 1000;
      pointer.x += (pointer.tx - pointer.x) * 0.05;
      pointer.y += (pointer.ty - pointer.y) * 0.05;
      const all = nodesRef.current;
      const core = all.filter((n) => n.ring === "core");
      const agents = all.filter((n) => n.ring === "agent");
      const apps = all.filter((n) => n.ring === "app");
      const pos = new Map<string, { x: number; y: number; angle: number; node: NetworkNode }>();
      core.forEach((n, i) => pos.set(n.id, { ...positionOf(n, i, core.length, t), node: n }));
      // Agents sit halfway between two inner-ring nodes so they never overlap
      // them, spread around the web (gaps 0, 2, 4, 1, 3, …).
      const gaps = Math.max(core.length, 1);
      const order = Array.from({ length: gaps }, (_, k) => (k * 2) % gaps);
      agents.forEach((n, i) => {
        const slot = order[i % gaps] + Math.floor(i / gaps) * 0.5;
        const angle = -Math.PI / 2 + ((slot + 0.5) * Math.PI * 2) / gaps;
        const float = reduceMotion ? 0 : Math.sin(t * 0.9 + i * 2.3) * 4;
        pos.set(n.id, {
          x: L.cx + Math.cos(angle) * L.rAgent * L.sx + pointer.x * 12,
          y: L.cy + Math.sin(angle) * L.rAgent + float + pointer.y * 12,
          angle,
          node: n,
        });
      });
      apps.forEach((n, i) => pos.set(n.id, { ...positionOf(n, i, apps.length, t), node: n }));

      // Move the DOM nodes with the drawing.
      for (const [id, p] of pos) {
        const el = nodeEls.current.get(id);
        if (el) el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
      }

      ctx.clearRect(0, 0, L.w, L.h);
      const cx = L.cx + pointer.x * 3;
      const cy = L.cy + pointer.y * 3;

      // 1. The spider web: spokes and scalloped capture rings.
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(P.muted, 0.1);
      ctx.beginPath();
      for (let s = 0; s < SPOKES; s++) {
        const a = (s / SPOKES) * Math.PI * 2;
        ctx.moveTo(cx + Math.cos(a) * L.rWeb * 0.1 * L.sx, cy + Math.sin(a) * L.rWeb * 0.1);
        ctx.lineTo(cx + Math.cos(a) * L.rWeb * L.sx, cy + Math.sin(a) * L.rWeb);
      }
      ctx.stroke();
      const RINGS = 11;
      for (let r = 1; r <= RINGS; r++) {
        const base = (L.rWeb * (0.1 + (0.9 * r) / RINGS));
        const sway = reduceMotion ? 0 : Math.sin(t * 0.6 + r * 0.8) * 1.6;
        const radius = base + sway;
        ctx.strokeStyle = rgba(P.muted, 0.06 + (r % 3 === 0 ? 0.04 : 0));
        ctx.beginPath();
        for (let s = 0; s <= SPOKES; s++) {
          const a = (s / SPOKES) * Math.PI * 2;
          const x = cx + Math.cos(a) * radius * L.sx;
          const y = cy + Math.sin(a) * radius;
          if (s === 0) {
            ctx.moveTo(x, y);
          } else {
            // Threads sag toward the centre between spokes.
            const mid = a - Math.PI / SPOKES;
            const sag = radius * 0.94;
            ctx.quadraticCurveTo(cx + Math.cos(mid) * sag * L.sx, cy + Math.sin(mid) * sag, x, y);
          }
        }
        ctx.stroke();
      }

      // 2. Neural links: core ↔ neighbours, connected apps ↔ nearest core nodes.
      ctx.lineWidth = 1;
      const corePositions = core.map((n) => pos.get(n.id)!);
      corePositions.forEach((p, i) => {
        const next = corePositions[(i + 1) % corePositions.length];
        if (!next || corePositions.length < 2) return;
        ctx.strokeStyle = rgba(P.muted, 0.2);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(next.x, next.y);
        ctx.stroke();
      });
      for (const app of apps) {
        if (app.status !== "active") continue;
        const p = pos.get(app.id)!;
        const nearest = [...corePositions].sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)).slice(0, 2);
        ctx.strokeStyle = rgba(P.link, 0.16);
        for (const n of nearest) {
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(n.x, n.y);
          ctx.stroke();
        }
      }

      // Working agents link to what they use (files, the web, apps).
      ctx.setLineDash([2, 4]);
      ctx.strokeStyle = rgba(P.signal, 0.5);
      for (const agent of agents) {
        const from = pos.get(agent.id)!;
        for (const id of AGENT_LINKS[agent.id]?.(all) ?? []) {
          const to = pos.get(id);
          if (!to) continue;
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(to.x, to.y);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);

      // 3. Threads from Jarvis to every node.
      const threadPoint = (p: { x: number; y: number }, k: number, f: number) => {
        // Slight curve so threads feel organic; k alternates the bend.
        const mx = (cx + p.x) / 2 - (p.y - cy) * 0.08 * k;
        const my = (cy + p.y) / 2 + (p.x - cx) * 0.08 * k;
        const u = 1 - f;
        return { x: u * u * cx + 2 * u * f * mx + f * f * p.x, y: u * u * cy + 2 * u * f * my + f * f * p.y, mx, my };
      };
      let index = 0;
      for (const [, p] of pos) {
        const k = index++ % 2 ? 1 : -1;
        const { mx, my } = threadPoint(p, k, 0);
        const status = p.node.status;
        ctx.setLineDash(status === "available" ? [3, 6] : []);
        if (status === "active") {
          ctx.strokeStyle = rgba(P.link, 0.1);
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.quadraticCurveTo(mx, my, p.x, p.y);
          ctx.stroke();
        }
        ctx.lineWidth = status === "active" ? 1.4 : 1;
        ctx.strokeStyle = status === "active" ? rgba(P.link, 0.6) : status === "available" ? rgba(P.muted, 0.3) : rgba(P.muted, 0.1);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.quadraticCurveTo(mx, my, p.x, p.y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Ambient flow on live connections (slow, dim; distinct from real pulses).
        if (status === "active" && !reduceMotion) {
          const period = 5 + (index % 4);
          for (let d = 0; d < 2; d++) {
            const f = 1 - ((t / period + d * 0.5 + index * 0.13) % 1);
            const q = threadPoint(p, k, f);
            ctx.fillStyle = rgba(P.link, 0.7 * Math.sin(f * Math.PI));
            ctx.beginPath();
            ctx.arc(q.x, q.y, 1.3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 4. Real activity pulses: Jarvis → node, then a ripple at the node.
      pulses.current = pulses.current.filter((pulse) => {
        const p = pos.get(pulse.node);
        const elapsed = now - pulse.start;
        const color = pulse.error ? P.warn : P.signal;
        if (!p) {
          // Activity without its own node (e.g. checking apps) ripples at Jarvis.
          ripples.push({ x: L.cx, y: L.cy, start: now, error: pulse.error });
          return false;
        }
        if (elapsed >= PULSE_MS) {
          ripples.push({ x: p.x, y: p.y, start: now, error: pulse.error });
          const el = nodeEls.current.get(pulse.node);
          if (el) {
            el.dataset.flash = pulse.error ? "error" : "on";
            window.setTimeout(() => {
              if (el.dataset.flash) delete el.dataset.flash;
            }, 1400);
          }
          return false;
        }
        const k = [...pos.keys()].indexOf(pulse.node) % 2 ? 1 : -1;
        const f = elapsed / PULSE_MS;
        const eased = 1 - Math.pow(1 - f, 2);
        for (let tail = 0; tail < 10; tail++) {
          const tf = Math.max(0, eased - tail * 0.025);
          const q = threadPoint(p, k, tf);
          ctx.fillStyle = rgba(color, (1 - tail / 10) * 0.9);
          ctx.beginPath();
          ctx.arc(q.x, q.y, 3.2 - tail * 0.25, 0, Math.PI * 2);
          ctx.fill();
        }
        const head = threadPoint(p, k, eased);
        const glow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, 16);
        glow.addColorStop(0, rgba(color, 0.55));
        glow.addColorStop(1, rgba(color, 0));
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(head.x, head.y, 16, 0, Math.PI * 2);
        ctx.fill();
        return true;
      });

      for (let i = ripples.length - 1; i >= 0; i--) {
        const ripple = ripples[i];
        const f = (now - ripple.start) / RIPPLE_MS;
        if (f >= 1) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.strokeStyle = rgba(ripple.error ? P.warn : P.signal, 0.6 * (1 - f));
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(ripple.x, ripple.y, 10 + f * 30, 0, Math.PI * 2);
        ctx.stroke();
      }
    };
    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      themeObserver.disconnect();
      window.removeEventListener("pointermove", onPointer);
    };
  }, []);

  // Jarvis scales with the inner ring so it never covers the nodes on small screens.
  const centerSize = layout ? Math.max(110, layout.rCore * 1.7) : 0;

  return (
    <div ref={containerRef} className={cn("relative overflow-hidden", className)}>
      <canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden />

      {layout && (
        <div
          className="absolute z-10 flex items-center justify-center"
          style={{ left: layout.cx - centerSize / 2, top: layout.cy - centerSize / 2, width: centerSize, height: centerSize }}
        >
          {center}
        </div>
      )}

      <ul aria-label="Jarvis's capabilities and connected apps">
        {nodes.map((node) => (
          <li
            key={node.id}
            ref={(el) => {
              if (el) nodeEls.current.set(node.id, el);
              else nodeEls.current.delete(node.id);
            }}
            className="group/node absolute top-0 left-0 z-20 will-change-transform"
            style={{ transform: "translate(-200px,-200px)" }}
          >
            <NodeLink node={node} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function NodeLink({ node }: { node: NetworkNode }) {
  const agentKind = node.id.startsWith("agent:") ? (node.id.slice(6) as keyof typeof AGENT_META) : null;
  const Icon = agentKind && AGENT_META[agentKind] ? AGENT_META[agentKind].icon : ICONS[node.icon];
  const core = node.ring === "core";
  const agent = node.ring === "agent";
  const usage =
    node.usesToday > 0
      ? `Used ${node.usesToday} time${node.usesToday === 1 ? "" : "s"} today`
      : node.lastUsedAt
        ? `Last used ${formatRelative(node.lastUsedAt)}`
        : "Not used yet";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          href={node.href}
          aria-label={`${node.label}: ${node.detail}. ${usage}.`}
          className="flex flex-col items-center gap-1.5 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            className={cn(
              "relative flex items-center justify-center rounded-full border transition-[box-shadow,border-color,transform] duration-300",
              "group-data-[flash=on]/node:scale-110 group-data-[flash=on]/node:border-signal group-data-[flash=on]/node:shadow-[0_0_32px_color-mix(in_srgb,var(--signal)_55%,transparent)]",
              "group-data-[flash=error]/node:border-warning group-data-[flash=error]/node:shadow-[0_0_28px_color-mix(in_srgb,var(--warning)_45%,transparent)]",
              core ? "size-11 bg-surface-1/95 sm:size-14" : "size-9 bg-surface-1/90 sm:size-11",
              agent && "animate-in fade-in zoom-in-50 border-signal bg-signal-dim duration-500",
              node.status === "active" && "border-success/55 shadow-[0_0_22px_color-mix(in_srgb,var(--success)_20%,transparent)] hover:border-success",
              node.status === "available" && "border-dashed border-border-strong hover:border-signal/50",
              node.status === "off" && "border-border opacity-45",
            )}
          >
            {node.logo ? (
              // Logos come from Composio's CDN.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={node.logo}
                alt=""
                className={cn("size-5 rounded-md bg-white/95 object-contain p-0.5 sm:size-6", node.status !== "active" && "opacity-60 grayscale")}
              />
            ) : (
              <Icon className={cn(core ? "size-4 sm:size-5" : "size-4", agent ? "text-signal" : node.status === "active" ? "text-foreground" : "text-muted-foreground")} />
            )}
            {node.usesToday > 0 && (
              <span className="absolute -top-1 -right-1 min-w-4 rounded-full bg-primary px-1 text-center font-mono text-[9.5px] leading-4 text-primary-foreground">
                {node.usesToday > 99 ? "99+" : node.usesToday}
              </span>
            )}
          </span>
          <span
            className={cn(
              "max-w-24 truncate text-center text-[11px] leading-none max-sm:hidden",
              node.status === "active" ? "text-foreground/90" : "text-subtle-foreground",
              core && "max-sm:block",
            )}
          >
            {node.label}
          </span>
        </Link>
      </TooltipTrigger>
      <TooltipContent className="max-w-56">
        <p className="font-medium">{node.label}</p>
        <p className="opacity-80">{node.detail}</p>
        <p className="mt-1 opacity-60" suppressHydrationWarning>
          {usage}
        </p>
      </TooltipContent>
    </Tooltip>
  );
}
