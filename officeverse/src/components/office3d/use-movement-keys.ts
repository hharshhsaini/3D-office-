"use client";

import { useEffect, useRef } from "react";
import type { MoveInput } from "@/lib/office3d/locomotion";

type Dir = "f" | "b" | "l" | "r";

/** W/S and Up/Down walk forward and back; A/D and Left/Right walk left and right (camera-relative). */
const KEYS: Record<string, Dir> = {
  KeyW: "f",
  ArrowUp: "f",
  KeyS: "b",
  ArrowDown: "b",
  KeyA: "l",
  ArrowLeft: "l",
  KeyD: "r",
  ArrowRight: "r",
};

/** True while the user is typing in a field, so game keys don't move the character. */
export function isTypingTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)));
}

/**
 * Held movement keys, read every frame by the player controller. Keys held while focus moves into
 * a text field, or while the tab loses focus, are released so the character never walks on alone.
 */
export function useMovementKeys() {
  const pressed = useRef(new Set<Dir>());
  const running = useRef(false);

  useEffect(() => {
    const keys = pressed.current;
    const down = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Shift") running.current = true;
      const dir = KEYS[e.code];
      if (!dir) return;
      e.preventDefault(); // arrows would scroll the page
      keys.add(dir);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Shift") running.current = false;
      const dir = KEYS[e.code];
      if (dir) keys.delete(dir);
    };
    const clear = () => {
      keys.clear();
      running.current = false;
    };
    const focusIn = (e: FocusEvent) => {
      if (isTypingTarget(e.target)) clear();
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") clear();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    window.addEventListener("focusin", focusIn);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
      window.removeEventListener("focusin", focusIn);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);

  return { pressed, running };
}

/** The held keys as a movement input (opposite keys cancel out). */
export function readInput(pressed: ReadonlySet<Dir>): MoveInput {
  return {
    forward: Number(pressed.has("f")) - Number(pressed.has("b")),
    strafe: Number(pressed.has("r")) - Number(pressed.has("l")),
  };
}
