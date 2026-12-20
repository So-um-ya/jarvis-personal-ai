import type { Metadata } from "next";
import { z } from "zod";
import { ConversationPage } from "./conversation-page";

export const metadata: Metadata = { title: "Talk" };

export default async function NewConversationPage({ searchParams }: PageProps<"/chat">) {
  const { attach } = await searchParams;
  const attachId = typeof attach === "string" && z.uuid().safeParse(attach).success ? attach : null;
  return <ConversationPage id={null} attachId={attachId} />;
}
