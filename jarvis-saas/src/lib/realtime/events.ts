// The subset of OpenAI Realtime (GA) server events the client reacts to.
// Unknown events are ignored, so new event types never break the client.

interface ContentPart {
  type: string;
  text?: string;
  transcript?: string;
}

export interface RealtimeItem {
  id: string;
  type: string;
  role?: "user" | "assistant" | "system";
  content?: ContentPart[];
  /** Present on function_call items. */
  call_id?: string;
  name?: string;
  arguments?: string;
}

export type RealtimeServerEvent =
  | { type: "session.created" | "session.updated" }
  | { type: "input_audio_buffer.speech_started"; item_id: string }
  | { type: "input_audio_buffer.speech_stopped"; item_id: string }
  | { type: "conversation.item.added"; item: RealtimeItem }
  | { type: "conversation.item.input_audio_transcription.delta"; item_id: string; delta: string }
  | { type: "conversation.item.input_audio_transcription.completed"; item_id: string; transcript: string }
  | { type: "conversation.item.input_audio_transcription.failed"; item_id: string }
  | { type: "response.created"; response: { id: string } }
  | { type: "response.output_audio_transcript.delta"; item_id: string; delta: string }
  | { type: "response.output_audio_transcript.done"; item_id: string; transcript: string }
  | { type: "response.output_text.delta"; item_id: string; delta: string }
  | { type: "response.output_text.done"; item_id: string; text: string }
  | {
      type: "response.done";
      response: {
        id: string;
        status: "completed" | "cancelled" | "failed" | "incomplete" | "in_progress";
        output?: RealtimeItem[];
        status_details?: { error?: { message?: string } } | null;
      };
    }
  | { type: "output_audio_buffer.started" | "output_audio_buffer.stopped" | "output_audio_buffer.cleared" }
  | { type: "error"; error: { type?: string; code?: string; message: string } };

export type RealtimeClientEvent =
  | { type: "response.create"; response?: { instructions?: string } }
  | {
      type: "conversation.item.create";
      item: { type: "function_call_output"; call_id: string; output: string };
    }
  | { type: "response.cancel" }
  | { type: "output_audio_buffer.clear" }
  | {
      type: "conversation.item.create";
      item: {
        type: "message";
        role: "user" | "system";
        content: { type: "input_text"; text: string }[];
      };
    };
