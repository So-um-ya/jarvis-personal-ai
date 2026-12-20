import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/landing-page";
import { getOptionalUser } from "@/lib/auth";
import { appCatalog } from "@/lib/integrations/composio";

export const metadata: Metadata = {
  title: { absolute: "Jarvis · Your personal AI assistant" },
  description:
    "Talk to Jarvis in real time or type. It browses the web, reads your files, works inside your apps and hands whole jobs to a team of AI agents, asking before anything goes out.",
};

const FALLBACK_NAMES: Record<string, string> = {
  gmail: "Gmail",
  googlecalendar: "Google Calendar",
  googledrive: "Google Drive",
  googledocs: "Google Docs",
  googlesheets: "Google Sheets",
  notion: "Notion",
  youtube: "YouTube",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  twitter: "X",
  facebook: "Facebook",
  reddit: "Reddit",
};

/** The public landing page. Signed-in visitors see it too, with a way into the app. */
export default async function Home() {
  const [user, catalog] = await Promise.all([getOptionalUser(), appCatalog().catch(() => [])]);
  const apps = catalog.map((app) => ({ ...app, name: FALLBACK_NAMES[app.slug] && app.name === app.slug ? FALLBACK_NAMES[app.slug] : app.name }));
  return <LandingPage apps={apps} signedIn={Boolean(user)} />;
}
