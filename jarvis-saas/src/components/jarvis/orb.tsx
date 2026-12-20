"use client";

import { useState, useSyncExternalStore } from "react";
import { Orb2D, type OrbProps } from "./orb-2d";
import { Orb3D } from "./orb-3d";

let support: boolean | undefined;

/** WebGL available and the user hasn't asked for reduced motion. */
function supports3D() {
  if (support !== undefined) return support;
  try {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    support = !reduced && Boolean(gl);
  } catch {
    support = false;
  }
  return support;
}

const subscribe = () => () => {};

/** Jarvis's orb: the 3D version where possible, the 2D canvas otherwise. */
export function Orb(props: OrbProps) {
  const capable = useSyncExternalStore(subscribe, supports3D, () => false);
  const [failed, setFailed] = useState(false);
  return capable && !failed ? <Orb3D {...props} onFail={() => setFailed(true)} /> : <Orb2D {...props} />;
}

