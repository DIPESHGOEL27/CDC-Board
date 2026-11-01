"use client";

import { EASYERP_EXTENSION_ID, storeUrl } from "@/lib/extensions";
import { useDismissed } from "./useDismissed";

/** A one-line suggestion to install EasyERP AutoLogin; hidden for good once dismissed. */
export function EasyErpTip() {
  const [hidden, dismiss] = useDismissed("cdc.easyErpTipHidden");
  if (hidden) return null;
  return (
    <aside className="tip" aria-label="Tip">
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 128 px PNG; nothing to optimise */}
      <img src="/icons/easyerp-128.png" alt="" width={36} height={36} />
      <p>
        <b>Stay signed in to ERP.</b> EasyERP AutoLogin fills the ERP sign-in, requests the OTP and keeps your session
        alive, so your extension keeps the board and your alerts fresh.
      </p>
      <a className="btn ghost" href={storeUrl(EASYERP_EXTENSION_ID)} target="_blank" rel="noopener noreferrer">
        Add EasyERP
      </a>
      <button type="button" className="icon-btn" aria-label="Hide this tip" onClick={dismiss}>
        ×
      </button>
    </aside>
  );
}
