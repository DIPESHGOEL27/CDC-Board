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

export function SendNudgesButton({ students }: { students: number }) {
  const { busy, run } = useAction();
  return (
    <button
      type="button"
      className="btn"
      disabled={busy || students === 0}
      onClick={() => run(`Send these nudges to ${students} students now?`, "/api/admin/nudges", { method: "POST" })}
    >
      {busy ? "Sending…" : `Send to ${students} students`}
    </button>
  );
}
