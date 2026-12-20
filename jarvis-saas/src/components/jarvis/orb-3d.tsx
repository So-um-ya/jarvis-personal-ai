"use client";

import { useEffect, useRef } from "react";
import type { AudioSnapshot, VoiceStatus } from "@/hooks/use-realtime-voice";
import { cn } from "@/lib/utils";
import type { OrbProps } from "./orb-2d";

/**
 * Jarvis rendered in WebGL: a noise-displaced core with fresnel rim light and
 * glowing ridges, a glow shell, waveform rings driven by the real audio
 * spectrum, and an orbiting particle field. All motion amplitude comes from
 * real microphone/assistant levels; idle motion is a slow, deterministic drift.
 */

// Ashima Arts 3D simplex noise (MIT).
const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0);const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy));vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);vec3 l=1.0-g;vec3 i1=min(g.xyz,l.zxy);vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;vec3 x2=x0-i2+C.yyy;vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857;vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z);vec4 x_=floor(j*ns.z);vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy;vec4 y=y_*ns.x+ns.yyyy;vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0;vec4 s1=floor(b1)*2.0+1.0;vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);vec3 p1=vec3(a0.zw,h.y);vec3 p2=vec3(a1.xy,h.z);vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

const CORE_VERTEX = /* glsl */ `
${NOISE}
uniform float uTime;
uniform float uEnergy;
varying vec3 vNormal;
varying vec3 vView;
varying float vRidge;
void main() {
  vec3 p = position;
  float t = uTime;
  float n1 = snoise(p * 1.4 + vec3(t * 0.55, t * 0.35, -t * 0.45));
  float n2 = snoise(p * 3.6 - vec3(t * 0.7, -t * 0.4, t * 0.6));
  float ridge = 1.0 - abs(n2);
  ridge = ridge * ridge * ridge;
  float disp = n1 * (0.07 + uEnergy * 0.26) + ridge * (0.03 + uEnergy * 0.14);
  vec4 mv = modelViewMatrix * vec4(p + normal * disp, 1.0);
  vRidge = ridge;
  vView = normalize(-mv.xyz);
  vNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}`;

