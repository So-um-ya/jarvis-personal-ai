import { LevelMeter } from "@/lib/audio/level-meter";
import type { RealtimeClientEvent, RealtimeServerEvent } from "./events";

export type ConnectionState = "connecting" | "connected" | "lost" | "closed";

class RealtimeConnectionError extends Error {
  constructor(
    public code:
      | "microphone_denied"
      | "microphone_unavailable"
      | "unsupported"
      | "negotiation_failed"
      | "timeout",
    message: string,
  ) {
    super(message);
  }
}

interface Handlers {
  onEvent: (event: RealtimeServerEvent) => void;
  onStateChange: (state: ConnectionState) => void;
}

const DATA_CHANNEL_TIMEOUT_MS = 15000;
const LOST_GRACE_MS = 4000;

/**
 * One WebRTC call to the OpenAI Realtime API: microphone in, assistant audio
 * out, JSON events over the "oai-events" data channel. Framework-agnostic so
 * the React hook only deals with UI state.
 */
export class RealtimeConnection {
  private pc: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private micStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private lostTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  inputMeter: LevelMeter | null = null;
  outputMeter: LevelMeter | null = null;

  constructor(
    private audioElement: HTMLAudioElement,
    private handlers: Handlers,
  ) {}

  /**
   * Must be called from a user gesture so the AudioContext may start.
   * `getCredentials` runs after the microphone is granted, so a denied
   * permission never spends an OpenAI client secret.
   */
  async connect(
    getCredentials: () => Promise<{ clientSecret: string; callsUrl: string }>,
  ) {
    if (typeof RTCPeerConnection === "undefined" || !navigator.mediaDevices) {
      throw new RealtimeConnectionError(
        "unsupported",
        "This browser does not support real-time voice. Try a recent Chrome, Edge, Safari or Firefox.",
      );
    }
    this.handlers.onStateChange("connecting");
    this.audioContext = new AudioContext();
    void this.audioContext.resume();

    this.micStream = await getMicrophone();
    if (this.closed) return this.close();
    this.inputMeter = new LevelMeter(this.audioContext, this.micStream);

    const { clientSecret, callsUrl } = await getCredentials();
    if (this.closed) return this.close();

    const pc = new RTCPeerConnection();
    this.pc = pc;

    pc.ontrack = (event) => {
      const [stream] = event.streams;
      if (!stream || !this.audioContext) return;
      this.audioElement.srcObject = stream;
      void this.audioElement.play().catch(() => undefined);
      this.outputMeter?.dispose();
      this.outputMeter = new LevelMeter(this.audioContext, stream);
    };
    pc.onconnectionstatechange = () => this.handlePeerState(pc.connectionState);

    for (const track of this.micStream.getAudioTracks()) {
      pc.addTrack(track, this.micStream);
    }

    const channel = pc.createDataChannel("oai-events");
    this.channel = channel;
    channel.onmessage = (message) => {
      try {
        this.handlers.onEvent(JSON.parse(message.data) as RealtimeServerEvent);
      } catch {
        // Ignore malformed frames.
      }
    };
    const opened = waitForOpen(channel);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const response = await fetch(callsUrl, {
      method: "POST",
      body: offer.sdp,
      headers: {
        Authorization: `Bearer ${clientSecret}`,
        "Content-Type": "application/sdp",
      },
    });
    if (!response.ok) {
      throw new RealtimeConnectionError(
        "negotiation_failed",
        "OpenAI did not accept the voice connection. Please try again.",
      );
    }
    const answer = await response.text();
    if (this.closed) return this.close();
    await pc.setRemoteDescription({ type: "answer", sdp: answer });

    await opened;
    if (this.closed) return this.close();
    this.handlers.onStateChange("connected");
  }

  send(event: RealtimeClientEvent) {
    if (this.channel?.readyState === "open") {
      this.channel.send(JSON.stringify(event));
      return true;
    }
    return false;
  }

  setMicrophoneEnabled(enabled: boolean) {
    for (const track of this.micStream?.getAudioTracks() ?? []) {
      track.enabled = enabled;
    }
  }

  setSpeakerMuted(muted: boolean) {
    this.audioElement.muted = muted;
  }

  close() {
    if (this.closed && !this.pc && !this.micStream) return;
    this.closed = true;
    if (this.lostTimer) clearTimeout(this.lostTimer);
    this.channel?.close();
    this.pc?.getSenders().forEach((sender) => sender.track?.stop());
    this.pc?.close();
    this.micStream?.getTracks().forEach((track) => track.stop());
    this.inputMeter?.dispose();
    this.outputMeter?.dispose();
    void this.audioContext?.close().catch(() => undefined);
    this.audioElement.srcObject = null;
    this.pc = null;
    this.channel = null;
    this.micStream = null;
    this.audioContext = null;
    this.inputMeter = null;
    this.outputMeter = null;
    this.handlers.onStateChange("closed");
  }

  private handlePeerState(state: RTCPeerConnectionState) {
    if (this.closed) return;
    if (state === "connected" && this.lostTimer) {
      clearTimeout(this.lostTimer);
      this.lostTimer = null;
    }
    if (state === "failed") {
      this.handlers.onStateChange("lost");
    } else if (state === "disconnected" && !this.lostTimer) {
      // "disconnected" often recovers by itself; only report a sustained drop.
      this.lostTimer = setTimeout(() => {
        this.lostTimer = null;
        if (this.pc?.connectionState !== "connected") {
          this.handlers.onStateChange("lost");
        }
      }, LOST_GRACE_MS);
    }
  }
}

async function getMicrophone() {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (error) {
    const name = (error as DOMException).name;
    if (name === "NotAllowedError" || name === "SecurityError") {
      throw new RealtimeConnectionError(
        "microphone_denied",
        "Microphone access is blocked. Allow it in your browser's site settings and try again.",
      );
    }
    throw new RealtimeConnectionError(
      "microphone_unavailable",
      "No working microphone was found. Connect one and try again.",
    );
  }
}

function waitForOpen(channel: RTCDataChannel) {
  return new Promise<void>((resolve, reject) => {
    if (channel.readyState === "open") return resolve();
    const timer = setTimeout(() => {
      reject(
        new RealtimeConnectionError(
          "timeout",
          "The voice connection timed out. Check your network and try again.",
        ),
      );
    }, DATA_CHANNEL_TIMEOUT_MS);
    channel.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
    channel.addEventListener("close", () => {
      clearTimeout(timer);
      reject(
        new RealtimeConnectionError("negotiation_failed", "The voice connection closed unexpectedly."),
      );
    }, { once: true });
  });
}
