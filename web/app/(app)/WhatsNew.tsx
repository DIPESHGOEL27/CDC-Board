"use client";

import Link from "next/link";
import { ANNOUNCEMENTS } from "@/lib/announcements";
import { useDismissed } from "./useDismissed";

// The same news students with alerts get as a push, on the Board for everyone. Hiding it lasts until the next item.
const latest = ANNOUNCEMENTS[ANNOUNCEMENTS.length - 1];

export function WhatsNew() {
  const [hidden, hide] = useDismissed(`cdc.whatsNewHidden.${latest?.id ?? "none"}`);
  if (!latest || hidden) return null;
  return (
    <aside className="tip" aria-labelledby="whats-new">
      <div className="tip-body">
        <p id="whats-new">
          <b>New on CDC Board</b>
        </p>
        {ANNOUNCEMENTS.map((a) => (
          <p key={a.id}>
            <b>{a.title}.</b> {a.body} <Link prefetch={false} href={a.url}>{a.url === "/extension" ? "About the extension" : "Open Jobs"}</Link>
          </p>
        ))}
      </div>
      <button type="button" className="icon-btn" aria-label="Hide what's new" onClick={hide}>
        ×
      </button>
    </aside>
  );
}
