"use client";

import { promptInstall, type InstallKind } from "./install";

type Props = { kind: InstallKind; onDismiss: () => void };

/** On a phone: put CDC Board on the home screen. On iPhone that is also what makes alerts work. */
export function InstallTip({ kind, onDismiss }: Props) {
  return (
    <aside className="tip tip-strong" aria-labelledby="install-app">
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 128 px PNG; nothing to optimise */}
      <img src="/icons/icon-128.png" alt="" width={44} height={44} />
      <div className="tip-body">
        {kind === "ios" ? (
          <>
            <p id="install-app">
              <b>Add CDC Board to your Home Screen.</b> On iPhone, deadline alerts only arrive in the Home Screen app.
            </p>
            <p className="small muted">
              Tap <b>Share</b>, then <b>Add to Home Screen</b>.
            </p>
          </>
        ) : (
          <>
            <p id="install-app">
              <b>Install CDC Board as an app.</b> It opens full screen from your home screen, one tap away when a
              deadline is close.
            </p>
            {kind === "menu" && (
              <p className="small muted">
                Open your browser&apos;s menu and choose <b>Install app</b> or <b>Add to Home screen</b>.
              </p>
            )}
          </>
        )}
      </div>
      {kind === "prompt" && (
        <button type="button" className="btn" onClick={() => void promptInstall()}>
          Install
        </button>
      )}
      <button type="button" className="icon-btn" aria-label="Hide this tip" onClick={onDismiss}>
        ×
      </button>
    </aside>
  );
}
