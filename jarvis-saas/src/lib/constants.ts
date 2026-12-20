// Values shared by client and server code. Nothing secret belongs here.

/** OpenAI's realtime voices. `sound` is how each voice is commonly heard. */
export const REALTIME_VOICES = [
  { id: "marin", label: "Marin", description: "Warm, natural, clear", sound: "female" },
  { id: "cedar", label: "Cedar", description: "Calm, grounded, deep", sound: "male" },
  { id: "ash", label: "Ash", description: "Soft and steady", sound: "male" },
  { id: "echo", label: "Echo", description: "Crisp and confident", sound: "male" },
  { id: "verse", label: "Verse", description: "Rich and dynamic", sound: "male" },
  { id: "ballad", label: "Ballad", description: "Expressive and smooth", sound: "male" },
  { id: "coral", label: "Coral", description: "Bright and friendly", sound: "female" },
  { id: "sage", label: "Sage", description: "Gentle and thoughtful", sound: "female" },
  { id: "shimmer", label: "Shimmer", description: "Light and upbeat", sound: "female" },
  { id: "alloy", label: "Alloy", description: "Neutral and balanced", sound: "neutral" },
] as const;

export type VoiceSound = (typeof REALTIME_VOICES)[number]["sound"];
/** The voice picked when switching to a voice type: the most natural of each. */
export const DEFAULT_VOICE_FOR: Record<VoiceSound, (typeof REALTIME_VOICES)[number]["id"]> = { female: "marin", male: "cedar", neutral: "alloy" };

export type RealtimeVoice = (typeof REALTIME_VOICES)[number]["id"];

export const REALTIME_VOICE_IDS = REALTIME_VOICES.map((v) => v.id) as [
  RealtimeVoice,
  ...RealtimeVoice[],
];

export const CONVERSATION_MODES = ["voice", "text"] as const;
export type ConversationMode = (typeof CONVERSATION_MODES)[number];

export const TURN_EAGERNESS = ["auto", "low", "medium", "high"] as const;
export type TurnEagerness = (typeof TURN_EAGERNESS)[number];

export const MESSAGE_ROLES = ["user", "assistant", "system"] as const;
export type MessageRole = (typeof MESSAGE_ROLES)[number];

export const MESSAGE_SOURCES = ["text", "voice"] as const;
export type MessageSource = (typeof MESSAGE_SOURCES)[number];

export const LIMITS = {
  messageContent: 32000,
  userTextInput: 4000,
  conversationTitle: 200,
  assistantName: 40,
  assistantInstructions: 4000,
  displayName: 80,
} as const;
