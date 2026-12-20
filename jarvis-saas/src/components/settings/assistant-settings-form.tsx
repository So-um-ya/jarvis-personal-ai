"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/client-api";
import {
  DEFAULT_VOICE_FOR,
  LIMITS,
  REALTIME_VOICES,
  TURN_EAGERNESS,
  type ConversationMode,
  type RealtimeVoice,
  type TurnEagerness,
  type VoiceSound,
} from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { AssistantSettings, SettingsOptions } from "@/types/api";
import { SettingsField, SettingsSection } from "./settings-section";

const EAGERNESS_COPY: Record<TurnEagerness, string> = {
  auto: "Balanced (recommended)",
  low: "Patient: waits for you to finish",
  medium: "Responsive",
  high: "Quick: replies at short pauses",
};

export function AssistantSettingsForm({
  initial,
  options,
  features,
}: {
  initial: AssistantSettings;
  options: SettingsOptions;
  features: { voice: boolean; text: boolean };
}) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(values) !== JSON.stringify(saved);
  const currentSound: VoiceSound = REALTIME_VOICES.find((v) => v.id === values.voice)?.sound ?? "female";
  // Which voices the picker shows; follows the chosen voice until changed.
  const [voiceFilter, setVoiceFilter] = useState<VoiceSound | "all">(currentSound === "neutral" ? "all" : currentSound);

  const set = <K extends keyof AssistantSettings>(key: K, value: AssistantSettings[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const changed = Object.fromEntries(
        Object.entries(values).filter(([key, value]) => saved[key as keyof AssistantSettings] !== value),
      ) as Partial<AssistantSettings>;
      const next = await api.updateSettings(changed);
      setValues(next);
      setSaved(next);
      toast.success("Settings saved");
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <SettingsSection title="Identity" description="How your assistant introduces itself and behaves.">
        <SettingsField id="assistantName" label="Name">
          <Input
            id="assistantName"
            value={values.assistantName}
            onChange={(e) => set("assistantName", e.target.value)}
            maxLength={LIMITS.assistantName}
            required
            className="h-9 max-w-xs"
          />
        </SettingsField>
        <SettingsField
          id="assistantInstructions"
          label="Personality and instructions"
          hint={`Leave empty to use the default ${options.defaults.assistantName} personality. ${values.assistantInstructions.length}/${LIMITS.assistantInstructions}`}
        >
          <Textarea
            id="assistantInstructions"
            value={values.assistantInstructions}
            onChange={(e) => set("assistantInstructions", e.target.value)}
            maxLength={LIMITS.assistantInstructions}
            rows={7}
            placeholder="e.g. You are a calm, concise assistant. I'm a product designer based in Berlin; keep answers practical and skip small talk."
            className="min-h-36 text-[13.5px] leading-relaxed"
          />
        </SettingsField>
      </SettingsSection>

      {features.voice && (
        <SettingsSection title="Voice" description="How your assistant sounds and takes turns in calls.">
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span id="voice-label" className="text-[13px] font-medium">Voice</span>
              <div role="radiogroup" aria-label="Voice type" className="flex gap-1 rounded-full border bg-surface-2 p-1">
                {(["female", "male", "all"] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    role="radio"
                    aria-checked={voiceFilter === type}
                    onClick={() => {
                      setVoiceFilter(type);
                      // Switching type switches the voice too, so one click is enough.
                      if (type !== "all" && currentSound !== type) set("voice", DEFAULT_VOICE_FOR[type] as RealtimeVoice);
                    }}
                    className={cn(
                      "label-mono h-7 rounded-full px-3.5 text-[10.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                      voiceFilter === type ? "bg-surface-1 text-foreground shadow-raised" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {type === "female" ? "Female" : type === "male" ? "Male" : "All voices"}
                  </button>
                ))}
              </div>
            </div>
            <div role="radiogroup" aria-labelledby="voice-label" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {REALTIME_VOICES.filter((voice) => voiceFilter === "all" || voice.sound === voiceFilter || voice.id === values.voice).map((voice) => (
                <button
                  key={voice.id}
                  type="button"
                  role="radio"
                  aria-checked={values.voice === voice.id}
                  onClick={() => set("voice", voice.id as RealtimeVoice)}
                  className={cn(
                    "rounded-lg border px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    values.voice === voice.id
                      ? "border-signal/50 bg-signal-dim"
                      : "bg-surface-1 hover:border-border-strong hover:bg-surface-2",
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium">{voice.label}</span>
                    <span className="label-mono text-[9px] text-subtle-foreground">{voice.sound === "female" ? "Female" : voice.sound === "male" ? "Male" : "Neutral"}</span>
                  </span>
                  <span className="block text-[11.5px] text-muted-foreground">{voice.description}</span>
                </button>
              ))}
            </div>
            <p className="text-[12px] text-muted-foreground">A new voice is used from your next call. Remember to save.</p>
          </div>

          {options.realtimeModels.length > 1 && (
            <SettingsField id="realtimeModel" label="Voice model">
              <Select value={values.realtimeModel} onValueChange={(v) => set("realtimeModel", v)}>
                <SelectTrigger id="realtimeModel" className="h-9 w-full max-w-xs font-mono text-[12.5px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {options.realtimeModels.map((model) => (
                    <SelectItem key={model} value={model} className="font-mono text-[12.5px]">
                      {model}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingsField>
          )}

          {options.turnDetection === "semantic_vad" && (
            <SettingsField id="turnEagerness" label="Turn-taking" hint="How quickly the assistant replies after you stop talking.">
              <Select value={values.turnEagerness} onValueChange={(v) => set("turnEagerness", v as TurnEagerness)}>
                <SelectTrigger id="turnEagerness" className="h-9 w-full max-w-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TURN_EAGERNESS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {EAGERNESS_COPY[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingsField>
          )}

          <ToggleRow
            id="autoGreet"
            label="Greet me when a call starts"
            description="The assistant speaks first when you connect."
            checked={values.autoGreet}
            onChange={(v) => set("autoGreet", v)}
          />
        </SettingsSection>
      )}

      {features.voice && features.text && (
        <SettingsSection title="Conversation" description="Default behaviour for new conversations.">
          <SettingsField id="preferredMode" label="Start conversations in">
            <Select value={values.preferredMode} onValueChange={(v) => set("preferredMode", v as ConversationMode)}>
              <SelectTrigger id="preferredMode" className="h-9 w-full max-w-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="voice">Voice</SelectItem>
                <SelectItem value="text">Text</SelectItem>
              </SelectContent>
            </Select>
          </SettingsField>
        </SettingsSection>
      )}

      <div className="sticky bottom-0 flex justify-end gap-2 border-t bg-background/90 py-4 backdrop-blur">
        <Button type="button" variant="ghost" disabled={!dirty || saving} onClick={() => setValues(saved)}>
          Discard
        </Button>
        <Button type="submit" disabled={!dirty || saving}>
          {saving && <Loader2 className="animate-spin" />}
          Save changes
        </Button>
      </div>
    </form>
  );
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border bg-surface-1 px-4 py-3">
      <div>
        <label htmlFor={id} className="text-[13px] font-medium">
          {label}
        </label>
        <p className="text-[12.5px] text-muted-foreground">{description}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
