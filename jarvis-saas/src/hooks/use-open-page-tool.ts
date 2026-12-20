"use client";

import { useRouter } from "next/navigation";
import { useMemo } from "react";
import type { ClientTools } from "@/hooks/use-realtime-voice";
import { pageLink } from "@/lib/pages";

/** In voice calls, Jarvis's open_page tool really navigates (the call keeps going). */
export function useOpenPageTool(extra?: ClientTools): ClientTools {
  const router = useRouter();
  return useMemo(
    () => ({
      has: (name) => name === "open_page" || Boolean(extra?.has(name)),
      label: (name) => (name === "open_page" ? "Opening the page…" : (extra?.label(name) ?? "Working…")),
      run: async (name, args) => {
        if (name !== "open_page") return extra!.run(name, args);
        const page = String(args.page ?? "");
        const href = pageLink(page, typeof args.app === "string" ? args.app : undefined);
        router.push(href);
        return { opened: href };
      },
    }),
    [router, extra],
  );
}
