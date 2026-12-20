import type { VoiceStatus } from "@/hooks/use-realtime-voice";
import { cn } from "@/lib/utils";

const LABELS: Record<VoiceStatus, string> = {
  idle: "Standby",
  connecting: "Connecting",
  listening: "Live",
  thinking: "Thinking",
  speaking: "Speaking",
  disconnected: "Offline",
};

export function StatusIndicator({ status, className }: { status: VoiceStatus; className?: string }) {
  const live = status === "listening" || status === "speaking" || status === "thinking";
  return (
    <span
      role="status"
      aria-live="polite"
      className={cn(
        "inline-flex h-7 items-center gap-2 rounded-full border px-2.5 font-mono text-[10.5px] tracking-[0.12em] uppercase",
        live ? "border-signal/25 text-signal" : "text-muted-foreground",
        status === "disconnected" && "border-destructive/30 text-destructive",
        className,
      )}
    >
      <span className="relative flex size-1.5">
        {(live || status === "connecting") && (
          <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-60" />
        )}
        <span
          className={cn(
            "relative size-1.5 rounded-full",
            status === "idle" ? "bg-subtle-foreground" : "bg-current",
          )}
        />
      </span>
      {LABELS[status]}
    </span>
  );
}
