import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ConversationPage } from "../conversation-page";

export const metadata: Metadata = { title: "Conversation" };

export default async function ExistingConversationPage({ params }: PageProps<"/chat/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <ConversationPage id={id} />;
}
