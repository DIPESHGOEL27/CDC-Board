"use client";

import { useSyncExternalStore } from "react";
import { EASYERP_EXTENSION_ID, storeUrl } from "@/lib/extensions";

const HIDDEN_KEY = "cdc.easyErpTipHidden"; // this browser only
const HIDDEN_EVENT = "cdc:easyerp-tip";
let memoryHidden = false; // when the browser blocks storage

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(HIDDEN_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(HIDDEN_EVENT, onChange);
  };
}

function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return memoryHidden;
  }
}

function hide() {
  memoryHidden = true;
  try {
    localStorage.setItem(HIDDEN_KEY, "1");
  } catch {
    // storage blocked: memoryHidden hides it for this visit
  }
  window.dispatchEvent(new Event(HIDDEN_EVENT));
}

/** A one-line suggestion to install EasyERP AutoLogin; hidden for good once dismissed. */
export function EasyErpTip() {
  // Hidden on the server, so a dismissed tip never flashes in before the browser's choice is read.
  const hidden = useSyncExternalStore(subscribe, readHidden, () => true);
  if (hidden) return null;
  return (
    <aside className="easyerp-tip" aria-label="Tip">
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 128 px PNG; nothing to optimise */}
      <img src="/icons/easyerp-128.png" alt="" width={36} height={36} />
      <p>
        <b>Stay signed in to ERP.</b> EasyERP AutoLogin fills the ERP sign-in, requests the OTP and keeps your session
        alive, so your extension keeps the board and your alerts fresh.
      </p>
      <a className="btn ghost" href={storeUrl(EASYERP_EXTENSION_ID)} target="_blank" rel="noopener noreferrer">
        Add EasyERP
      </a>
      <button type="button" className="icon-btn" aria-label="Hide this tip" onClick={hide}>
        ×
      </button>
    </aside>
  );
}
