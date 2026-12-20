import type { ConversationMode, MessageRole, MessageSource, RealtimeVoice, TurnEagerness } from "@/lib/constants";

// Shapes returned by the JSON API. Kept separate from database rows so the
// storage layer can change without breaking the client.

export interface Conversation {
  id: string;
  title: string | null;
  status: "active" | "archived";
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  source: MessageSource;
  createdAt: string;
  /** Tool activity that produced this assistant message. */
  tools?: ToolStep[];
}

export type ToolKind = "search" | "browse" | "apps" | "files" | "workflow";

/** A file in the user's library, without its extracted content. */
export interface UserFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: import("./database").FileKind;
  status: import("./database").FileStatus;
  source: "upload" | "assistant";
  contentChars: number;
  note: string | null;
  createdAt: string;
}

export interface FileUploadTicket {
  file: UserFile;
  uploadUrl: string;
}

/** One visible step of tool use, e.g. "Searched the web for …". */
export interface ToolStep {
  id: string;
  name: string;
  kind: ToolKind;
  label: string;
  detail?: string;
  status: "running" | "done" | "error";
  /** Something the step created that the UI can show: a workflow card, or a preview of what was written. */
  ref?: { type: "workflow"; id: string } | PreviewRef;
}

/** Something Jarvis wrote in an app, shown in the in-app preview window. */
export interface PreviewRef {
  type: "preview";
  app: string;
  kind: "document" | "sheet" | "drive_file" | "notion_page" | "email" | "event" | "post" | "link";
  id?: string;
  url?: string;
  title?: string;
  /** Content already known from the action itself (an email's body, an event's times). */
  fields?: Record<string, string>;
  body?: string;
}

/** What the preview window shows, read back from the app. */
export interface PreviewContent {
  title: string;
  url: string | null;
  /** document/notion text, email body */
  text?: string;
  /** sheet values */
  rows?: string[][];
  /** short labelled facts (To, Subject, When…) */
  fields?: Record<string, string>;
  /** a public post or video that can be embedded */
  embedUrl?: string;
  imageUrl?: string;
  note?: string;
}

/** The user's live cloud browser, as shown in the in-chat browser window. */
export interface BrowserView {
  sessionId: string;
  liveUrl: string;
  pageUrl: string | null;
  title: string | null;
}

export interface ToolExecutionResponse {
  output: string;
  step: ToolStep;
  browser: BrowserView | null;
}

/** NDJSON events streamed by the text reply endpoint. */
export type ReplyEvent =
  | { type: "text"; delta: string }
  | { type: "tool"; step: ToolStep }
  | { type: "browser"; view: BrowserView }
  | { type: "error"; message: string };

export type ConnectionStatus = "connected" | "pending" | "expired" | "disconnected";

export const APP_GROUPS = ["Google Workspace", "Productivity", "Social media", "Other apps"] as const;
export type AppGroup = (typeof APP_GROUPS)[number];

export interface AppIntegration {
  slug: string;
  group: AppGroup;
  name: string;
  description: string | null;
  logo: string | null;
  status: ConnectionStatus;
  connectionId: string | null;
  connectedAt: string | null;
}

export interface ConversationWithMessages extends Conversation {
  messages: Message[];
}

export interface AssistantSettings {
  assistantName: string;
  assistantInstructions: string;
  voice: RealtimeVoice;
  realtimeModel: string;
  preferredMode: ConversationMode;
  autoGreet: boolean;
  turnEagerness: TurnEagerness;
  browserEnabled: boolean;
  appsEnabled: boolean;
  /** Ask before actions that change data in connected apps. */
  confirmActions: boolean;
}

/** Server defaults and allowed choices for the settings form. */
export interface SettingsOptions {
  defaults: AssistantSettings;
  realtimeModels: string[];
  turnDetection: "semantic_vad" | "server_vad";
}

