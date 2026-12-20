import type { NetworkNode } from "@/types/api";
import type { AgentKind } from "@/types/database";

// Shared by the server (initial render) and the browser (live updates).

const AGENT_LABELS: Record<AgentKind, string> = {
  image: "Image agent",
  copywriter: "Copywriter",
  research: "Research agent",
  publisher: "Publisher",
  assistant: "Assistant agent",
};

/** One node per agent kind that is busy (running or waiting for approval). */
export function agentNodes(steps: { agent: AgentKind; status: string; title: string }[]): NetworkNode[] {
  const byKind = new Map<AgentKind, { status: string; title: string }>();
  for (const step of steps) {
    const existing = byKind.get(step.agent);
    if (!existing || step.status === "running") byKind.set(step.agent, step);
  }
  return [...byKind].map(([kind, step]) => ({
    id: `agent:${kind}`,
    label: AGENT_LABELS[kind],
    ring: "agent" as const,
    icon: "agent" as const,
    logo: null,
    status: "active" as const,
    detail: step.status === "running" ? `Working: ${step.title}` : `Waiting for approval: ${step.title}`,
    href: "/workflows",
    usesToday: 0,
    lastUsedAt: null,
  }));
}
