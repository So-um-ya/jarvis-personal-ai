import { MessageSquareText } from "lucide-react";
import { Fragment } from "react";
import { cn } from "@/lib/utils";
import type { TemplateStep } from "@/lib/workflows/templates";
import { AGENT_META } from "./workflow-meta";

export const APP_NAMES: Record<string, string> = {
  instagram: "Instagram",
  linkedin: "LinkedIn",
  twitter: "X",
  facebook: "Facebook",
  gmail: "Gmail",
  googlecalendar: "Google Calendar",
  googledrive: "Google Drive",
  googledocs: "Google Docs",
  googlesheets: "Google Sheets",
  notion: "Notion",
  youtube: "YouTube",
  slack: "Slack",
};

export const appName = (slug: string) => APP_NAMES[slug] ?? slug.charAt(0).toUpperCase() + slug.slice(1);

/** A template's steps as a small node chain, like an n8n canvas thumbnail. */
export function TemplateFlow({ steps, size = "sm", labels = false }: { steps: TemplateStep[]; size?: "sm" | "md"; labels?: boolean }) {
  const node = size === "sm" ? "size-7 rounded-lg [&_svg]:size-3.5" : "size-11 rounded-xl [&_svg]:size-[18px]";
  return (
    <ol className={cn("flex items-start", labels ? "min-w-max" : "flex-nowrap")} aria-label="Steps">
      <li className={cn("flex flex-col items-center", labels && "w-20")}>
        <span className={cn("flex items-center justify-center rounded-l-full border-2 border-border-strong bg-surface-1 text-signal", node)}>
          <MessageSquareText />
        </span>
        {labels && <span className="label-mono mt-1.5 text-[9px] text-subtle-foreground">Start</span>}
      </li>
      {steps.map((step, index) => {
        const Icon = AGENT_META[step.agent].icon;
        return (
          <Fragment key={index}>
            <li aria-hidden className={cn("flex items-center", size === "sm" ? "h-7" : "h-11")}>
              {size === "md" && <span className="size-1.5 rounded-full bg-success" />}
              <span className={cn("h-[2px] bg-success/60", size === "sm" ? "w-3" : labels ? "w-4" : "w-6")} />
              <span className="size-1.5 rounded-full bg-success" />
            </li>
            <li className={cn("flex flex-col items-center", labels && "w-20")} title={`${step.title} · ${AGENT_META[step.agent].label}`}>
              <span
                className={cn(
                  "flex items-center justify-center border-2 bg-surface-1",
                  node,
                  step.agent === "publisher" ? "border-signal/50 text-signal" : "border-border-strong text-foreground/80",
                )}
              >
                <Icon />
              </span>
              {labels && <span className="mt-1.5 line-clamp-2 text-center text-[11px] leading-tight">{step.title}</span>}
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}
