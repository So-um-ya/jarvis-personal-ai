import type { Metadata } from "next";
import { NetworkView } from "@/components/network/network-view";
import { PageHeader } from "@/components/shell/page-header";
import { requirePageUser } from "@/lib/auth";
import { getAssistantSettings } from "@/lib/db/settings";
import { getPublicEnv } from "@/lib/env/public";
import { getClientFeatures, getServerEnv } from "@/lib/env/server";
import { getNetwork } from "@/lib/network";

export const metadata: Metadata = { title: "Network" };

/** Jarvis's live neural network, full page. */
export default async function NetworkPage() {
  const { supabase, user } = await requirePageUser();
  const [settings, network] = await Promise.all([getAssistantSettings(supabase, user.id), getNetwork(supabase, user.id)]);
  const env = getPublicEnv();

  return (
    <>
      <PageHeader title="Network" />
      <NetworkView
        userId={user.id}
        assistantName={settings.assistantName}
        nodes={network.nodes}
        recent={network.recent}
        agentSteps={network.agentSteps}
        voiceEnabled={getClientFeatures().voice}
        textEnabled={getClientFeatures().text}
        maxUploadMb={getServerEnv().FILES_MAX_UPLOAD_MB}
        realtime={{ url: env.NEXT_PUBLIC_SUPABASE_URL, anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY }}
      />
    </>
  );
}
