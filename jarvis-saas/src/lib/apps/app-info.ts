/**
 * Per-app details for the app pages: the words that show a workflow or
 * template uses the app, and the quick requests offered as one-tap actions.
 * Apps not listed here still get a page, with generic quick actions.
 */

interface AppInfo {
  /** Words (besides the app's name and slug) that mean this app in a request or step. */
  aliases: string[];
  /** One-tap requests to Jarvis. */
  quick: string[];
}

const INFO: Record<string, AppInfo> = {
  gmail: {
    aliases: ["email", "e-mail", "inbox"],
    quick: ["Summarise my unread emails", "Who emailed me today?", "Draft a reply to my latest email", "Send an email to…", "Show my recent drafts"],
  },
  googlecalendar: {
    aliases: ["calendar", "meeting", "event"],
    quick: ["What's on my calendar today?", "Am I free tomorrow afternoon?", "Schedule a meeting with…", "Move my next meeting by 30 minutes", "Summarise my week"],
  },
  googledrive: {
    aliases: ["drive"],
    quick: ["Show my most recent files", "Find a file named…", "Upload my latest file to Drive", "Share a file with…"],
  },
  googledocs: {
    aliases: ["google doc", "document"],
    quick: ["Create a document about…", "Summarise my latest document", "Add notes to a document", "List my recent documents"],
  },
  googlesheets: {
    aliases: ["google sheet", "spreadsheet"],
    quick: ["Create a spreadsheet for…", "Add a row to a spreadsheet", "Summarise the data in my latest sheet"],
  },
  notion: {
    aliases: ["notion page"],
    quick: ["Create a Notion page about…", "Add my meeting notes to Notion", "Search my Notion for…", "List my recent pages"],
  },
  instagram: {
    aliases: ["insta", "ig post", "reel"],
    quick: ["Create a post with an image of…", "How did my last posts perform?", "Show new comments on my posts", "Write a caption for…", "Post every morning at 9"],
  },
  linkedin: {
    aliases: ["linked in"],
    quick: ["Write a LinkedIn post about…", "Post an update about our launch", "Turn my latest news into a post", "Post every Monday at 10"],
  },
  twitter: {
    aliases: ["tweet", "x.com", "post on x"],
    quick: ["Write a post about…", "Show my latest posts", "Reply to my latest mention", "Post a thread about…"],
  },
  facebook: {
    aliases: ["fb", "facebook page"],
    quick: ["Post an update to my Page", "How are my Page posts doing?", "Show recent comments on my Page"],
  },
  youtube: {
    aliases: ["video", "channel"],
    quick: ["How is my channel doing?", "Show my latest videos", "Find videos about…", "Summarise comments on my latest video"],
  },
  reddit: {
    aliases: ["subreddit"],
    quick: ["What's trending in r/…?", "Write a post for r/…", "Show my recent posts"],
  },
  slack: {
    aliases: ["channel message"],
    quick: ["Summarise unread messages", "Send a message to #…", "What did I miss today?"],
  },
};

export function appInfo(slug: string, name: string): AppInfo {
  return (
    INFO[slug] ?? {
      aliases: [],
      quick: [`What's new in my ${name}?`, `Show my latest ${name} activity`, `What can you do in ${name}?`],
    }
  );
}

/** Words that mean this app, lowercased (name, slug, aliases). */
export function appKeywords(slug: string, name: string) {
  return Array.from(new Set([slug, name, ...appInfo(slug, name).aliases].map((w) => w.toLowerCase()).filter((w) => w.length >= 3)));
}

export function mentionsApp(text: string, keywords: string[]) {
  const lower = text.toLowerCase();
  return keywords.some((k) => lower.includes(k));
}

/** "Ran INSTAGRAM_CREATE_MEDIA_CONTAINER" → "Create media container". */
export function actionTitle(label: string, slug: string) {
  const raw = label.replace(/^(Ran|Could not run)\s+/, "");
  if (!/^[A-Z0-9_]+$/.test(raw)) return raw;
  const words = raw.replace(new RegExp(`^${slug.toUpperCase()}_`), "").toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
