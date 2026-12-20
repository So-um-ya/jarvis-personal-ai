"use client";

import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { openOverview } from "./overview";

/** Reopens the full-screen overview of Jarvis, its agents and connected apps. */
export function OpenOverviewButton() {
  return (
    <Button variant="outline" size="sm" onClick={openOverview}>
      <Sparkles className="text-signal" /> Overview
    </Button>
  );
}
