"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run(confirmText: string, url: string, init: RequestInit) {
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    const res = await fetch(url, init);
    setBusy(false);
    if (!res.ok) window.alert("That didn't work. Check the server logs.");
    router.refresh();
  }
  return { busy, run };
}

export function RevertButton({ uploadId }: { uploadId: number }) {
  const { busy, run } = useAction();
  return (
    <button
      type="button"
      className="btn ghost"
      disabled={busy}
      onClick={() => run(`Remove every row upload #${uploadId} introduced?`, `/api/admin/uploads/${uploadId}`, { method: "DELETE" })}
    >
      Revert
    </button>
  );
}

export function DeleteAccountButton({ userId }: { userId: string }) {
  const { busy, run } = useAction();
  return (
    <button
      type="button"
      className="btn ghost"
      disabled={busy}
      onClick={() =>
        run("Delete this account and everything tied to it (keys, sightings, stars, alerts)? They can sign up again.", `/api/admin/users/${encodeURIComponent(userId)}`, {
          method: "DELETE",
        })
      }
    >
      Delete account
    </button>
  );
}

export function BanButton({ userId }: { userId: string }) {
  const { busy, run } = useAction();
  return (
    <button
      type="button"
      className="btn danger"
      disabled={busy}
      onClick={() =>
        run("Ban this contributor? Their keys, sessions, sightings and alerts are removed.", `/api/admin/users/${encodeURIComponent(userId)}/ban`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "admin" }),
        })
      }
    >
      Ban
    </button>
  );
}
