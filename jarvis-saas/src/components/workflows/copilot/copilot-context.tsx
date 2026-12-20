"use client";

import { createContext, useContext, useEffect, useRef } from "react";

/**
 * Pages on the Workflows area register a controller here so the docked
 * workflow assistant can read what's on screen and act on it. Controllers
 * always read the latest state (through refs), so tool calls that arrive in
 * quick succession see each other's changes.
 */
export type ControllerKind = "builder" | "template" | "workflow";

export interface Controller {
  describe: () => unknown;
  handle?: (tool: string, args: Record<string, unknown>) => Promise<unknown> | unknown;
}

export interface CopilotRegistry {
  register: (kind: ControllerKind, controller: Controller) => () => void;
  get: (kind: ControllerKind) => Controller | undefined;
}

export const CopilotContext = createContext<CopilotRegistry | null>(null);

/** True while a call with the workflow assistant is live. */
export const CopilotLiveContext = createContext(false);
export const useCopilotLive = () => useContext(CopilotLiveContext);

/**
 * Props for dialogs and sheets on the Workflows pages: during a live call
 * they don't block the page (so the assistant's dock stays usable), and
 * using the dock never closes them.
 */
export function copilotFriendly(live: boolean) {
  const keepOpen = (event: Event) => {
    if ((event.target as Element | null)?.closest?.("[data-copilot]")) event.preventDefault();
  };
  return { modal: !live, onInteractOutside: keepOpen };
}

/** Registers this page's controller while it's mounted (and `enabled`). */
export function useCopilotController(kind: ControllerKind, controller: Controller, enabled = true) {
  const registry = useContext(CopilotContext);
  const latest = useRef(controller);
  useEffect(() => {
    latest.current = controller;
  });
  useEffect(() => {
    if (!registry || !enabled) return;
    return registry.register(kind, {
      describe: () => latest.current.describe(),
      handle: (tool, args) => latest.current.handle?.(tool, args),
    });
  }, [registry, kind, enabled]);
}

/** Small helper: reads a string argument. */
export const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** Picks the preset/option whose words best match what the user said. */
export function bestMatch<T>(query: string, items: T[], text: (item: T) => string): T | null {
  const words = query.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 1 && !["a", "an", "the", "to", "it", "my", "and"].includes(w));
  if (!words.length) return null;
  let best: { item: T; score: number } | null = null;
  for (const item of items) {
    const haystack = text(item).toLowerCase();
    const score = words.filter((w) => haystack.includes(w) || haystack.includes(w.replace(/s$/, ""))).length / words.length;
    if (score > 0 && (!best || score > best.score)) best = { item, score };
  }
  return best && best.score >= 0.5 ? best.item : null;
}
