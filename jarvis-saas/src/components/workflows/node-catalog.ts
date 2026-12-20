import type { AgentKind } from "@/types/database";

/**
 * What the node picker offers: starting points for a new step. Each one is a
 * prefilled agent step the user can adjust before adding it. App actions are
 * offered for every app configured on the server (Composio toolkits); apps
 * without presets get generic read/act actions, so nothing is limited to
 * this list.
 */
export interface NodePreset {
  id: string;
  label: string;
  description: string;
  agent: AgentKind;
  title: string;
  instructions: string;
  /** Opens the schedule field. */
  schedule?: boolean;
}

export const AGENT_PRESETS: Record<Exclude<AgentKind, "publisher">, NodePreset[]> = {
  research: [
    {
      id: "research-web",
      label: "Research the web",
      description: "Search, read sources and summarise with links",
      agent: "research",
      title: "Research the topic",
      instructions: "Research <topic>. Read the best recent, credible sources and summarise the key facts, figures and trends, with source URLs.",
    },
    {
      id: "research-page",
      label: "Read a web page",
      description: "Open a URL and pull out what matters",
      agent: "research",
      title: "Read the page",
      instructions: "Open <URL> and read it in full. Extract the main points, key facts and any quotes worth using.",
    },
  ],
  image: [
    {
      id: "image-create",
      label: "Create an image",
      description: "Generate a new image from a description",
      agent: "image",
      title: "Create the image",
      instructions: "Create a <square 1024x1024 | portrait 1024x1536 | landscape 1536x1024> image of <subject>. Style: <style>. Keep on-image text to a few words.",
    },
    {
      id: "image-edit",
      label: "Edit my photo",
      description: "Restyle or improve one of your images",
      agent: "image",
      title: "Edit the photo",
      instructions: "Edit the user's photo <file name> to look <warm, cinematic…>. Keep the subject recognisable and the result natural.",
    },
  ],
  copywriter: [
    {
      id: "copy-post",
      label: "Write a social post",
      description: "Captions, posts and hashtags per platform",
      agent: "copywriter",
      title: "Write the post",
      instructions: "Write a <platform> post about the results of the previous steps. Tone: <tone>. Strong hook, short lines, a call to action and relevant hashtags.",
    },
    {
      id: "copy-email",
      label: "Write an email",
      description: "A ready-to-send email with subject line",
      agent: "copywriter",
      title: "Write the email",
      instructions: "Write an email to <recipient> about <subject>, using the previous steps. \"Subject: …\" on the first line, then a short, friendly email signed with the user's first name.",
    },
    {
      id: "copy-article",
      label: "Write an article",
      description: "Long-form content saved to your Files",
      agent: "copywriter",
      title: "Write the article",
      instructions: "Write a <length> article about <topic> using the previous steps: title, intro, sections and conclusion. Save it with create_file as a Markdown file.",
    },
  ],
  assistant: [
    {
      id: "assistant-files",
      label: "Analyse my files",
      description: "Read documents, sheets and recordings",
      agent: "assistant",
      title: "Analyse the file",
      instructions: "Read the user's file <file name> in full and <summarise it | extract the numbers | list the action items>.",
    },
    {
      id: "assistant-summary",
      label: "Summarise results",
      description: "Combine what earlier steps produced",
      agent: "assistant",
      title: "Summarise the results",
      instructions: "Summarise what the previous steps produced into a short, clear brief with the key points and next steps.",
    },
  ],
};

export const SCHEDULE_PRESET: NodePreset = {
  id: "schedule",
  label: "Schedule a step",
  description: "Run the next action at a set date and time",
  agent: "publisher",
  title: "Publish at the scheduled time",
  instructions: "At the scheduled time, publish the content from the previous steps to <app>.",
  schedule: true,
};

type Action = { label: string; description: string; write: boolean; title: string; instructions: string };

const write = (label: string, description: string, title: string, instructions: string): Action => ({ label, description, write: true, title, instructions });
const read = (label: string, description: string, title: string, instructions: string): Action => ({ label, description, write: false, title, instructions });

