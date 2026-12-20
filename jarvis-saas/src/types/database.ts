// Hand-maintained to match supabase/schema.sql. Regenerate with
// `npx supabase gen types typescript --linked` if the schema grows.

import type {
  ConversationMode,
  MessageRole,
  MessageSource,
  TurnEagerness,
} from "@/lib/constants";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ProfileRow = {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export type ConversationRow = {
  id: string;
  user_id: string;
  title: string | null;
  status: "active" | "archived";
  created_at: string;
  updated_at: string;
}

export type MessageRow = {
  id: string;
  conversation_id: string;
  user_id: string;
  role: MessageRole;
  content: string;
  source: MessageSource;
  metadata: Json;
  created_at: string;
}

export type AssistantSettingsRow = {
  id: string;
  user_id: string;
  assistant_name: string | null;
  assistant_instructions: string | null;
  voice: string | null;
  realtime_model: string | null;
  preferred_mode: ConversationMode;
  auto_greet: boolean;
  turn_eagerness: TurnEagerness;
  browser_enabled: boolean;
  apps_enabled: boolean;
  confirm_actions: boolean;
  created_at: string;
  updated_at: string;
}

export type FileKind =
  | "pdf"
  | "document"
  | "spreadsheet"
  | "presentation"
  | "text"
  | "code"
  | "image"
  | "audio"
  | "video"
  | "archive"
  | "other";

export type FileStatus = "uploading" | "processing" | "ready" | "failed";

export type FileRow = {
  id: string;
  user_id: string;
  name: string;
  mime_type: string;
  size_bytes: number;
  storage_path: string;
  kind: FileKind;
  status: FileStatus;
  source: "upload" | "assistant";
  content: string | null;
  content_chars: number;
  note: string | null;
  created_at: string;
  updated_at: string;
};

export type WorkflowMode = "ask_each" | "ask_publish" | "auto";
export type WorkflowStatus =
  | "planning"
  | "awaiting_plan_approval"
  | "queued"
  | "running"
  | "waiting"
  | "awaiting_approval"
  | "completed"
  | "failed"
  | "cancelled";
export type AgentKind = "image" | "copywriter" | "research" | "publisher" | "assistant";
export type StepApproval = "none" | "review" | "confirm";
export type StepStatus = "pending" | "running" | "awaiting_approval" | "completed" | "failed" | "skipped";

export type WorkflowRow = {
  id: string;
  user_id: string;
  conversation_id: string | null;
  title: string;
  request: string;
  mode: WorkflowMode;
  status: WorkflowStatus;
  file_ids: string[];
  timezone: string;
  summary: string | null;
  error: string | null;
  locked_by: string | null;
  locked_until: string | null;
  run_after: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

export type WorkflowStepRow = {
  id: string;
  workflow_id: string;
  user_id: string;
  position: number;
  agent: AgentKind;
  title: string;
  instructions: string;
  approval: StepApproval;
  status: StepStatus;
  run_at: string | null;
  feedback: string | null;
  attempts: number;
  output: Json;
  error: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type WorkflowTemplateRow = {
  id: string;
  user_id: string;
  name: string;
  description: string;
  mode: WorkflowMode;
  steps: Json;
  apps: string[];
  created_at: string;
  updated_at: string;
};

export type WorkflowScheduleRow = {
  id: string;
  user_id: string;
  name: string;
  rule: Json;
  timezone: string;
  mode: WorkflowMode;
  steps: Json | null;
  request: string | null;
  file_ids: string[];
  enabled: boolean;
  next_run_at: string | null;
  last_run_at: string | null;
  last_workflow_id: string | null;
  last_error: string | null;
  run_count: number;
  created_at: string;
  updated_at: string;
};

export type AppSnapshotRow = {
  user_id: string;
  app: string;
  data: Json;
  summary: string;
  changes: Json;
  error: string | null;
  synced_at: string;
  changed_at: string | null;
};

export type ToolEventRow = {
  id: string;
  user_id: string;
  tool: string;
  node: string;
  status: "done" | "error";
  label: string | null;
  created_at: string;
};

type Table<Row, Required extends keyof Row> = {
  Row: Row;
  Insert: Pick<Row, Required> & Partial<Omit<Row, Required>>;
  Update: Partial<Row>;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<ProfileRow, "id">;
      conversations: Table<ConversationRow, "user_id">;
      messages: Table<
        MessageRow,
        "conversation_id" | "user_id" | "role" | "content"
      >;
      assistant_settings: Table<AssistantSettingsRow, "user_id">;
      files: Table<FileRow, "user_id" | "name" | "size_bytes" | "storage_path">;
      tool_events: Table<ToolEventRow, "user_id" | "tool" | "node" | "status">;
      workflows: Table<WorkflowRow, "user_id" | "request">;
      workflow_steps: Table<
        WorkflowStepRow,
        "workflow_id" | "user_id" | "position" | "agent" | "title" | "instructions"
      >;
      workflow_templates: Table<WorkflowTemplateRow, "user_id" | "name" | "steps">;
      app_snapshots: Table<AppSnapshotRow, "user_id" | "app">;
      workflow_schedules: Table<WorkflowScheduleRow, "user_id" | "name" | "rule">;
    };
    Views: { [_ in never]: never };
    Functions: {
      search_files: {
        Args: { query: string; owner: string; max_results?: number };
        Returns: {
          id: string;
          name: string;
          kind: FileKind;
          created_at: string;
          snippet: string;
          rank: number;
        }[];
      };
      claim_workflow: {
        Args: { worker: string; lease_seconds?: number };
        Returns: WorkflowRow[];
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
}
