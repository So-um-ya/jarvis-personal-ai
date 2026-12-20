import type {
  AppIntegration,
  ApiErrorBody,
  BrowserView,
  AssistantSettings,
  Conversation,
  Message,
  Profile,
  RealtimeSessionResponse,
  ScheduleSummary,
  FileUploadTicket,
  ToolExecutionResponse,
  ToolStep,
  UserFile,
  WorkflowDetail,
  WorkflowSummary,
} from "@/types/api";
import type { ScheduleRule } from "@/lib/workflows/schedule-rules";
import type { WorkflowTemplate } from "@/lib/workflows/templates";
import type { AgentKind, WorkflowMode } from "@/types/database";

/** What a schedule runs. */
export type ScheduleSourceInput =
  | { steps: { agent: AgentKind; title: string; instructions: string }[] }
  | { request: string }
  | { workflowId: string }
  | { templateId: string; inputs: Record<string, string> };

export type WorkflowActionInput =
  | { action: "approve_plan"; mode?: WorkflowMode }
  | { action: "approve_step"; stepId?: string }
  | { action: "edit_step"; stepId: string; text: string }
  | { action: "regenerate_step"; stepId?: string; feedback: string }
  | { action: "skip_step"; stepId?: string }
  | { action: "set_mode"; mode: WorkflowMode }
  | { action: "retry" }
  | { action: "cancel" }
  | { action: "update_step"; stepId: string; agent?: AgentKind; title?: string; instructions?: string; runAt?: string | null }
  | { action: "add_step"; afterStepId: string | null; agent: AgentKind; title: string; instructions: string; runAt?: string | null }
  | { action: "remove_step"; stepId: string }
  | { action: "move_step"; stepId: string; direction: "up" | "down" }
  | { action: "rename"; title: string };

