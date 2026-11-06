"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

async function send(method: "PUT" | "DELETE", key: string, label?: string): Promise<boolean> {
  const res = await fetch("/api/admin/schedule", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key, label }),
  }).catch(() => null);
  return Boolean(res?.ok);
}

/** Admins only: takes a session off everyone's schedule, after asking. */
export function RemoveSession({ sessionKey, label }: { sessionKey: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function remove() {
    if (!window.confirm(`Remove "${label}" from everyone's schedule?\n\nUse this when CDC cancelled it or a notice was read wrongly. You can restore it below.`)) return;
    setBusy(true);
    const ok = await send("PUT", sessionKey, label);
    setBusy(false);
    setFailed(!ok);
    if (ok) router.refresh();
  }
  return (
    <span className="session-admin">
      <button type="button" className="btn ghost small-btn" onClick={remove} disabled={busy} aria-label={busy ? `Removing ${label}` : `Remove ${label} from the schedule`}>
        {busy ? "Removing…" : "Remove"}
      </button>
      {failed && <span className="small muted"> Couldn&apos;t remove it. Try again.</span>}
    </span>
  );
}

type Removal = { sessionKey: string; label: string; removedBy: string };

/** Admins only: the sessions removed by hand, each with a way back. */
export function RemovedSessions({ removals }: { removals: Removal[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  if (!removals.length) return null;
  async function restore(key: string) {
    setBusy(key);
    const ok = await send("DELETE", key);
    setFailed(ok ? null : key);
    if (ok) router.refresh();
    setBusy(null);
  }
  return (
    <details className="card card-pad removed-sessions">
      <summary>Removed by an admin ({removals.length})</summary>
      <ul className="list">
        {removals.map((r) => (
          <li key={r.sessionKey} className="removed-row">
            <span>
              {r.label || r.sessionKey}
              <span className="small muted"> · by {r.removedBy}</span>
            </span>
            <button type="button" className="btn ghost small-btn" onClick={() => restore(r.sessionKey)} disabled={busy === r.sessionKey}>
              Restore
            </button>
            {failed === r.sessionKey && <span className="small muted">Couldn&apos;t restore it. Try again.</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}
