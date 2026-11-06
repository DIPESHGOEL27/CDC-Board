"use client";

import { useState } from "react";
import { createDoneSaver, type SendDone } from "@/lib/actions/done-saver";

const sendDone: SendDone = (key, done) =>
  fetch("/api/actions/done", {
    method: done ? "PUT" : "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key }),
  }).then((res) => res.ok);

/** The forms and portals the student ticked off, each with when ("4 Nov, 10:32 pm", or "just now"). */
export function useDoneMarks(initial: [key: string, when: string][]) {
  const [done, setDone] = useState(() => new Map(initial));
  const [toggle] = useState(() =>
    createDoneSaver(initial, sendDone, (key, when) =>
      setDone((prev) => {
        const next = new Map(prev);
        if (when) next.set(key, when);
        else next.delete(key);
        return next;
      }),
    ),
  );
  return { done, toggle };
}
