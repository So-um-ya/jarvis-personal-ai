"use client";

import { createContext, use, type ReactNode } from "react";

export interface RealtimeConfig {
  userId: string;
  url: string;
  anonKey: string;
}

const RealtimeContext = createContext<RealtimeConfig | null>(null);

/** Public Supabase settings for Realtime subscriptions, provided by the server at runtime. */
export function RealtimeProvider({ config, children }: { config: RealtimeConfig; children: ReactNode }) {
  return <RealtimeContext value={config}>{children}</RealtimeContext>;
}

export function useRealtimeConfig() {
  const value = use(RealtimeContext);
  if (!value) throw new Error("useRealtimeConfig must be used inside RealtimeProvider");
  return value;
}
