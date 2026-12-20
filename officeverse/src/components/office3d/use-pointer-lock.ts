"use client";

import { useCallback, useEffect, useState } from "react";
import { isTypingTarget } from "./use-movement-keys";

export type PointerLock = {
  /** the pointer is locked to the 3D view: the mouse turns the camera */
  locked: boolean;
  /** why the last request failed, shown for a few seconds */
  error: string | null;
  toggle: () => void;
  release: () => void;
};

function lockMessage(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotSupportedError") return "This browser doesn't support mouse lock.";
  if (name === "WrongDocumentError") return "Mouse lock isn't allowed in this window (e.g. an embedded preview). Open the office in a normal browser tab, or drag to look around.";
  // Chrome refuses a new lock for about a second after Esc released the last one
  return "The browser didn't allow mouse lock just now. Click the office, then press L again.";
}

/**
 * L toggles pointer lock on the 3D view. While locked the cursor is hidden and the mouse turns the
 * camera; unlocked (L again, or Esc), the mouse is free for clicking people and the HUD. `enabled`
 * false (e.g. a profile panel is open) releases the lock and ignores L.
 */
export function usePointerLock(target: HTMLElement | null, enabled: boolean): PointerLock {
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    const changed = () => {
      const on = document.pointerLockElement === target;
      setLocked(on);
      if (on) setError(null);
    };
    const failed = () => {
      setLocked(false);
      setError(lockMessage(null));
    };
    document.addEventListener("pointerlockchange", changed);
    document.addEventListener("pointerlockerror", failed);
    return () => {
      document.removeEventListener("pointerlockchange", changed);
      document.removeEventListener("pointerlockerror", failed);
      if (document.pointerLockElement === target) document.exitPointerLock();
    };
  }, [target]);

  const release = useCallback(() => {
    if (document.pointerLockElement) document.exitPointerLock();
  }, []);

  const request = useCallback(() => {
    if (!target) return;
    if (typeof target.requestPointerLock !== "function") {
      setError(lockMessage(new DOMException("", "NotSupportedError")));
      return;
    }
    try {
      // a promise in current browsers, undefined in older ones
      const pending = target.requestPointerLock() as Promise<void> | undefined;
      pending?.catch?.((e: unknown) => setError(lockMessage(e)));
    } catch (e) {
      setError(lockMessage(e));
    }
  }, [target]);

  const toggle = useCallback(() => {
    if (target && document.pointerLockElement === target) release();
    else request();
  }, [target, release, request]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "KeyL" || e.repeat || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (!enabled) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, toggle]);

  useEffect(() => {
    if (!enabled) release();
  }, [enabled, release]);

  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(() => setError(null), 5000);
    return () => window.clearTimeout(t);
  }, [error]);

  return { locked, error, toggle, release };
}
