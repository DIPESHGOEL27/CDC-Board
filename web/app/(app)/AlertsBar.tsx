"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { currentSubscription, pushSupported, turnOnAlerts } from "@/lib/push/client";
import { isIos, isPhone, isStandalone } from "./install";

const noSubscription = () => () => {};

/** Alerts could be on in this browser and aren't (not blocked; iPhone needs the installed app, which Home covers). */
async function canTurnOnHere(): Promise<boolean> {
  if (!pushSupported() || (isIos() && !isStandalone()) || Notification.permission === "denied") return false;
  return !(await currentSubscription());
}

/**
 * On every page, on a phone without alerts: one tap turns them on. Students told us they didn't know alerts had to
 * be switched on, and missed their test rooms. They can turn them off on the Alerts page.
 */
export function AlertsBar() {
  const phone = useSyncExternalStore(noSubscription, isPhone, () => false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    canTurnOnHere()
      .then(setShow)
      .catch(() => setShow(false));
  }, []);

  if (!phone || !show) return null;

  async function enable() {
    setBusy(true);
    setError("");
    try {
      await turnOnAlerts();
      setShow(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't turn on alerts. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="tip tip-strong alerts-bar" aria-label="Alerts">
      <div className="tip-body">
        <p>
          <b>Your test room, the minute CDC posts it.</b> Turn on alerts on this phone for room numbers, CV deadlines and new
          notices.
        </p>
        {error && (
          <p className="small" role="alert">
            {error}
          </p>
        )}
      </div>
      <button type="button" className="btn" onClick={enable} disabled={busy}>
        {busy ? "Turning on…" : "Turn on alerts"}
      </button>
    </aside>
  );
}