/** Common actions for well-known apps. Any other app gets the generic pair below. */
const APP_ACTIONS: Record<string, (name: string) => Action[]> = {
  instagram: () => [
    write("Post a photo", "Image + caption to your feed", "Post to Instagram", "Publish the image and caption from the previous steps to the user's Instagram account."),
    read("Read my posts and insights", "Recent posts, likes and comments", "Check Instagram performance", "Using the user's Instagram, get their recent posts with likes, comments and reach, and summarise what performed best."),
  ],
  linkedin: () => [
    write("Publish a post", "Text or image post to your profile", "Post to LinkedIn", "Publish the LinkedIn post (and image, if any) from the previous steps to the user's LinkedIn profile."),
  ],
  twitter: () => [
    write("Post on X", "A single post, with an image if any", "Post to X", "Publish the X post (and image, if any) from the previous steps to the user's X (Twitter) account."),
    write("Post a thread", "Each part as a reply to the last", "Post the thread to X", "Publish the thread from the previous steps to the user's X account, each post as a reply to the previous one."),
    read("Read my mentions", "Recent replies and mentions", "Check X mentions", "Using the user's X account, get recent mentions and replies and summarise anything that needs a response."),
  ],
  facebook: () => [write("Post to my Page", "Text or image post", "Post to Facebook", "Publish the Facebook post (and image, if any) from the previous steps to the user's Facebook Page.")],
  reddit: () => [
    write("Submit a post", "To a subreddit you choose", "Post to Reddit", "Submit the post from the previous steps to r/<subreddit> on the user's Reddit account."),
    read("Search Reddit", "Find discussions on a topic", "Search Reddit", "Search Reddit for recent discussions about <topic> and summarise the main opinions with links."),
  ],
  gmail: () => [
    write("Send an email", "Send from your Gmail", "Send the email", "Send the email from the previous steps with Gmail to <recipient>, using its subject line."),
    write("Save as a draft", "Nothing is sent", "Save to Gmail drafts", "Save the email from the previous steps as a Gmail draft to <recipient>. Do not send it."),
    write("Email it to me", "Send the results to yourself", "Email the results to me", "Send the results of the previous steps with Gmail to the user's own address (look it up with the Gmail profile action)."),
    read("Read my inbox", "Find and summarise emails", "Read my inbox", "Using the user's Gmail, find <unread emails from the last 24 hours | emails from …> and summarise each: sender, subject and what they need."),
  ],
  googlecalendar: () => [
    write("Create an event", "Add a meeting or reminder", "Add to Google Calendar", "Create a Google Calendar event: <title> on <date and time>, <duration>, inviting <guests>. Use details from the previous steps."),
    read("Read my schedule", "Events for a day or week", "Check my calendar", "Using the user's Google Calendar, list the events for <today | this week> with times, titles and attendees."),
  ],
  googledrive: () => [
    write("Save a file to Drive", "Upload a file the workflow made", "Save to Google Drive", "Upload the file from the previous steps to the user's Google Drive <folder>."),
    read("Find files", "Search your Drive", "Find in Google Drive", "Search the user's Google Drive for <what> and list the matching files with links."),
  ],
  googledocs: () => [
    write("Create a document", "A new Google Doc with the content", "Create a Google Doc", "Create a new Google Doc titled <title> containing the content from the previous steps."),
    read("Read a document", "Pull text from a Doc", "Read the Google Doc", "Open the user's Google Doc <title or link> and extract <what you need>."),
  ],
  googlesheets: () => [
    write("Add rows to a sheet", "Append data to a spreadsheet", "Update the Google Sheet", "Add the results from the previous steps as new rows in the user's Google Sheet <name>, matching its columns."),
    read("Read a sheet", "Get data from a spreadsheet", "Read the Google Sheet", "Read the user's Google Sheet <name> and <summarise it | find …>."),
  ],
  notion: () => [
    write("Create a page", "A new page with the content", "Create a Notion page", "Create a new page in the user's Notion <under page …> with the content from the previous steps."),
    write("Add to a database", "A new row in a Notion database", "Add to the Notion database", "Add an entry to the user's Notion database <name> using the results of the previous steps."),
    read("Search my workspace", "Find pages and notes", "Search Notion", "Search the user's Notion for <what> and summarise the relevant pages."),
  ],
  youtube: () => [
    read("Read a video", "Details, stats and comments", "Read the YouTube video", "Using YouTube, get the details, stats and top comments for <video URL> and summarise them."),
    read("Find videos", "Search YouTube", "Search YouTube", "Search YouTube for <topic> and list the most relevant recent videos with links."),
  ],
  slack: () => [
    write("Send a message", "To a channel or person", "Send a Slack message", "Send the message from the previous steps to <#channel or person> in Slack."),
    read("Read a channel", "Recent messages", "Read Slack", "Read the latest messages in <#channel> and summarise anything important."),
  ],
};

function genericActions(name: string): Action[] {
  return [
    write(`Do something in ${name}`, "Create, send, post or update", `Use ${name}`, `In the user's ${name}, <describe exactly what to create, send or update>, using the results of the previous steps.`),
    read(`Read from ${name}`, "Look things up, read-only", `Read from ${name}`, `Using the user's ${name}, find <what you need> and summarise it.`),
  ];
}

/** Steps the picker offers for one app. Writing goes to the Publisher, reading to the Assistant. */
export function appPresets(slug: string, name: string): NodePreset[] {
  const actions = APP_ACTIONS[slug]?.(name) ?? genericActions(name);
  return actions.map((action, index) => ({
    id: `${slug}-${index}`,
    label: action.label,
    description: action.description,
    agent: action.write ? "publisher" : "assistant",
    title: action.title,
    instructions: `${action.instructions} (App: ${name}, ${slug}.)`,
  }));
}
