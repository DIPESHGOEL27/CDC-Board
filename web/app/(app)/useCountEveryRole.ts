"use client";

import { useSyncExternalStore } from "react";

// Applications are counted the effective way by default: a company with a preference form counts once, however many
// of its roles the student applied to (lib/jobs/preferences.ts). "Count every role" is this browser's choice, shared
// by the Board and the Jobs page.
const KEY = "cdc.countEveryRole";
const EVENT = "cdc:count-every-role";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function useCountEveryRole(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, read, () => false);
  const set = (next: boolean) => {
    try {
      if (next) localStorage.setItem(KEY, "1");
      else localStorage.removeItem(KEY);
    } catch {
      // storage blocked: the choice lasts until the page reloads
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [on, set];
}
