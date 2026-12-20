"use client";

import {
  Hand,
  Loader2,
  Mic,
  MicOff,
  MessageSquareText,
  Phone,
  PhoneOff,
  RotateCw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { VoiceSession } from "@/hooks/use-realtime-voice";
import { cn } from "@/lib/utils";

interface VoiceControlsProps {
  voice: VoiceSession;
  onShowTranscript?: () => void;
  className?: string;
}

export function VoiceControls({ voice, onShowTranscript, className }: VoiceControlsProps) {
  const { status, micMuted, speakerMuted } = voice;
  const connecting = status === "connecting";

  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-full border border-border-strong bg-surface-1/90 p-2 shadow-float backdrop-blur-md sm:gap-3",
        className,
      )}
    >
      <ControlButton
        label={micMuted ? "Unmute microphone" : "Mute microphone"}
        shortcut="M"
        pressed={micMuted}
        onClick={voice.toggleMic}
        tone={micMuted ? "warn" : "default"}
      >
        {micMuted ? <MicOff /> : <Mic />}
      </ControlButton>

      <ControlButton
        label={speakerMuted ? "Unmute speaker" : "Mute speaker"}
        pressed={speakerMuted}
        onClick={voice.toggleSpeaker}
        tone={speakerMuted ? "warn" : "default"}
      >
        {speakerMuted ? <VolumeX /> : <Volume2 />}
      </ControlButton>

      <MainCallButton voice={voice} connecting={connecting} />

      <ControlButton
        label="Interrupt Jarvis"
        onClick={voice.interrupt}
        disabled={status !== "speaking"}
      >
        <Hand />
      </ControlButton>

      {onShowTranscript && (
        <span className="lg:hidden">
          <ControlButton label="Show transcript" onClick={onShowTranscript}>
            <MessageSquareText />
          </ControlButton>
        </span>
      )}
    </div>
  );
}

function MainCallButton({ voice, connecting }: { voice: VoiceSession; connecting: boolean }) {
  const { status, active } = voice;
  const reconnect = status === "disconnected";
  const label = connecting
    ? "Cancel connection"
    : active
      ? "End conversation"
      : reconnect
        ? "Reconnect"
        : "Start conversation";

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <motion.button
          type="button"
          onClick={active ? voice.stop : voice.start}
          aria-label={label}
          whileTap={{ scale: 0.94 }}
          className={cn(
            "relative flex size-14 items-center justify-center rounded-full outline-none transition-colors",
            "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            "[&_svg]:size-5",
            active
              ? "bg-destructive text-white hover:bg-destructive/90"
              : "bg-primary text-primary-foreground shadow-float hover:bg-primary/85",
          )}
        >
          {connecting ? (
            <Loader2 className="animate-spin" />
          ) : active ? (
            <PhoneOff />
          ) : reconnect ? (
            <RotateCw />
          ) : (
            <Phone />
          )}
        </motion.button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

function ControlButton({
  label,
  shortcut,
  pressed,
  disabled,
  tone = "default",
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  pressed?: boolean;
  disabled?: boolean;
  tone?: "default" | "warn";
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          aria-pressed={pressed}
          className={cn(
            "flex size-11 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors",
            "hover:bg-surface-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            "disabled:pointer-events-none disabled:opacity-35 [&_svg]:size-[18px]",
            tone === "warn" && "bg-warning/12 text-warning hover:bg-warning/20 hover:text-warning",
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">
        {label}
        {shortcut && <kbd className="ml-2 font-mono text-[10px] opacity-60">{shortcut}</kbd>}
      </TooltipContent>
    </Tooltip>
  );
}
