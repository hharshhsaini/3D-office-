"use client";

import { useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { PerspectiveCamera, Vector3, type Group } from "three";

// same sizing as drei <Html distanceFactor={8}>
const DISTANCE_FACTOR = 8;
const MIN_SCALE = 0.35;
const MAX_SCALE = 1.4;

const worldPos = new Vector3();
const cameraPos = new Vector3();

/**
 * A text tag pinned to a point in the scene, drawn as plain DOM over the canvas.
 *
 * drei's <Html> renders through a nested React root and unmounts it synchronously, which
 * throws under React 19 when the canvas leaves the page. This tag builds its nodes directly
 * (textContent only, so names are never parsed as HTML) and just moves them every frame.
 */
export function SceneLabel({
  position,
  title,
  subtitle,
  color,
  emphasised,
  photoUrl,
  badge,
  status,
}: {
  position: [number, number, number];
  title: string;
  subtitle?: string | null;
  color: string;
  emphasised: boolean;
  /** signed profile picture URL */
  photoUrl?: string | null;
  /** small warning pill, e.g. "3D model pending" */
  badge?: string | null;
  /** a coloured line under the name, e.g. today's report */
  status?: { text: string; tone: "ok" | "warn" | "bad" } | null;
}) {
  const anchor = useRef<Group>(null);
  const statusText = status?.text ?? null;
  const statusTone = status?.tone ?? "ok";
  const gl = useThree((s) => s.gl);
  const tag = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const host = gl.domElement.parentElement;
    if (!host) return;
    const el = document.createElement("div");
    el.style.cssText = "position:absolute;top:0;left:0;transform-origin:0 0;pointer-events:none;display:none;";
    host.appendChild(el);
    tag.current = el;
    return () => {
      el.remove();
      tag.current = null;
    };
  }, [gl]);

  // runs after the effect above, so the tag exists
  useLayoutEffect(() => {
    const el = tag.current;
    if (!el) return;
    const box = document.createElement("div");
    box.className = `flex items-center gap-2 whitespace-nowrap rounded-xl border px-2 py-1 transition-opacity ${emphasised ? "opacity-100" : "opacity-75"}`;
    box.style.borderColor = color;
    box.style.background = "rgba(10,12,15,0.86)";
    if (photoUrl) {
      const img = document.createElement("img");
      img.src = photoUrl;
      img.alt = "";
      img.className = "size-6 rounded-full object-cover";
      box.append(img);
    }
    const text = document.createElement("div");
    text.className = "text-left";
    const name = document.createElement("p");
    name.className = "text-xs font-semibold text-ink-100";
    name.textContent = title;
    text.append(name);
    if (subtitle) {
      const detail = document.createElement("p");
      detail.className = "text-[10px] text-ink-400";
      detail.textContent = subtitle;
      text.append(detail);
    }
    if (statusText) {
      const line = document.createElement("p");
      const tone = { ok: "text-ok", warn: "text-warn", bad: "text-bad" }[statusTone];
      line.className = `flex items-center gap-1 text-[10px] font-medium ${tone}`;
      const dot = document.createElement("span");
      dot.className = "inline-block size-1.5 rounded-full bg-current";
      line.append(dot, document.createTextNode(statusText));
      text.append(line);
    }
    if (badge) {
      const pill = document.createElement("p");
      pill.className = "mt-0.5 inline-block rounded-full border border-warn/40 bg-warn/10 px-1.5 text-[9px] uppercase tracking-wider text-warn";
      pill.textContent = badge;
      text.append(pill);
    }
    box.append(text);
    el.replaceChildren(box);
  }, [gl, title, subtitle, color, emphasised, photoUrl, badge, statusText, statusTone]);

  useFrame(({ camera, size }) => {
    const group = anchor.current;
    const el = tag.current;
    if (!group || !el) return;
    worldPos.setFromMatrixPosition(group.matrixWorld);
    cameraPos.setFromMatrixPosition(camera.matrixWorld);
    const distance = worldPos.distanceTo(cameraPos);
    worldPos.project(camera);
    // behind the camera or well off screen
    if (worldPos.z > 1 || Math.abs(worldPos.x) > 1.2 || Math.abs(worldPos.y) > 1.2) {
      el.style.display = "none";
      return;
    }
    const x = (worldPos.x * 0.5 + 0.5) * size.width;
    const y = (-worldPos.y * 0.5 + 0.5) * size.height;
    let scale = 1;
    if (camera instanceof PerspectiveCamera) {
      const viewHeight = 2 * Math.tan((camera.fov * Math.PI) / 360) * distance;
      scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, DISTANCE_FACTOR / viewHeight));
    }
    el.style.display = "";
    el.style.zIndex = String(Math.max(0, 20 - Math.round(distance)));
    el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale}) translate(-50%, -50%)`;
  });

  return <group ref={anchor} position={position} />;
}
