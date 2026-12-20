import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppView } from "@/components/apps/app-view";
import { PageHeader } from "@/components/shell/page-header";
import { ApiError } from "@/lib/api";
import { getAppPage } from "@/lib/apps/app-page";
import { requirePageUser } from "@/lib/auth";
import { getAssistantSettings } from "@/lib/db/settings";
import { getIntegrationStatus } from "@/lib/env/server";

const TABS = ["overview", "activity", "actions", "workflows"] as const;
type Tab = (typeof TABS)[number];

export async function generateMetadata({ params }: PageProps<"/apps/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  return { title: slug.charAt(0).toUpperCase() + slug.slice(1) };
}

/** One connected app: what Jarvis knows and did there, what it can do, and the workflows that use it. */
export default async function AppPage({ params, searchParams }: PageProps<"/apps/[slug]">) {
  const { slug } = await params;
  const query = await searchParams;
  if (!/^[a-z0-9_-]{1,40}$/i.test(slug) || !getIntegrationStatus().apps) notFound();
  const { supabase, user } = await requirePageUser();
  const [settings, data] = await Promise.all([
    getAssistantSettings(supabase, user.id),
    getAppPage(supabase, user.id, slug).catch((error: unknown) => (error instanceof ApiError ? error : new ApiError(500, "app_page", "Could not load this app."))),
  ]);
  if (data === null) notFound();

  const tab = TABS.includes(query.tab as Tab) ? (query.tab as Tab) : "overview";
  // Composio sends the user back here after (re)connecting.
  const returned = typeof query.status === "string" ? { failed: query.status !== "success" } : null;

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Link href="/connections" className="text-muted-foreground hover:text-foreground">
              Apps
            </Link>
            <span className="text-subtle-foreground">/</span>
            <span className="truncate">{data instanceof ApiError ? slug : data.app.name}</span>
          </span>
        }
      />
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
          {data instanceof ApiError ? (
            <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-[13px] text-destructive">
              {data.message}
            </p>
          ) : (
            <AppView key={data.app.slug} data={data} assistantName={settings.assistantName} initialTab={tab} returned={returned} />
          )}
        </div>
      </div>
    </>
  );
}
