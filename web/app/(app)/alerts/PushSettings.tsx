"use client";

import { useEffect, useState } from "react";
import { turnOnAlerts } from "@/lib/push/client";
import { DEFAULT_PUSH_PREFS, type PushPrefs } from "@/lib/push-prefs";
import { isIos, isStandalone } from "../install";

type Props = { vapidPublicKey: string };
type State = "loading" | "unsupported" | "needs-install" | "denied" | "off" | "on";

export function PushSettings({ vapidPublicKey }: Props) {
  const [state, setState] = useState<State>("loading");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<PushPrefs>(DEFAULT_PUSH_PREFS);
  const [message, setMessage] = useState("");

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        setState(isIos() && !isStandalone() ? "needs-install" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.getSubscription();
      setEndpoint(sub?.endpoint ?? null);
      if (sub) {
        const res = await fetch(`/api/push/prefs?endpoint=${encodeURIComponent(sub.endpoint)}`);
        if (res.ok) setPrefs(((await res.json()) as { prefs: PushPrefs }).prefs);
      }
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function enable() {
    setMessage("");
    try {
      const sub = await turnOnAlerts(vapidPublicKey);
      setEndpoint(sub.endpoint);
      setState("on");
    } catch (err) {
      setState(Notification.permission === "denied" ? "denied" : "off");
      setMessage(err instanceof Error ? err.message : "Couldn't turn on alerts");
    }
  }

  async function disable() {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await fetch("/api/push/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
      await sub.unsubscribe();
    }
    setEndpoint(null);
    setState("off");
  }

  async function savePrefs(next: PushPrefs) {
    setPrefs(next);
    if (!endpoint) return;
    const res = await fetch("/api/push/prefs", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint, prefs: next }),
    });
    setMessage(res.ok ? "Saved" : "Couldn't save preferences");
  }

  const toggleType = (type: string, on: boolean) =>
    savePrefs({ ...prefs, types: on ? [...new Set([...prefs.types, type])] : prefs.types.filter((t) => t !== type) });

  if (state === "loading") return <p className="muted">Checking this browser…</p>;
  if (state === "needs-install") {
    return (
      <div className="callout">
        On iPhone and iPad, alerts only work from the Home Screen app: tap <b>Share → Add to Home Screen</b>, open CDC
        Board from there, and come back to this page.
      </div>
    );
  }
  if (state === "unsupported") return <div className="callout warn">This browser can&apos;t receive push alerts.</div>;
  if (state === "denied") {
    return <div className="callout warn">Notifications are blocked for this site. Allow them in your browser settings.</div>;
  }

  return (
    <div className="card card-pad" style={{ display: "grid", gap: 16, maxWidth: 620 }}>
      <div className="toolbar" style={{ margin: 0 }}>
        {state === "on" ? (
          <>
            <span className="badge open">Alerts on</span>
            <button type="button" className="btn ghost" onClick={disable}>
              Turn off
            </button>
          </>
        ) : (
          <button type="button" className="btn" onClick={enable} disabled={!vapidPublicKey}>
            Turn on alerts
          </button>
        )}
      </div>

      {state === "on" && (
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 10 }}>
          <legend className="small muted">What to send</legend>
          {[
            ["notice.new", "New notices"],
            ["job.new", "New jobs"],
            ["job.window_changed", "Resume window changes"],
            ["deadline", "Deadline reminders"],
          ].map(([type, label]) => (
            <label key={type} className="check">
              <input type="checkbox" checked={prefs.types.includes(type)} onChange={(e) => toggleType(type, e.target.checked)} />
              {label}
            </label>
          ))}
          <label className="check">
            Job alerts for
            <select
              value={prefs.jobsScope}
              onChange={(e) => savePrefs({ ...prefs, jobsScope: e.target.value === "all" ? "all" : "eligible" })}
            >
              <option value="eligible">jobs I&apos;m eligible for or starred</option>
              <option value="all">all jobs</option>
            </select>
          </label>
          <label className="check">
            Only companies containing
            <input
              type="text"
              defaultValue={prefs.companyContains}
              onBlur={(e) => savePrefs({ ...prefs, companyContains: e.target.value })}
            />
          </label>
        </fieldset>
      )}
      {message && <p className="small muted" role="status">{message}</p>}
    </div>
  );
}