export class ClientApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function readError(response: Response): Promise<ClientApiError> {
  let body: Partial<ApiErrorBody> = {};
  try {
    body = await response.json();
  } catch {
    // Non-JSON error (e.g. a proxy page).
  }
  return new ClientApiError(
    response.status,
    body.error?.code ?? "request_failed",
    body.error?.message ??
      (response.status === 401
        ? "Your session has expired. Sign in again."
        : "Something went wrong. Please try again."),
  );
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "x-timezone": Intl.DateTimeFormat().resolvedOptions().timeZone,
      ...init?.headers,
    },
  });
  if (!response.ok) throw await readError(response);
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const api = {
  listConversations: () =>
    request<{ conversations: Conversation[] }>("/api/conversations").then(
      (r) => r.conversations,
    ),
  createConversation: () =>
    request<{ conversation: Conversation }>("/api/conversations", {
      method: "POST",
      body: "{}",
    }).then((r) => r.conversation),
  renameConversation: (id: string, title: string) =>
    request<{ conversation: Conversation }>(`/api/conversations/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }).then((r) => r.conversation),
  deleteConversation: (id: string) =>
    request<void>(`/api/conversations/${id}`, { method: "DELETE" }),
  saveMessage: (
    conversationId: string,
    message: {
      role: "user" | "assistant";
      content: string;
      source: "voice" | "text";
      interrupted?: boolean;
      tools?: ToolStep[];
    },
  ) =>
    request<{ message: Message }>(`/api/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify(message),
    }).then((r) => r.message),
  createRealtimeSession: (conversationId: string, mode: "default" | "workflows" = "default") =>
    request<RealtimeSessionResponse>("/api/realtime/session", {
      method: "POST",
      body: JSON.stringify({ conversationId, mode }),
    }),
  executeTool: (conversationId: string, name: string, args: string) =>
    request<ToolExecutionResponse>("/api/tools/execute", {
      method: "POST",
      body: JSON.stringify({ conversationId, name, arguments: args }),
    }),
  getBrowser: () => request<{ browser: BrowserView | null }>("/api/browser").then((r) => r.browser),
  closeBrowser: () => request<void>("/api/browser", { method: "DELETE" }),
  listIntegrations: () =>
    request<{ integrations: AppIntegration[] }>("/api/integrations").then((r) => r.integrations),
  connectIntegration: (slug: string, returnTo: "connections" | "app" = "connections") =>
    request<{ redirectUrl: string }>(`/api/integrations/${encodeURIComponent(slug)}/connect${returnTo === "app" ? "?return=app" : ""}`, {
      method: "POST",
      body: "{}",
    }).then((r) => r.redirectUrl),
  disconnectIntegration: (connectionId: string) =>
    request<void>(`/api/integrations/connections/${encodeURIComponent(connectionId)}`, {
      method: "DELETE",
    }),
  listFiles: () => request<{ files: UserFile[] }>("/api/files").then((r) => r.files),
  fileContent: (id: string, part = 1) =>
    request<{ file?: string; kind?: string; note?: string; part?: number; totalParts?: number; content?: string | null; error?: string }>(
      `/api/files/${id}/content?part=${part}`,
    ),
  getFile: (id: string) => request<{ file: UserFile }>(`/api/files/${id}`).then((r) => r.file),
  createUpload: (file: { name: string; sizeBytes: number; mimeType: string }) =>
    request<FileUploadTicket>("/api/files", { method: "POST", body: JSON.stringify(file) }),
  completeUpload: (id: string) =>
    request<{ file: UserFile }>(`/api/files/${id}/complete`, { method: "POST", body: "{}" }).then((r) => r.file),
  deleteFile: (id: string) => request<void>(`/api/files/${id}`, { method: "DELETE" }),
  listWorkflows: () => request<{ workflows: WorkflowSummary[] }>("/api/workflows").then((r) => r.workflows),
  getWorkflow: (id: string) => request<{ workflow: WorkflowDetail }>(`/api/workflows/${id}`).then((r) => r.workflow),
  createWorkflow: (input: { request: string; mode: WorkflowMode; fileIds: string[]; conversationId?: string | null }) =>
    request<{ workflow: WorkflowSummary }>("/api/workflows", {
      method: "POST",
      body: JSON.stringify({ ...input, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    }).then((r) => r.workflow),
  workflowAction: (id: string, input: WorkflowActionInput) =>
    request<{ workflow: WorkflowDetail }>(`/api/workflows/${id}/actions`, {
      method: "POST",
      body: JSON.stringify(input),
    }).then((r) => r.workflow),
  deleteWorkflow: (id: string) => request<void>(`/api/workflows/${id}`, { method: "DELETE" }),
  accountContext: () =>
    request<{ apps: { app: string; summary: string; syncedAt: string; error: string | null }[] }>("/api/context").then((r) => r.apps),
  refreshAccountContext: () => request<{ synced: string[]; skipped: boolean }>("/api/context/sync?force=1", { method: "POST", body: "{}" }),
  listSchedules: () => request<{ schedules: ScheduleSummary[] }>("/api/schedules").then((r) => r.schedules),
  createSchedule: (input: { name: string; rule: ScheduleRule; mode: WorkflowMode; source: ScheduleSourceInput }) =>
    request<{ schedule: ScheduleSummary }>("/api/schedules", {
      method: "POST",
      body: JSON.stringify({ ...input, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    }).then((r) => r.schedule),
  updateSchedule: (id: string, patch: { name?: string; rule?: ScheduleRule; mode?: WorkflowMode; enabled?: boolean }) =>
    request<{ schedule: ScheduleSummary }>(`/api/schedules/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch.rule ? { ...patch, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } : patch),
    }).then((r) => r.schedule),
  deleteSchedule: (id: string) => request<void>(`/api/schedules/${id}`, { method: "DELETE" }),
  runScheduleNow: (id: string) => request<{ workflow: WorkflowSummary }>(`/api/schedules/${id}/run`, { method: "POST", body: "{}" }).then((r) => r.workflow),
  getPreview: (ref: import("@/types/api").PreviewRef) =>
    request<{ preview: import("@/types/api").PreviewContent }>("/api/previews", { method: "POST", body: JSON.stringify(ref) }).then((r) => r.preview),
  getOverview: () => request<import("@/types/api").OverviewResponse>("/api/overview"),
  listTemplates: () => request<{ templates: WorkflowTemplate[] }>("/api/workflow-templates").then((r) => r.templates),
  createFromTemplate: (id: string, input: { inputs: Record<string, string>; mode?: WorkflowMode; run?: boolean }) =>
    request<{ workflow: WorkflowSummary }>(`/api/workflow-templates/${encodeURIComponent(id)}/use`, {
      method: "POST",
      body: JSON.stringify({ ...input, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    }).then((r) => r.workflow),
  saveTemplate: (
    input:
      | { workflowId: string; name: string; description?: string }
      | { name: string; description?: string; mode: WorkflowMode; steps: { agent: AgentKind; title: string; instructions: string }[] },
  ) =>
    request<{ template: WorkflowTemplate }>("/api/workflow-templates", { method: "POST", body: JSON.stringify(input) }).then((r) => r.template),
  createCustomWorkflow: (input: {
    title: string;
    mode: WorkflowMode;
    run: boolean;
    steps: { agent: AgentKind; title: string; instructions: string; runAt: string | null }[];
  }) =>
    request<{ workflow: WorkflowSummary }>("/api/workflows/custom", {
      method: "POST",
      body: JSON.stringify({ ...input, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    }).then((r) => r.workflow),
  deleteTemplate: (id: string) => request<void>(`/api/workflow-templates/${id}`, { method: "DELETE" }),
  updateSettings: (patch: Partial<AssistantSettings>) =>
    request<{ settings: AssistantSettings }>("/api/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }).then((r) => r.settings),
  updateProfile: (patch: { displayName: string; avatarUrl?: string }) =>
    request<{ profile: Profile }>("/api/profile", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }).then((r) => r.profile),
};
