"use client";

import { useSyncExternalStore } from "react";

const MINUTE_MS = 60_000;
const CHECK_MS = 15_000;

function subscribe(onChange: () => void) {
  const id = setInterval(onChange, CHECK_MS);
  return () => clearInterval(id);
}
const thisMinute = () => Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;

/**
 * The time to the minute, so countdowns and "missed" keep up in a tab left open. While hydrating it is the server's
 * render time, so the first render matches what the server sent.
 */
export function useNow(renderedAt: string): number {
  const server = new Date(renderedAt).getTime();
  return useSyncExternalStore(subscribe, thisMinute, () => server);
}
