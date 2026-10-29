"use client";

import { useState } from "react";

export function RevokeAllButton() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function revokeAll() {
    if (!window.confirm("Revoke every extension key? Connected extensions stop syncing until you connect again.")) return;
    setBusy(true);
    const res = await fetch("/api/extension/revoke-all", { method: "POST" });
    setBusy(false);
    const data = (await res.json().catch(() => ({}))) as { revoked?: number };
    setMessage(res.ok ? `Revoked ${data.revoked ?? 0} key(s).` : "That didn't work. Try again.");
  }

  return (
    <div>
      <button type="button" className="btn ghost" disabled={busy} onClick={revokeAll}>
        Revoke all my extension keys
      </button>
      {message && (
        <p className="small muted" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
