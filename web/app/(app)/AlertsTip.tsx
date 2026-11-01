"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useDismissed } from "./useDismissed";

/** Whether this browser already receives the board's push alerts. */
async function subscribedHere(): Promise<boolean> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return false;
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  return Boolean(await reg?.pushManager.getSubscription());
}

/** On a phone: deadline reminders and new notices need alerts turned on in this browser (or the iPhone app). */
export function AlertsTip() {
  const [hidden, dismiss] = useDismissed("cdc.alertsTipHidden");
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  useEffect(() => {
    subscribedHere()
      .then(setSubscribed)
      .catch(() => setSubscribed(false));
  }, []);
  if (hidden || subscribed !== false) return null;
  return (
    <aside className="tip" aria-label="Tip">
      <p>
        <b>Get reminders on this phone.</b> Alerts before CV deadlines close, and for new notices. Mark a job applied or
        not interested to stop its reminders.
      </p>
      <Link className="btn" href="/alerts">
        Turn on alerts
      </Link>
      <button type="button" className="icon-btn" aria-label="Hide this tip" onClick={dismiss}>
        ×
      </button>
    </aside>
  );
}
