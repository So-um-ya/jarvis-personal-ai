import { AppShell } from "@/components/shell/app-shell";
import { requirePageUser } from "@/lib/auth";
import { listConversations } from "@/lib/db/conversations";
import { getProfile } from "@/lib/db/profiles";
import { getAssistantSettings } from "@/lib/db/settings";
import { getPublicEnv } from "@/lib/env/public";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { supabase, user } = await requirePageUser();
  const [profile, conversations, settings] = await Promise.all([
    getProfile(supabase, user),
    listConversations(supabase, user.id),
    getAssistantSettings(supabase, user.id),
  ]);

  return (
    <AppShell
      profile={profile}
      assistantName={settings.assistantName}
      conversations={conversations}
      realtime={{ userId: user.id, url: getPublicEnv().NEXT_PUBLIC_SUPABASE_URL, anonKey: getPublicEnv().NEXT_PUBLIC_SUPABASE_ANON_KEY }}
      signedInAt={user.last_sign_in_at ?? null}
    >
      {children}
    </AppShell>
  );
}
