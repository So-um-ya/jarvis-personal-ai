import type { AgentKind, WorkflowMode } from "@/types/database";

/**
 * Ready-made workflows. A template is a fixed plan of agent steps with
 * {{placeholders}} filled from a few inputs, so it skips the planner: the
 * user (or Jarvis, by voice) picks one, fills the inputs, edits the steps if
 * they like, and runs it. Shared by the server, the gallery and Jarvis.
 */

export type TemplateCategory = "social" | "content" | "inbox" | "research";

export const TEMPLATE_CATEGORIES: Record<TemplateCategory, string> = {
  social: "Social media",
  content: "Content",
  inbox: "Email & productivity",
  research: "Research",
};

export interface TemplateInput {
  key: string;
  label: string;
  /** text: one line · long: paragraph · choice: one of options · file: one of the user's files */
  kind: "text" | "long" | "choice" | "file";
  required: boolean;
  placeholder?: string;
  help?: string;
  options?: string[];
  /** For file inputs: restrict to images. */
  accept?: "image" | "any";
  /** Used when an optional input is left empty. */
  fallback?: string;
}

export interface TemplateStep {
  agent: AgentKind;
  title: string;
  instructions: string;
}

export interface WorkflowTemplate {
  id: string;
  name: string;
  description: string;
  category: TemplateCategory;
  /** App slugs the publisher steps use; they must be connected for those steps. */
  apps: string[];
  mode: WorkflowMode;
  inputs: TemplateInput[];
  steps: TemplateStep[];
  /** Extra words for matching what the user says ("the newsletter one"). */
  keywords: string[];
  /** Custom templates are saved by the user; built-ins ship with Jarvis. */
  custom?: boolean;
  createdAt?: string;
}

export const MAX_WORKFLOW_STEPS = 12;

const TOPIC = (placeholder: string, label = "Topic"): TemplateInput => ({ key: "topic", label, kind: "text", required: true, placeholder });
const TONE: TemplateInput = {
  key: "tone",
  label: "Tone",
  kind: "choice",
  required: false,
  options: ["Friendly and confident", "Professional", "Playful", "Bold and punchy", "Inspirational", "Educational"],
  fallback: "Friendly and confident",
};

