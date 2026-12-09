"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { CDC_BOARD_EXTENSION_ID, storeUrl } from "@/lib/extensions";
import { HomeTips } from "./HomeTips";
import { installKind, isPhone, promptInstall, subscribeInstall } from "./install";
import { useDismissed } from "./useDismissed";

export type SetupState = { hasExtension: boolean; hasAlerts: boolean; hasRoll: boolean };

const noSubscription = () => () => {};
const deviceKind = () => (isPhone() ? "phone" : "computer");

type Step = { key: string; done: boolean; title: string; why: string; action: React.ReactNode };

/**
 * The three things that make the board work for a student, with how far they've got: the extension keeping their own
 * ERP in sync, alerts on their phone, and their roll number for test rooms. Gone once all three are done.
 */
export function SetupChecklist({ hasExtension, hasAlerts, hasRoll }: SetupState) {
  const device = useSyncExternalStore(noSubscription, deviceKind, () => null);
  const install = useSyncExternalStore(subscribeInstall, installKind, () => null);
  const [hidden, hide] = useDismissed("cdc.setupHidden");
  if (device === null || (hasExtension && hasAlerts && hasRoll)) return null;
  // Hidden by the student: this device's usual tip instead.
  if (hidden) return <HomeTips hasExtension={hasExtension} />;

  const steps: Step[] = [
    {
      key: "extension",
      done: hasExtension,
      title: "Add the CDC Board extension to Chrome",
      why:
        device === "phone"
          ? "On your laptop. It keeps your applied status, the jobs open to you and your forms in sync with your own ERP, and the board fresh for everyone."
          : "It keeps your applied status, the jobs open to you and your forms in sync with your own ERP, and the board fresh for everyone.",
      action:
        device === "computer" ? (
          <>
            <a className="btn" href={storeUrl(CDC_BOARD_EXTENSION_ID)} target="_blank" rel="noopener noreferrer">
              Add to Chrome
            </a>
            <Link prefetch={false} className="btn ghost" href="/setup#extension">
              How
            </Link>
          </>
        ) : (
          <Link prefetch={false} className="btn ghost" href="/setup#extension">
            How
          </Link>
        ),
    },
    {
      key: "alerts",
      done: hasAlerts,
      title: device === "phone" ? "Install the app and turn on alerts" : "Get alerts on your phone",
      why: "Your test room, deadlines closing and new notices reach you even with your laptop shut.",
      action:
        device === "phone" && install === "prompt" ? (
          <button type="button" className="btn" onClick={() => void promptInstall()}>
            Install app
          </button>
        ) : device === "phone" && install ? (
          <Link prefetch={false} className="btn ghost" href="/setup#phone">
            How
          </Link>
        ) : (
          <>
            <Link prefetch={false} className="btn" href="/alerts">
              Turn on alerts
            </Link>
            {device === "computer" && (
              <Link prefetch={false} className="btn ghost" href="/setup#phone">
                On my phone
              </Link>
            )}
          </>
        ),
    },
    {
      key: "roll",
      done: hasRoll,
      title: "Save your roll number",
      why: "Your test room comes to your phone the moment CDC posts the room list.",
      action: (
        <Link prefetch={false} className="btn ghost" href="/alerts#rooms-title">
          Save it
        </Link>
      ),
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <section className="card setup" aria-labelledby="setup-title">
      <div className="card-pad setup-head">
        <div>
          <h2 id="setup-title">Set up CDC Board</h2>
          <p className="small muted card-note">
            {doneCount} of {steps.length} done · <Link prefetch={false} href="/setup">Full guide</Link>
          </p>
        </div>
        <button type="button" className="icon-btn" aria-label="Hide this checklist" onClick={hide}>
          ×
        </button>
      </div>
      <ol className="list setup-steps">
        {steps.map((s) => (
          <li key={s.key} className={s.done ? "is-done" : undefined}>
            <span className={`setup-mark${s.done ? " done" : ""}`} aria-hidden="true">
              {s.done ? "✓" : ""}
            </span>
            <div className="setup-body">
              <b>{s.title}</b>
              <span className="small muted">{s.done ? "Done." : s.why}</span>
            </div>
            {!s.done && <div className="todo-actions">{s.action}</div>}
          </li>
        ))}
      </ol>
    </section>
  );
}
