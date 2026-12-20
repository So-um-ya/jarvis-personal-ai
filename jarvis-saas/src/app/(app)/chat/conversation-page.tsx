import "server-only";
import { notFound } from "next/navigation";
import { ConversationView } from "@/components/jarvis/conversation-view";
import { requirePageUser } from "@/lib/auth";
import { getConversationWithMessages } from "@/lib/db/conversations";
import { firstName, getProfile } from "@/lib/db/profiles";
import { getAssistantSettings } from "@/lib/db/settings";
import { getClientFeatures, getServerEnv } from "@/lib/env/server";
import { getFile } from "@/lib/files";
import type { UserFile } from "@/types/api";

/** Shared by /chat (new conversation) and /chat/[id]. */
export async function ConversationPage({ id, attachId = null }: { id: string | null; attachId?: string | null }) {
  const { supabase, user } = await requirePageUser();
  const [conversation, settings, profile, attachment] = await Promise.all([
    id ? getConversationWithMessages(supabase, user.id, id) : null,
    getAssistantSettings(supabase, user.id),
    getProfile(supabase, user),
    // "Ask Jarvis" on the Files page opens a new chat with that file attached.
    attachId ? getFile(supabase, user.id, attachId).catch(() => null) : null,
  ]);
  if (id && !conversation) notFound();
  const initialAttachments: UserFile[] = attachment?.status === "ready" ? [attachment] : [];

  return (
    <ConversationView
      // A fresh key per request makes "New conversation" reset the view
      // even when the URL was already /chat.
      key={id ?? crypto.randomUUID()}
      conversationId={conversation?.id ?? null}
      initialMessages={conversation?.messages ?? []}
      assistantName={settings.assistantName}
      userName={firstName(profile)}
      preferredMode={settings.preferredMode}
      features={getClientFeatures()}
      initialAttachments={initialAttachments}
      maxUploadMb={getServerEnv().FILES_MAX_UPLOAD_MB}
    />
  );
}