export const BUILT_IN_TEMPLATES: WorkflowTemplate[] = [
  {
    id: "instagram-photo-post",
    name: "Instagram post from your photo",
    description: "Restyles one of your photos, writes the caption and hashtags, then posts it to Instagram once you approve.",
    category: "social",
    apps: ["instagram"],
    mode: "ask_publish",
    keywords: ["instagram", "insta", "ig", "photo", "picture", "image", "post", "caption"],
    inputs: [
      { key: "photo", label: "Photo", kind: "file", accept: "image", required: true, help: "Upload it on the Files page or here." },
      { key: "about", label: "What it's about", kind: "long", required: false, placeholder: "e.g. Our new summer menu launches Friday", fallback: "Infer it from the photo" },
      { key: "look", label: "Look", kind: "text", required: false, placeholder: "e.g. warm, cinematic, film grain", fallback: "Clean, bright and natural, true to the original" },
      TONE,
    ],
    steps: [
      {
        agent: "image",
        title: "Restyle the photo",
        instructions:
          "Edit the user's photo {{photo}} for Instagram. Look: {{look}}. Keep the subject recognisable and the result natural; improve light, colour and composition. Portrait 1024x1536 output. Context: {{about}}.",
      },
      {
        agent: "copywriter",
        title: "Write the caption",
        instructions:
          "Write an Instagram caption for the edited image from the previous step. About: {{about}}. Tone: {{tone}}. Hook in the first line, 2–4 short lines, a clear call to action, then 8–12 relevant hashtags.",
      },
      { agent: "publisher", title: "Post to Instagram", instructions: "Publish the edited image with the caption to the user's Instagram account." },
    ],
  },
  {
    id: "instagram-ai-post",
    name: "Instagram post with an AI image",
    description: "Generates an on-brand image from your idea, writes the caption, and posts it to Instagram after your approval.",
    category: "social",
    apps: ["instagram"],
    mode: "ask_publish",
    keywords: ["instagram", "insta", "ig", "ai image", "generate", "graphic", "post"],
    inputs: [
      TOPIC("e.g. 5 tips for better sleep", "Post idea"),
      { key: "style", label: "Visual style", kind: "text", required: false, placeholder: "e.g. pastel 3D illustration", fallback: "Modern, clean and eye-catching with a bold focal point" },
      TONE,
    ],
    steps: [
      {
        agent: "image",
        title: "Create the image",
        instructions: "Create a square 1024x1024 Instagram image about: {{topic}}. Style: {{style}}. Keep any on-image text to a few words.",
      },
      {
        agent: "copywriter",
        title: "Write the caption",
        instructions: "Write an Instagram caption about {{topic}} that matches the image. Tone: {{tone}}. Strong first line, short paragraphs, a call to action, then 8–12 relevant hashtags.",
      },
      { agent: "publisher", title: "Post to Instagram", instructions: "Publish the image with the caption to the user's Instagram account." },
    ],
  },
  {
    id: "linkedin-news-post",
    name: "LinkedIn post from this week's news",
    description: "Researches the latest news in your field and turns it into a thoughtful LinkedIn post, published after your approval.",
    category: "social",
    apps: ["linkedin"],
    mode: "ask_publish",
    keywords: ["linkedin", "news", "thought leadership", "industry", "weekly", "post"],
    inputs: [
      TOPIC("e.g. AI in healthcare", "Industry or topic"),
      { key: "angle", label: "Your angle", kind: "long", required: false, placeholder: "e.g. What it means for small clinics", fallback: "Practical takeaways for professionals in this field" },
      TONE,
    ],
    steps: [
      {
        agent: "research",
        title: "Research this week's news",
        instructions: "Find the 3–5 most important news stories from the past 7 days about {{topic}}. For each: what happened, why it matters, and the source URL. Prefer credible, recent sources.",
      },
      {
        agent: "copywriter",
        title: "Write the LinkedIn post",
        instructions: "Write a LinkedIn post based on the research. Angle: {{angle}}. Tone: {{tone}}. Open with a hook, give 3 skimmable insights, end with a question to drive comments, then 3–5 hashtags. Under 1,300 characters.",
      },
      { agent: "publisher", title: "Post to LinkedIn", instructions: "Publish the post to the user's LinkedIn profile." },
    ],
  },
  {
    id: "launch-announcement",
    name: "Launch announcement on LinkedIn and X",
    description: "Creates a launch banner, writes a LinkedIn post and an X post, and publishes each after you approve it.",
    category: "social",
    apps: ["linkedin", "twitter"],
    mode: "ask_publish",
    keywords: ["launch", "announcement", "announce", "product", "feature", "release", "linkedin", "twitter", "x"],
    inputs: [
      { key: "launch", label: "What you're launching", kind: "long", required: true, placeholder: "e.g. Dark mode and offline sync in our app, available today" },
      { key: "link", label: "Link", kind: "text", required: false, placeholder: "https://…", fallback: "No link" },
      TONE,
    ],
    steps: [
      {
        agent: "image",
        title: "Create the launch banner",
        instructions: "Create a landscape 1536x1024 launch banner for: {{launch}}. Modern, bold and minimal with one clear focal point and at most 4 words of on-image text.",
      },
      {
        agent: "copywriter",
        title: "Write the posts",
        instructions:
          "Write two posts announcing: {{launch}}. Link: {{link}}. Tone: {{tone}}. Give a section \"LinkedIn:\" (hook, what's new, why it matters, call to action, 3 hashtags) and a section \"X:\" (max 280 characters including the link).",
      },
      { agent: "publisher", title: "Post to LinkedIn", instructions: "Publish the LinkedIn section with the banner image to the user's LinkedIn profile." },
      { agent: "publisher", title: "Post to X", instructions: "Publish the X section with the banner image to the user's X (Twitter) account." },
    ],
  },
  {
    id: "x-thread-from-article",
    name: "X thread from an article",
    description: "Reads an article or blog post and turns it into a punchy X thread, posted after your approval.",
    category: "social",
    apps: ["twitter"],
    mode: "ask_publish",
    keywords: ["twitter", "x", "thread", "tweet", "article", "blog", "url", "link"],
    inputs: [
      { key: "url", label: "Article URL", kind: "text", required: true, placeholder: "https://…" },
      { key: "length", label: "Thread length", kind: "choice", required: false, options: ["5 posts", "7 posts", "10 posts"], fallback: "7 posts" },
      TONE,
    ],
    steps: [
      { agent: "research", title: "Read the article", instructions: "Open and read {{url}} in full. Extract the main argument, the key points, any striking facts or numbers, and memorable quotes." },
      {
        agent: "copywriter",
        title: "Write the thread",
        instructions:
          "Write an X thread of {{length}} from the article. Tone: {{tone}}. Post 1 is a hook that makes people want to read on; each post under 280 characters and numbered (1/, 2/…); the last post links to {{url}}. Put each post on its own line separated by a blank line.",
      },
      { agent: "publisher", title: "Post the thread to X", instructions: "Publish the thread to the user's X (Twitter) account, each post as a reply to the previous one." },
    ],
  },
  {
    id: "repurpose-everywhere",
    name: "One idea, every platform",
    description: "Turns one idea into an image plus tailored posts for Instagram, LinkedIn and X, each published after your approval.",
    category: "social",
    apps: ["instagram", "linkedin", "twitter"],
    mode: "ask_publish",
    keywords: ["repurpose", "everywhere", "all platforms", "cross post", "multi", "social", "instagram", "linkedin", "x"],
    inputs: [{ key: "idea", label: "Your idea", kind: "long", required: true, placeholder: "e.g. Why we switched to a 4-day work week" }, TONE],
    steps: [
      { agent: "image", title: "Create the image", instructions: "Create a square 1024x1024 image that captures this idea: {{idea}}. Clean, bold, works on every platform; minimal on-image text." },
      {
        agent: "copywriter",
        title: "Write the posts",
        instructions: "Write posts about: {{idea}}. Tone: {{tone}}. Give sections \"Instagram:\" (caption + 8–12 hashtags), \"LinkedIn:\" (professional, skimmable, 3–5 hashtags) and \"X:\" (max 280 characters).",
      },
      { agent: "publisher", title: "Post to Instagram", instructions: "Publish the image with the Instagram section to the user's Instagram account." },
      { agent: "publisher", title: "Post to LinkedIn", instructions: "Publish the image with the LinkedIn section to the user's LinkedIn profile." },
      { agent: "publisher", title: "Post to X", instructions: "Publish the image with the X section to the user's X (Twitter) account." },
    ],
  },
  {
    id: "blog-article",
    name: "Blog article with cover image",
    description: "Researches a topic, writes a well-structured article and creates a cover image. Everything is saved to your Files.",
    category: "content",
    apps: [],
    mode: "ask_publish",
    keywords: ["blog", "article", "seo", "write", "long form", "cover"],
    inputs: [
      TOPIC("e.g. How to start composting at home"),
      { key: "keywords", label: "Keywords", kind: "text", required: false, placeholder: "e.g. home composting, compost bin", fallback: "Choose natural keywords for the topic" },
      { key: "length", label: "Length", kind: "choice", required: false, options: ["600 words", "1,000 words", "1,500 words"], fallback: "1,000 words" },
      TONE,
    ],
    steps: [
      { agent: "research", title: "Research the topic", instructions: "Research {{topic}}: key facts, common questions people ask, and expert tips, with source URLs." },
      {
        agent: "copywriter",
        title: "Write the article",
        instructions:
          "Write a {{length}} blog article on {{topic}} using the research. Keywords: {{keywords}}. Tone: {{tone}}. Include a title, an intro, H2 sections, a short FAQ and a conclusion. Save it with create_file as a Markdown file named after the title, and return the article.",
      },
      { agent: "image", title: "Create the cover image", instructions: "Create a landscape 1536x1024 cover image for the article about {{topic}}. Editorial, high quality, no text." },
    ],
  },
  {
    id: "youtube-summary",
    name: "YouTube video summary",
    description: "Watches a YouTube video's page and transcript and saves a clear summary with key points to your Files.",
    category: "content",
    apps: [],
    mode: "auto",
    keywords: ["youtube", "video", "summary", "summarise", "summarize", "notes", "transcript"],
    inputs: [
      { key: "url", label: "Video URL", kind: "text", required: true, placeholder: "https://youtube.com/watch?v=…" },
      { key: "focus", label: "Focus on", kind: "text", required: false, placeholder: "e.g. actionable tips only", fallback: "The main ideas and practical takeaways" },
    ],
    steps: [
      {
        agent: "research",
        title: "Read the video",
        instructions: "Open {{url}}. Read the title, description, chapters and the transcript if available (open the transcript panel or use a transcript site). Capture the key points with timestamps.",
      },
      {
        agent: "copywriter",
        title: "Write the summary",
        instructions: "Write a summary of the video. Focus: {{focus}}. A 2-sentence TL;DR, 5–8 key points with timestamps, and 3 takeaways. Save it with create_file as a Markdown file and return it.",
      },
    ],
  },
  {
    id: "news-digest-email",
    name: "News digest to your inbox",
    description: "Researches the latest news on any topic and emails you a short, skimmable digest.",
    category: "research",
    apps: ["gmail"],
    mode: "ask_publish",
    keywords: ["news", "digest", "email", "summary", "inbox", "daily", "weekly", "brief"],
    inputs: [
      TOPIC("e.g. AI and robotics"),
      { key: "period", label: "Period", kind: "choice", required: false, options: ["Today", "The past 7 days", "The past 30 days"], fallback: "The past 7 days" },
    ],
    steps: [
      { agent: "research", title: "Research the news", instructions: "Find the most important news about {{topic}} from {{period}}. For each story: the headline, what happened, why it matters, and the source URL." },
      {
        agent: "copywriter",
        title: "Write the digest",
        instructions: "Write an email digest of the news. Subject line on the first line as \"Subject: …\". Then a one-line overview and 5 bullets (bold headline, one sentence, source link).",
      },
      { agent: "publisher", title: "Email the digest to me", instructions: "Send the digest with Gmail to the user's own address (look it up with the Gmail profile action). Use the subject line from the digest." },
    ],
  },
  {
    id: "competitor-snapshot",
    name: "Competitor snapshot",
    description: "Researches your competitors' offers, pricing and recent moves and saves a comparison report to your Files.",
    category: "research",
    apps: [],
    mode: "auto",
    keywords: ["competitor", "competitors", "competition", "market", "pricing", "compare", "analysis", "report"],
    inputs: [
      { key: "competitors", label: "Competitors", kind: "long", required: true, placeholder: "e.g. Notion, Coda, Obsidian" },
      { key: "you", label: "Your product", kind: "text", required: false, placeholder: "e.g. A note-taking app for students", fallback: "Not specified" },
    ],
    steps: [
      {
        agent: "research",
        title: "Research the competitors",
        instructions: "For each of these competitors: {{competitors}}, find their positioning, main features, pricing, target customers and any news from the last 90 days. Use their websites and credible sources, with URLs.",
      },
      {
        agent: "copywriter",
        title: "Write the comparison report",
        instructions:
          "Write a competitor snapshot from the research for: {{you}}. Include a comparison table (features, pricing, audience), each competitor's strengths and weaknesses, and 3–5 opportunities. Save it with create_file as a Markdown file and return it.",
      },
    ],
  },
  {
    id: "daily-briefing",
    name: "Daily briefing",
    description: "Reviews today's calendar and your important unread email, then emails you a short plan for the day.",
    category: "inbox",
    apps: ["googlecalendar", "gmail"],
    mode: "auto",
    keywords: ["daily", "briefing", "morning", "agenda", "calendar", "schedule", "today", "plan"],
    inputs: [{ key: "focus", label: "Anything to prioritise", kind: "text", required: false, placeholder: "e.g. the investor meeting", fallback: "Nothing specific" }],
    steps: [
      {
        agent: "assistant",
        title: "Check calendar and inbox",
        instructions: "Using the user's connected Google Calendar and Gmail: list today's events (time, title, attendees) and the unread emails from the last 24 hours that look important or need a reply (sender, subject, one-line gist).",
      },
      {
        agent: "copywriter",
        title: "Write the briefing",
        instructions: "Write a short daily briefing: \"Subject: Your day, <date>\" on the first line, then today's schedule, emails that need attention, and the top 3 priorities. Priority: {{focus}}.",
      },
      { agent: "publisher", title: "Email the briefing to me", instructions: "Send the briefing with Gmail to the user's own address (look it up with the Gmail profile action)." },
    ],
  },
  {
    id: "inbox-reply-drafts",
    name: "Draft replies to my inbox",
    description: "Finds unread emails that need an answer and saves ready-to-send reply drafts in Gmail. Nothing is sent.",
    category: "inbox",
    apps: ["gmail"],
    mode: "ask_publish",
    keywords: ["inbox", "reply", "replies", "email", "drafts", "gmail", "respond", "triage"],
    inputs: [
      { key: "count", label: "How many emails", kind: "choice", required: false, options: ["5", "10", "20"], fallback: "10" },
      { key: "tone", label: "Tone", kind: "choice", required: false, options: ["Friendly", "Professional", "Brief"], fallback: "Friendly and professional" },
    ],
    steps: [
      {
        agent: "assistant",
        title: "Find emails that need a reply",
        instructions: "Read the user's unread Gmail from the last 3 days and pick up to {{count}} that need a personal reply (skip newsletters, notifications and receipts). For each: thread id, sender, subject and what they're asking.",
      },
      { agent: "copywriter", title: "Write the replies", instructions: "Write a reply for each email. Tone: {{tone}}. Answer what they asked, keep it short, and sign off with the user's first name. Label each reply with the thread id." },
      { agent: "publisher", title: "Save replies as Gmail drafts", instructions: "Save each reply as a Gmail draft in its original thread. Do not send anything." },
    ],
  },
  {
    id: "file-summary-email",
    name: "Summarise a file and email it",
    description: "Reads one of your files (PDF, doc, slides, sheet), writes a clear summary, and emails it to anyone you choose.",
    category: "inbox",
    apps: ["gmail"],
    mode: "ask_publish",
    keywords: ["summarise", "summarize", "summary", "file", "document", "pdf", "report", "email", "send"],
    inputs: [
      { key: "file", label: "File", kind: "file", accept: "any", required: true },
      { key: "to", label: "Send to", kind: "text", required: true, placeholder: "name@company.com" },
      { key: "focus", label: "Focus on", kind: "text", required: false, placeholder: "e.g. budget and deadlines", fallback: "The key points, decisions and next steps" },
    ],
    steps: [
      { agent: "assistant", title: "Read and summarise the file", instructions: "Read all of the user's file {{file}}. Summarise it, focusing on: {{focus}}. Include key numbers and dates." },
      { agent: "copywriter", title: "Write the email", instructions: "Write a concise email to {{to}} sharing the summary: \"Subject: …\" on the first line, a one-line intro, the summary as bullets, and a friendly sign-off with the user's first name." },
      { agent: "publisher", title: "Send the email", instructions: "Send the email with Gmail to {{to}}, using the subject line from the draft." },
    ],
  },
  {
    id: "meeting-notes-notion",
    name: "Meeting notes to Notion",
    description: "Turns a recording or rough notes into clean meeting notes with decisions and action items, saved as a Notion page.",
    category: "inbox",
    apps: ["notion"],
    mode: "ask_publish",
    keywords: ["meeting", "notes", "minutes", "notion", "action items", "recording", "transcript"],
    inputs: [
      { key: "file", label: "Recording or notes", kind: "file", accept: "any", required: true },
      { key: "meeting", label: "Meeting name", kind: "text", required: false, placeholder: "e.g. Weekly product sync", fallback: "Name it from the content" },
    ],
    steps: [
      { agent: "assistant", title: "Read the meeting", instructions: "Read the user's file {{file}} in full. Extract attendees, topics discussed, decisions, and action items with owners and due dates." },
      {
        agent: "copywriter",
        title: "Write the meeting notes",
        instructions: "Write clean meeting notes titled {{meeting}}: date, attendees, summary, decisions, and an action-item checklist (owner, due date). Use headings and bullets.",
      },
      { agent: "publisher", title: "Create the Notion page", instructions: "Create a new page in the user's Notion with the meeting notes, using the title from the notes." },
    ],
  },
  {
    id: "newsletter-draft",
    name: "Weekly newsletter draft",
    description: "Researches the week's highlights for your audience and saves a ready-to-send newsletter in your Gmail drafts.",
    category: "content",
    apps: ["gmail"],
    mode: "ask_publish",
    keywords: ["newsletter", "weekly", "email", "audience", "subscribers", "draft", "roundup"],
    inputs: [
      TOPIC("e.g. Remote work and productivity"),
      { key: "audience", label: "Audience", kind: "text", required: false, placeholder: "e.g. startup founders", fallback: "Curious professionals" },
      TONE,
    ],
    steps: [
      { agent: "research", title: "Research the week", instructions: "Find this week's 4–6 most interesting stories, tools or ideas about {{topic}} for {{audience}}, with source URLs." },
      {
        agent: "copywriter",
        title: "Write the newsletter",
        instructions: "Write a newsletter for {{audience}} about {{topic}}. Tone: {{tone}}. \"Subject: …\" on the first line, a short personal intro, one section per story (headline, 2–3 sentences, link), and a sign-off.",
      },
      { agent: "publisher", title: "Save to Gmail drafts", instructions: "Save the newsletter as a Gmail draft addressed to the user's own address (look it up with the Gmail profile action). Do not send it." },
    ],
  },
];


const STOP = new Set(["the", "a", "an", "and", "or", "to", "my", "me", "for", "of", "on", "in", "with", "template", "templates", "workflow", "one", "please", "pick", "use", "go", "set", "up"]);
const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w));

/**
 * Ranks templates against what the user said ("the LinkedIn news one").
 * Name words count most, then keywords and the description.
 */
export function rankTemplates(query: string, templates: WorkflowTemplate[]) {
  const q = query.trim().toLowerCase();
  const terms = words(query);
  return templates
    .map((template) => {
      if (template.id === q || template.name.toLowerCase() === q) return { template, score: 1000 };
      const name = words(template.name);
      const keywords = template.keywords.flatMap(words);
      const description = words(template.description);
      let score = 0;
      for (const term of terms) {
        const stem = term.replace(/s$/, "");
        if (name.some((w) => w === term || w.replace(/s$/, "") === stem)) score += 4;
        else if (name.some((w) => w.startsWith(stem) && stem.length >= 3)) score += 2;
        if (keywords.some((w) => w === term || w.replace(/s$/, "") === stem)) score += 2;
        if (description.includes(term)) score += 1;
      }
      return { template, score: terms.length ? score / Math.sqrt(terms.length) : 0 };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}
