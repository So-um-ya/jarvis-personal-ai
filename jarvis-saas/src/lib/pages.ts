/** Pages Jarvis can take the user to (shared by its tool and the voice screens). */
export const APP_PAGES: Record<string, string> = {
  network: "/network",
  dashboard: "/dashboard",
  chat: "/chat",
  workflows: "/workflows",
  templates: "/workflows?tab=templates",
  schedules: "/workflows?tab=schedules",
  builder: "/workflows/builder",
  files: "/files",
  connections: "/connections",
  assistant_settings: "/settings/assistant",
  account: "/settings/account",
};

/** Where open_page goes: a fixed page, or one app's page ("app" + its slug). */
export function pageLink(page: string, app?: string) {
  if (page === "app") {
    const slug = (app ?? "").trim().toLowerCase().replace(/^x$/, "twitter").replace(/[^a-z0-9_-]/g, "");
    if (!slug) throw new Error("Say which app's page to open.");
    return `/apps/${slug}`;
  }
  const href = APP_PAGES[page];
  if (!href) throw new Error(`Unknown page "${page}".`);
  return href;
}
