"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Composer } from "@/components/jarvis/composer";
import { useUploads } from "@/hooks/use-uploads";
import { api } from "@/lib/client-api";
import type { WorkflowMode } from "@/types/database";
import { ModePicker } from "./workflow-meta";

const EXAMPLES = [
  "Turn my uploaded photo into a warm, cinematic Instagram post with a caption and hashtags, then post it.",
  "Write a LinkedIn post announcing our new feature in a confident, friendly tone and publish it tomorrow at 9am.",
  "Research this week's top AI news and email me a five-bullet summary.",
  "Create a minimalist product banner for X and LinkedIn with matching posts for each.",
];

/** Start a workflow: describe the job, attach files, pick how much to approve. */
export function NewWorkflow({ maxUploadMb, enabled }: { maxUploadMb: number; enabled: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<WorkflowMode>("ask_publish");
  const [starting, setStarting] = useState(false);
  const [seed, setSeed] = useState(0);
  const [example, setExample] = useState("");
  const uploads = useUploads({ maxBytes: maxUploadMb * 1024 * 1024 });

  async function start(request: string) {
    if (!request.trim()) return;
    setStarting(true);
    try {
      const workflow = await api.createWorkflow({ request, mode, fileIds: uploads.ready.map((f) => f.id) });
      router.push(`/workflows/${workflow.id}`);
    } catch (error) {
      toast.error((error as Error).message);
      setStarting(false);
    }
  }

  if (!enabled) {
    return (
      <p className="rounded-xl border border-warning/30 bg-warning/8 p-4 text-[13px] text-warning">
        Workflows aren’t configured on this server. Set <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> (and keep{" "}
        <code className="font-mono">APP_ENABLE_WORKFLOWS=true</code>), then restart.
      </p>
    );
  }

  return (
    <section aria-labelledby="new-workflow" className="grid gap-4 rounded-xl border bg-surface-1 p-5 md:p-6">
      <div>
        <h2 id="new-workflow" className="flex items-center gap-2 text-sm font-medium">
          <Sparkles className="size-4 text-signal" /> New workflow
        </h2>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Describe the whole job. Jarvis plans it, assigns each step to an agent, and asks you where you want.
        </p>
      </div>
      <div className="relative">
        <Composer
          key={seed}
          onSend={(text) => void start(text)}
          busy={starting}
          defaultValue={example}
          autoFocus={seed > 0}
          placeholder="e.g. Make a bold quote graphic from my notes and post it to LinkedIn"
          attachments={uploads}
        />
        {starting && <Loader2 className="absolute top-1/2 right-14 size-4 -translate-y-1/2 animate-spin text-signal" />}
      </div>
      <ul className="flex flex-wrap gap-2" aria-label="Examples">
        {EXAMPLES.map((text) => (
          <li key={text}>
            <button
              type="button"
              onClick={() => {
                setExample(text);
                setSeed((n) => n + 1);
              }}
              className="max-w-80 truncate rounded-full border bg-surface-2/60 px-3 py-1 text-left text-[12px] text-muted-foreground outline-none transition-colors hover:border-border-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              title={text}
            >
              {text}
            </button>
          </li>
        ))}
      </ul>
      <ModePicker value={mode} onChange={setMode} disabled={starting} />
    </section>
  );
}