const CORE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
uniform float uEnergy;
varying vec3 vNormal;
varying vec3 vView;
varying float vRidge;
void main() {
  float facing = max(dot(normalize(vNormal), vView), 0.0);
  float fresnel = pow(1.0 - facing, 2.4);
  float veins = smoothstep(0.45, 0.95, vRidge);
  vec3 deep = vec3(0.012, 0.025, 0.04);
  vec3 col = deep;
  col += uColor * fresnel * (0.75 + uEnergy * 1.2);
  col += uColor * veins * (0.22 + uEnergy * 0.95);
  col += uAccent * pow(fresnel, 3.0) * 0.55;
  col += uColor * 0.06 * facing;
  gl_FragColor = vec4(col, 1.0);
}`;

const GLOW_VERTEX = /* glsl */ `
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const GLOW_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  // Soft atmosphere: strongest at the silhouette, fading toward the centre.
  float edge = 1.0 - abs(dot(normalize(vNormal), vView));
  float intensity = pow(edge, 3.2);
  gl_FragColor = vec4(uColor, intensity * uStrength * 0.55);
}`;

const SIGNAL = [0.95, 0.42, 0.6] as const;
const ACCENT = [0.62, 0.38, 1.0] as const;
const NEUTRAL = [0.45, 0.5, 0.56] as const;
const RING_POINTS = 192;

function energyTarget(status: VoiceStatus, audio: AudioSnapshot, t: number) {
  if (status === "speaking") return audio.output;
  if (status === "listening") return audio.input;
  if (status === "thinking") return 0.22 + 0.08 * Math.sin(t * 3.2);
  if (status === "connecting") return 0.12 + 0.06 * Math.sin(t * 6);
  return 0;
}

interface Orb3DProps extends OrbProps {
  onFail: () => void;
}

export function Orb3D({ status, readAudio, className, onFail }: Orb3DProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef(status);
  const readRef = useRef(readAudio);
  const failRef = useRef(onFail);

  useEffect(() => {
    statusRef.current = status;
    readRef.current = readAudio;
    failRef.current = onFail;
  }, [status, readAudio, onFail]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let cleanup = () => {};

    void import("three").then((THREE) => {
      if (disposed) return;
      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
      } catch {
        failRef.current();
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.style.display = "block";
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      host.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50);
      camera.position.set(0, 0, 7.2);
      const rig = new THREE.Group();
      scene.add(rig);

      const color = new THREE.Color(...SIGNAL);
      const accent = new THREE.Color(...ACCENT);

      // Core
      const coreUniforms = {
        uTime: { value: 0 },
        uEnergy: { value: 0 },
        uColor: { value: color.clone() },
        uAccent: { value: accent.clone() },
      };
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(1, 160, 160),
        new THREE.ShaderMaterial({ uniforms: coreUniforms, vertexShader: CORE_VERTEX, fragmentShader: CORE_FRAGMENT }),
      );
      rig.add(core);

      // Glow shell
      const glowUniforms = { uColor: { value: color.clone() }, uStrength: { value: 0.9 } };
      const glow = new THREE.Mesh(
        new THREE.SphereGeometry(1.2, 64, 64),
        new THREE.ShaderMaterial({
          uniforms: glowUniforms,
          vertexShader: GLOW_VERTEX,
          fragmentShader: GLOW_FRAGMENT,
          side: THREE.FrontSide,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false,
        }),
      );
      rig.add(glow);

      // Soft halo
      const haloCanvas = document.createElement("canvas");
      haloCanvas.width = haloCanvas.height = 128;
      const hctx = haloCanvas.getContext("2d")!;
      const gradient = hctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      gradient.addColorStop(0, "rgba(255,255,255,0.9)");
      gradient.addColorStop(0.35, "rgba(255,255,255,0.25)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      hctx.fillStyle = gradient;
      hctx.fillRect(0, 0, 128, 128);
      const haloTexture = new THREE.CanvasTexture(haloCanvas);
      const haloMaterial = new THREE.SpriteMaterial({
        map: haloTexture,
        color: color.clone(),
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const halo = new THREE.Sprite(haloMaterial);
      halo.scale.setScalar(6);
      scene.add(halo);

      // Waveform rings (each drawn twice for a soft, thicker glow)
      const rings = [
        { radius: 1.42, tilt: [1.2, 0.2, 0] as const, speed: 0.22 },
        { radius: 1.6, tilt: [1.75, -0.55, 0.3] as const, speed: -0.17 },
        { radius: 1.78, tilt: [0.9, 0.85, -0.2] as const, speed: 0.12 },
      ].map((spec, index) => {
        const group = new THREE.Group();
        group.rotation.set(spec.tilt[0], spec.tilt[1], spec.tilt[2]);
        const lines = [0, 1].map((layer) => {
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(RING_POINTS * 3), 3));
          const material = new THREE.LineBasicMaterial({
            color: color.clone(),
            transparent: true,
            opacity: layer === 0 ? 0.55 : 0.18,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const line = new THREE.LineLoop(geometry, material);
          group.add(line);
          return { line, geometry, material, offset: layer * 0.018 };
        });
        rig.add(group);
        return { ...spec, index, group, lines };
      });

      // Particle field
      const PARTICLES = 700;
      const positions = new Float32Array(PARTICLES * 3);
      for (let i = 0; i < PARTICLES; i++) {
        // Deterministic golden-spiral distribution on a thick shell.
        const k = i + 0.5;
        const phi = Math.acos(1 - (2 * k) / PARTICLES);
        const theta = Math.PI * (1 + Math.sqrt(5)) * k;
        const r = 2.0 + ((i * 7919) % 100) / 100 * 0.7;
        positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        positions[i * 3 + 2] = r * Math.cos(phi);
      }
      const particleGeometry = new THREE.BufferGeometry();
      particleGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const particleMaterial = new THREE.PointsMaterial({
        color: color.clone(),
        size: 0.022,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const particles = new THREE.Points(particleGeometry, particleMaterial);
      scene.add(particles);

      // Sizing, visibility and pointer parallax
      const resize = () => {
        const { width, height } = host.getBoundingClientRect();
        if (!width || !height) return;
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      };
      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(host);
      resize();

      let visible = true;
      const visibility = new IntersectionObserver(([entry]) => {
        visible = entry?.isIntersecting ?? true;
      });
      visibility.observe(host);

      const pointer = { x: 0, y: 0 };
      const onPointer = (event: PointerEvent) => {
        const rect = host.getBoundingClientRect();
        pointer.x = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
        pointer.y = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
      };
      window.addEventListener("pointermove", onPointer);

      const onContextLost = (event: Event) => {
        event.preventDefault();
        failRef.current();
      };
      renderer.domElement.addEventListener("webglcontextlost", onContextLost);

      let energy = 0;
      let neutral = 0;
      let flow = 0;
      let spin = 0;
      let last = performance.now();
      const tmpColor = new THREE.Color();
      const neutralColor = new THREE.Color(...NEUTRAL);
      let frame = 0;

      const render = (now: number) => {
        frame = requestAnimationFrame(render);
        if (!visible) {
          last = now;
          return;
        }
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const t = now / 1000;
        const state = statusRef.current;
        const audio = readRef.current?.() ?? { input: 0, output: 0, spectrum: null };

        const target = energyTarget(state, audio, t);
        energy += (target - energy) * (target > energy ? 0.3 : 0.07);
        neutral += ((state === "disconnected" ? 1 : 0) - neutral) * 0.06;

        // Surface flow speed and ring spin follow the state.
        const flowSpeed =
          state === "thinking" ? 1.5 : state === "connecting" ? 1.1 : state === "speaking" ? 0.7 + energy : state === "listening" ? 0.45 + energy : state === "disconnected" ? 0.12 : 0.28;
        const spinSpeed = state === "connecting" ? 2.2 : state === "thinking" ? 0.9 : 0.15 + energy * 0.6;
        flow += dt * flowSpeed;
        spin += dt * spinSpeed;

        tmpColor.setRGB(...SIGNAL).lerp(neutralColor, neutral);
        coreUniforms.uTime.value = flow;
        coreUniforms.uEnergy.value = energy;
        coreUniforms.uColor.value.copy(tmpColor);
        coreUniforms.uAccent.value.setRGB(...ACCENT).lerp(neutralColor, neutral);
        glowUniforms.uColor.value.copy(tmpColor);
        glowUniforms.uStrength.value = (state === "disconnected" ? 0.35 : 0.85) + energy * 1.3;
        haloMaterial.color.copy(tmpColor);
        haloMaterial.opacity = (state === "disconnected" ? 0.08 : 0.26) + energy * 0.4;

        const breathe = state === "idle" || state === "disconnected" ? Math.sin(t * 1.1) * 0.018 : 0;
        core.scale.setScalar(1 + breathe + energy * 0.06);
        core.rotation.y += dt * 0.12;
        core.rotation.x = Math.sin(t * 0.21) * 0.15;

        // Waveform rings: radius follows the live spectrum.
        const spectrum = audio.spectrum;
        const showWave = (state === "listening" || state === "speaking") && spectrum;
        for (const ring of rings) {
          ring.group.rotation.z = ring.tilt[2] + spin * ring.speed * (ring.index % 2 ? -1 : 1) * 2;
          for (const layer of ring.lines) {
            const attr = layer.geometry.getAttribute("position") as InstanceType<typeof THREE.BufferAttribute>;
            for (let i = 0; i < RING_POINTS; i++) {
              const theta = (i / RING_POINTS) * Math.PI * 2;
              let amp = 0;
              if (showWave && spectrum) {
                const half = RING_POINTS / 2;
                const k = i < half ? i : RING_POINTS - 1 - i;
                const bin = Math.floor((k / half) * spectrum.length * 0.4) + ring.index * 3;
                amp = (spectrum[Math.min(bin, spectrum.length - 1)] / 255) * 0.32;
              }
              const idle = Math.sin(theta * (5 + ring.index) + t * (1.2 + ring.index * 0.4)) * (state === "thinking" ? 0.05 : 0.012);
              const r = ring.radius + layer.offset + amp + idle;
              attr.setXYZ(i, Math.cos(theta) * r, Math.sin(theta) * r, 0);
            }
            attr.needsUpdate = true;
            (layer.material as InstanceType<typeof THREE.LineBasicMaterial>).color.copy(tmpColor);
          }
        }

        particles.rotation.y += dt * (0.04 + energy * 0.25);
        particles.rotation.x += dt * 0.012;
        particles.scale.setScalar(1 + energy * 0.12);
        particleMaterial.color.copy(tmpColor);
        particleMaterial.opacity = 0.35 + energy * 0.5;

        // Gentle tilt toward the pointer for depth.
        rig.rotation.y += (pointer.x * 0.25 - rig.rotation.y) * 0.04;
        rig.rotation.x += (pointer.y * 0.18 - rig.rotation.x) * 0.04;

        renderer.render(scene, camera);
      };
      frame = requestAnimationFrame(render);

      cleanup = () => {
        cancelAnimationFrame(frame);
        resizeObserver.disconnect();
        visibility.disconnect();
        window.removeEventListener("pointermove", onPointer);
        renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
        scene.traverse((object) => {
          const mesh = object as { geometry?: { dispose: () => void }; material?: { dispose: () => void } };
          mesh.geometry?.dispose();
          mesh.material?.dispose();
        });
        haloTexture.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    }, () => failRef.current());

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return (
    <div
      ref={hostRef}
      role="img"
      aria-label={`Jarvis is ${status}`}
      className={cn("aspect-square w-full", className)}
    />
  );
}
