"use client";

import { useCallback } from "react";
import { toast } from "sonner";

/**
 * Shows a link from a voice call (e.g. an app's sign-in) as a button. Browsers
 * only open sign-in windows from a tap, so the user opens it themselves.
 */
export function useLinkPrompt() {
  return useCallback((link: { label: string; url: string }) => {
    toast(link.label, {
      description: "Opens securely on the app's own site. Jarvis never sees your password.",
      duration: 120_000,
      action: { label: "Sign in", onClick: () => window.open(link.url, "_blank", "noopener,noreferrer") },
    });
  }, []);
}
