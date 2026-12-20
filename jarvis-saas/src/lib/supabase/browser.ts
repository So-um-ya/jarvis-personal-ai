"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

type BrowserClient = ReturnType<typeof createBrowserClient<Database>>;

let client: BrowserClient | undefined;

/**
 * Browser client, used only for Realtime subscriptions. It reads the same
 * session cookie as the server, so Row Level Security limits it to the
 * signed-in user's rows. The URL and anon key come from the server at
 * runtime (they are public values).
 */
export function getSupabaseBrowserClient(url: string, anonKey: string) {
  client ??= createBrowserClient<Database>(url, anonKey);
  return client;
}

/**
 * Subscribes once Realtime has the user's token. A channel that joins before
 * the session is loaded joins anonymously, and Row Level Security then hides
 * every change from it, so the subscription silently receives nothing.
 * Returns the cleanup.
 */
export function subscribeAsUser(
  supabase: BrowserClient,
  channel: RealtimeChannel,
  onStatus?: Parameters<RealtimeChannel["subscribe"]>[0],
) {
  const authReady = supabase.auth
    .getSession()
    .then(({ data }) => (data.session ? supabase.realtime.setAuth(data.session.access_token) : undefined))
    .catch(() => undefined);
  let removed = false;
  void authReady.then(() => {
    if (!removed) channel.subscribe(onStatus);
  });
  return () => {
    removed = true;
    void supabase.removeChannel(channel);
  };
}
