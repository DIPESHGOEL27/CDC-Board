"use client";

import { CDC_BOARD_EXTENSION_ID, EASYERP_EXTENSION_ID, storeUrl } from "@/lib/extensions";
import { useDismissed } from "./useDismissed";

/** For students on a computer who haven't connected the extension yet: what it does and the three steps. */
export function ExtensionPrompt() {
  const [hidden, dismiss] = useDismissed("cdc.extensionPromptHidden");
  if (hidden) return null;
  return (
    <aside className="tip tip-strong" aria-labelledby="get-extension">
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 128 px PNG; nothing to optimise */}
      <img src="/icons/icon-128.png" alt="" width={44} height={44} />
      <div className="tip-body">
        <p id="get-extension">
          <b>Get CDC Board on Chrome.</b> It shows the CV deadlines and notices from your ERP, alerts you before jobs
          you haven&apos;t applied to close, and keeps this board fresh for everyone.
        </p>
        <ol className="tip-steps">
          <li>Add it to Chrome.</li>
          <li>Sign in to ERP as usual; it reads your notices and jobs on its own.</li>
          <li>
            In the extension, open Settings and click <b>Connect to CDC Board</b>.
          </li>
        </ol>
        <p className="small muted">
          Tip:{" "}
          <a href={storeUrl(EASYERP_EXTENSION_ID)} target="_blank" rel="noopener noreferrer">
            EasyERP AutoLogin
          </a>{" "}
          keeps you signed in to ERP so it never misses an update.
        </p>
      </div>
      <a className="btn" href={storeUrl(CDC_BOARD_EXTENSION_ID)} target="_blank" rel="noopener noreferrer">
        Add to Chrome
      </a>
      <button type="button" className="icon-btn" aria-label="Hide this" onClick={dismiss}>
        ×
      </button>
    </aside>
  );
}
