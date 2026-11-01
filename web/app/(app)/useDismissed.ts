"use client";

import { useSyncExternalStore } from "react";

const EVENT = "cdc:dismissed";
const memory = new Set<string>(); // when the browser blocks storage

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

/**
 * Whether the tip stored under `key` was dismissed in this browser, and a function that dismisses it for good.
 * Hidden during server rendering, so a dismissed tip never flashes in before the browser's choice is read.
 */
export function useDismissed(key: string): [boolean, () => void] {
  const hidden = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(key) === "1" || memory.has(key);
      } catch {
        return memory.has(key);
      }
    },
    () => true,
  );
  const dismiss = () => {
    memory.add(key);
    try {
      localStorage.setItem(key, "1");
    } catch {
      // storage blocked: the in-memory set hides it for this visit
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [hidden, dismiss];
}
