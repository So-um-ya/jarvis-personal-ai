"use client";

import { Bookmark, Search } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import { rankTemplates, TEMPLATE_CATEGORIES, type TemplateCategory, type WorkflowTemplate } from "@/lib/workflows/templates";
import type { AppIntegration } from "@/types/api";
import { MODE_META } from "./workflow-meta";
import { TemplateDialog } from "./template-dialog";
import { appName, TemplateFlow } from "./template-flow";

type Filter = "all" | "saved" | TemplateCategory;

/** Ready-made workflows to pick, fill in and run, plus the user's saved ones. */
export function TemplateGallery({ initial, maxUploadMb, enabled }: { initial: WorkflowTemplate[]; maxUploadMb: number; enabled: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const [templates, setTemplates] = useState(initial);
  const [apps, setApps] = useState<AppIntegration[] | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const openId = params.get("use");
  const selected = templates.find((t) => t.id === openId) ?? null;

  useEffect(() => {
    api.listIntegrations().then(setApps).catch(() => setApps([]));
  }, []);

  const visible = useMemo(() => {
    const scoped = templates.filter((t) => (filter === "all" ? true : filter === "saved" ? t.custom : !t.custom && t.category === filter));
    return query.trim() ? rankTemplates(query, scoped).map((r) => r.template) : scoped;
  }, [templates, filter, query]);

  const connected = useMemo(() => new Set((apps ?? []).filter((a) => a.status === "connected").map((a) => a.slug)), [apps]);
  const hasSaved = templates.some((t) => t.custom);
  const filters: Filter[] = ["all", ...(hasSaved ? (["saved"] as const) : []), ...(Object.keys(TEMPLATE_CATEGORIES) as TemplateCategory[])];

  const setOpen = (id: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (id) next.set("use", id);
    else next.delete("use");
    router.replace(`/workflows?${next.toString()}`, { scroll: false });
  };

  return (
    <section aria-labelledby="templates" className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="templates" className="text-sm font-medium">
            Templates
          </h2>
          <p className="mt-1 max-w-xl text-[13px] text-muted-foreground">
            Pick a ready-made workflow, fill in a few details, and edit any step before it runs. You can also say “Use the newsletter template about remote work.”
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search templates" aria-label="Search templates" className="h-9 pl-9" />
        </div>
      </div>

      <div role="tablist" aria-label="Categories" className="scrollbar-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {filters.map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={filter === f}
            onClick={() => setFilter(f)}
            className={cn(
              "label-mono h-8 shrink-0 rounded-full border px-3.5 text-[10.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              filter === f ? "border-transparent bg-foreground text-background" : "bg-surface-1 text-muted-foreground hover:text-foreground",
            )}
          >
            {f === "all" ? "All" : f === "saved" ? "Saved by you" : TEMPLATE_CATEGORIES[f]}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No templates match “{query}”.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((template) => (
            <li key={template.id}>
              <TemplateCard template={template} connected={apps ? connected : null} onOpen={() => setOpen(template.id)} />
            </li>
          ))}
        </ul>
      )}

      <TemplateDialog
        template={selected}
        connected={apps ? connected : null}
        maxUploadMb={maxUploadMb}
        enabled={enabled}
        onClose={() => setOpen(null)}
        onDeleted={(id) => {
          setTemplates((list) => list.filter((t) => t.id !== id));
          setOpen(null);
        }}
      />
    </section>
  );
}

function TemplateCard({ template, connected, onOpen }: { template: WorkflowTemplate; connected: Set<string> | null; onOpen: () => void }) {
  const missing = connected ? template.apps.filter((a) => !connected.has(a)) : [];
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group relative flex h-full w-full flex-col gap-4 rounded-2xl border bg-surface-1 p-4 text-left shadow-raised outline-none transition-all hover:-translate-y-0.5 hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="bg-dots -mx-1 rounded-xl border px-3 py-3">
        <TemplateFlow steps={template.steps} />
      </div>
      <div className="flex-1">
        <p className="flex items-center gap-1.5 text-[13.5px] font-medium">
          {template.custom && <Bookmark className="size-3.5 shrink-0 text-signal" aria-label="Saved by you" />}
          {template.name}
        </p>
        <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-muted-foreground">{template.description}</p>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {template.apps.map((slug) => (
          <span
            key={slug}
            className={cn(
              "inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-[11px]",
              connected && !connected.has(slug) ? "border-dashed text-muted-foreground" : "text-foreground/80",
            )}
          >
            <span className={cn("size-1.5 rounded-full", !connected ? "bg-border-strong" : connected.has(slug) ? "bg-success" : "bg-border-strong")} />
            {appName(slug)}
          </span>
        ))}
        <span className="label-mono ml-auto text-[9.5px] text-subtle-foreground">
          {template.steps.length} steps · {MODE_META[template.mode].short}
        </span>
      </div>
      {missing.length > 0 && <span className="sr-only">Needs {missing.map(appName).join(", ")} connected</span>}
    </button>
  );
}
