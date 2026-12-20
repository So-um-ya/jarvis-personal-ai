"use client";

import { useEffect, useRef } from "react";
import type { AudioSnapshot, VoiceStatus } from "@/hooks/use-realtime-voice";
import { cn } from "@/lib/utils";

export interface OrbProps {
  status: VoiceStatus;
  /** Live audio levels; polled each frame. Omit for a static orb. */
  readAudio?: () => AudioSnapshot;
  className?: string;
}

type RGB = readonly [number, number, number];

const SIGNAL: RGB = [236, 112, 154];
const SIGNAL_SOFT: RGB = [248, 186, 208];
const NEUTRAL: RGB = [118, 126, 140];
const POINTS = 160;
const BARS = 72;

const rgba = ([r, g, b]: RGB, a: number) => `rgba(${r},${g},${b},${a})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Smooth, deterministic surface displacement (no randomness). */
function wave(theta: number, t: number) {
  return (
    Math.sin(3 * theta + t * 1.3) * 0.5 +
    Math.sin(5 * theta - t * 1.7) * 0.3 +
    Math.sin(8 * theta + t * 2.4) * 0.2
  );
}

export function Orb2D({ status, readAudio, className }: OrbProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusRef = useRef(status);
  const readRef = useRef(readAudio);

  useEffect(() => {
    statusRef.current = status;
    readRef.current = readAudio;
  }, [status, readAudio]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0;
    let height = 0;
    let frame = 0;
    let energy = 0;
    let neutralMix = 0;
    let spinner = 0;
    const bars = new Float32Array(BARS);
    const start = performance.now();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (!width || !height) return;

      const t = ((now - start) / 1000) * (reduceMotion ? 0.35 : 1);
      const state = statusRef.current;
      const audio = readRef.current?.() ?? { input: 0, output: 0, spectrum: null };

      const live =
        state === "speaking" ? audio.output : state === "listening" ? audio.input : 0;
      const target =
        state === "thinking" ? 0.18 + 0.06 * Math.sin(t * 3) : live;
      energy += (target - energy) * (target > energy ? 0.35 : 0.08);

      const offline = state === "disconnected";
      neutralMix += ((offline ? 1 : 0) - neutralMix) * 0.08;
      const color = mix(SIGNAL, NEUTRAL, neutralMix);
      const soft = mix(SIGNAL_SOFT, NEUTRAL, neutralMix);

      const cx = width / 2;
      const cy = height / 2;
      const size = Math.min(width, height);
      const breathe = state === "idle" || offline ? Math.sin(t * 1.1) * 0.012 : 0;
      const radius = size * 0.27 * (1 + breathe + energy * 0.08);

      ctx.clearRect(0, 0, width, height);

      // Ambient halo: scales with real energy, never pulses on its own.
      const haloAlpha = offline ? 0.04 : 0.08 + energy * 0.22;
      const halo = ctx.createRadialGradient(cx, cy, radius * 0.6, cx, cy, radius * 2);
      halo.addColorStop(0, rgba(color, haloAlpha));
      halo.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, width, height);

      // Spectrum ring for whichever side is talking.
      const showBars = (state === "listening" || state === "speaking") && audio.spectrum;
      for (let i = 0; i < BARS; i++) {
        let value = 0;
        if (showBars && audio.spectrum) {
          // Mirror the low/mid spectrum (where voice lives) around the ring.
          const half = BARS / 2;
          const k = i < half ? i : BARS - 1 - i;
          const bin = Math.floor((k / half) * audio.spectrum.length * 0.45);
          value = audio.spectrum[bin] / 255;
        }
        bars[i] += (value - bars[i]) * 0.3;
      }
      if (showBars || bars.some((b) => b > 0.01)) {
        ctx.lineCap = "round";
        ctx.lineWidth = Math.max(1.5, size * 0.006);
        for (let i = 0; i < BARS; i++) {
          const angle = (i / BARS) * Math.PI * 2 - Math.PI / 2;
          const inner = radius * 1.22;
          const length = radius * 0.32 * bars[i];
          if (length < 0.5) continue;
          ctx.strokeStyle = rgba(soft, 0.25 + bars[i] * 0.6);
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
          ctx.lineTo(
            cx + Math.cos(angle) * (inner + length),
            cy + Math.sin(angle) * (inner + length),
          );
          ctx.stroke();
        }
      }

      // Core sphere: dark glass with a lit rim.
      const core = ctx.createRadialGradient(
        cx - radius * 0.35,
        cy - radius * 0.4,
        radius * 0.05,
        cx,
        cy,
        radius * 1.05,
      );
      core.addColorStop(0, rgba(mix([40, 46, 56], color, 0.25 + energy * 0.3), 1));
      core.addColorStop(0.55, "rgba(18,21,27,1)");
      core.addColorStop(1, "rgba(11,13,17,1)");

      const amplitude = radius * (0.005 + energy * 0.09);
      ctx.beginPath();
      for (let i = 0; i <= POINTS; i++) {
        const theta = (i / POINTS) * Math.PI * 2;
        const r = radius + amplitude * wave(theta, t * (1 + energy * 2));
        const x = cx + Math.cos(theta) * r;
        const y = cy + Math.sin(theta) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = core;
      ctx.fill();

      // Inner glow tied to energy.
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      glow.addColorStop(0, rgba(color, offline ? 0.02 : 0.05 + energy * 0.35));
      glow.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = glow;
      ctx.fill();

      // Rim.
      ctx.lineWidth = Math.max(1, size * 0.004);
      ctx.strokeStyle = rgba(soft, offline ? 0.25 : 0.45 + energy * 0.5);
      ctx.stroke();

      // Second, offset contour for depth when active.
      if (energy > 0.02) {
        ctx.beginPath();
        for (let i = 0; i <= POINTS; i++) {
          const theta = (i / POINTS) * Math.PI * 2;
          const r = radius * 1.06 + amplitude * 1.4 * wave(theta + 1.7, t * 1.3);
          const x = cx + Math.cos(theta) * r;
          const y = cy + Math.sin(theta) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.lineWidth = 1;
        ctx.strokeStyle = rgba(color, Math.min(0.5, energy * 0.8));
        ctx.stroke();
      }

      // Connecting: a single sweeping arc. Thinking: a slow, segmented orbit.
      if (state === "connecting" || state === "thinking") {
        spinner += state === "connecting" ? 0.06 : 0.025;
        const ringR = radius * 1.32;
        ctx.lineWidth = Math.max(1.5, size * 0.005);
        ctx.lineCap = "round";
        if (state === "connecting") {
          const sweep = Math.PI * (0.35 + 0.25 * Math.sin(t * 2));
          ctx.strokeStyle = rgba(soft, 0.85);
          ctx.beginPath();
          ctx.arc(cx, cy, ringR, spinner, spinner + sweep);
          ctx.stroke();
          ctx.strokeStyle = rgba(color, 0.12);
          ctx.beginPath();
          ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          for (let s = 0; s < 3; s++) {
            const a = spinner + (s * Math.PI * 2) / 3;
            ctx.strokeStyle = rgba(soft, 0.55);
            ctx.beginPath();
            ctx.arc(cx, cy, ringR, a, a + 0.5);
            ctx.stroke();
          }
        }
      }
    };

    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`Jarvis is ${status}`}
      className={cn("block aspect-square w-full", className)}
    />
  );
}