export interface Profile {
  id: string;
  email: string | null;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface RealtimeSessionResponse {
  clientSecret: string;
  expiresAt: number;
  callsUrl: string;
  model: string;
  voice: string;
  /** Instructions for the opening line, or null when auto-greet is off. */
  greeting: string | null;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export type NetworkNodeStatus = "active" | "available" | "off";

/** One capability or app around Jarvis in the network view. */
export interface NetworkNode {
  /** Matches tool_events.node, e.g. "browser", "files", "gmail". */
  id: string;
  label: string;
  ring: "core" | "agent" | "app";
  icon: "voice" | "text" | "memory" | "files" | "browser" | "app" | "agent";
  logo: string | null;
  status: NetworkNodeStatus;
  /** Short status line, e.g. "Connected", "12 files", "Not configured". */
  detail: string;
  href: string;
  usesToday: number;
  lastUsedAt: string | null;
}

/** A moment of real activity, streamed to the network view. */
export interface ActivityEvent {
  id: string;
  node: string;
  label: string;
  status: "done" | "error";
  createdAt: string;
}

export interface StepOutput {
  text?: string;
  files?: { id: string; name: string; kind: import("./database").FileKind }[];
  links?: string[];
  tools?: ToolStep[];
  /** A "confirm" step the user approved to run. */
  confirmed?: boolean;
}

export interface WorkflowStep {
  id: string;
  position: number;
  agent: import("./database").AgentKind;
  title: string;
  instructions: string;
  approval: import("./database").StepApproval;
  status: import("./database").StepStatus;
  runAt: string | null;
  feedback: string | null;
  attempts: number;
  output: StepOutput;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface WorkflowSummary {
  id: string;
  title: string;
  request: string;
  mode: import("./database").WorkflowMode;
  status: import("./database").WorkflowStatus;
  summary: string | null;
  error: string | null;
  runAfter: string | null;
  conversationId: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  stepCount: number;
  completedSteps: number;
}

export interface WorkflowDetail extends WorkflowSummary {
  fileIds: string[];
  steps: WorkflowStep[];
}

/** The post-login overview: Jarvis, its agents and their live state. */
export interface OverviewResponse {
  assistant: { name: string; voice: string; model: string; voiceEnabled: boolean; webEnabled: boolean; appsEnabled: boolean };
  agents: { kind: import("./database").AgentKind; label: string; role: string; available: boolean; reason: string | null; working: string[]; done: number }[];
  workflows: { running: number; needsYou: number; completed: number; total: number };
}

/** A workflow that runs at a set time or on repeat. */
export interface ScheduleSummary {
  id: string;
  name: string;
  rule: import("@/lib/workflows/schedule-rules").ScheduleRule;
  /** e.g. "Every day at 09:00 (Europe/London)" */
  description: string;
  timezone: string;
  mode: import("./database").WorkflowMode;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastWorkflow: { id: string; title: string; status: string } | null;
  lastError: string | null;
  runCount: number;
  steps: { agent: import("./database").AgentKind; title: string }[] | null;
  request: string | null;
  createdAt: string;
}

/** Something Jarvis did in one app (from a chat, a call or a workflow). */
export interface AppActivityItem {
  id: string;
  at: string;
  title: string;
  detail: string | null;
  status: "done" | "error";
  source: { kind: "chat"; href: string } | { kind: "workflow"; href: string; title: string };
  ref: PreviewRef | null;
}

/** What Jarvis has read from a connected account (see lib/context/account-context). */
export interface AppSnapshotView {
  name: string;
  summary: string;
  profile: Record<string, string> | null;
  sections: { title: string; items: Record<string, string>[] }[];
  syncedAt: string;
  error: string | null;
}

/** Everything on an app's own page. */
export interface AppPageData {
  app: AppIntegration;
  snapshot: AppSnapshotView | null;
  /** Whether Jarvis keeps a live summary of this app (see account-context READERS). */
  syncs: boolean;
  usesToday: number;
  activity: AppActivityItem[];
  workflows: WorkflowSummary[];
  templates: { id: string; name: string; description: string; custom: boolean; steps: { agent: import("./database").AgentKind; title: string }[] }[];
  schedules: ScheduleSummary[];
  actions: { slug: string; name: string; description: string; readOnly: boolean }[];
  quick: string[];
}
