import type { Metadata } from "next";
import Link from "next/link";
import { CDC_BOARD_EXTENSION_ID, EASYERP_EXTENSION_ID, storeUrl } from "@/lib/extensions";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Get started" };

/** How to set up the extension, the phone app with alerts, and room alerts, step by step for each device. */
export default async function SetupPage() {
  await requireUser();
  return (
    <>
      <section className="page-head">
        <h1>Get started</h1>
        <p className="muted">
          Three things make CDC Board work for you: the extension on your laptop, alerts on your phone, and your roll
          number for test rooms. Each takes a minute.
        </p>
      </section>

      <div className="guide">
        <section className="card card-pad" id="extension" aria-labelledby="g-extension">
          <h2 id="g-extension">1. The CDC Board extension, on your laptop</h2>
          <p className="muted">
            It reads your own ERP while you&apos;re signed in, so the board knows which jobs are open to you, which you
            applied to, and which forms are yours. Every student running it also keeps the notices and jobs fresh for
            everyone.
          </p>
          <ol className="guide-steps">
            <li>
              Open the extension on the{" "}
              <a href={storeUrl(CDC_BOARD_EXTENSION_ID)} target="_blank" rel="noopener noreferrer">
                Chrome Web Store
              </a>{" "}
              and click <b>Add to Chrome</b>, then <b>Add extension</b>.
            </li>
            <li>
              Pin it: click the puzzle piece next to Chrome&apos;s address bar, then the pin beside <b>CDC Board</b>.
            </li>
            <li>Sign in to ERP as usual. The extension reads your notices and jobs on its own from then on.</li>
            <li>
              Click the CDC Board icon, open <b>Settings</b> and click <b>Connect to CDC Board</b>. Choose your
              institute account.
            </li>
          </ol>
          <p className="small muted">
            Tip: ERP signs you out often. With{" "}
            <a href={storeUrl(EASYERP_EXTENSION_ID)} target="_blank" rel="noopener noreferrer">
              EasyERP AutoLogin
            </a>{" "}
            your session stays alive, so your board stays in sync without you signing in again.
          </p>
        </section>

        <section className="card card-pad" id="phone" aria-labelledby="g-phone">
          <h2 id="g-phone">2. The app and alerts, on your phone</h2>
          <p className="muted">
            Your test room, deadlines about to close and new notices arrive as notifications, even with your laptop
            shut.
          </p>
          <div className="guide-cols">
            <div>
              <h3>Android (Chrome)</h3>
              <ol className="guide-steps">
                <li>
                  Open <b>cdc-board.vercel.app</b> in Chrome and sign in with your institute account.
                </li>
                <li>
                  Tap <b>Install app</b> on the Board page, or open Chrome&apos;s <b>⋮</b> menu and choose{" "}
                  <b>Install app</b> (or <b>Add to Home screen</b>).
                </li>
                <li>Open CDC Board from your home screen.</li>
                <li>
                  Go to <b>Alerts</b>, tap <b>Turn on</b>, and allow notifications.
                </li>
              </ol>
            </div>
            <div>
              <h3>iPhone (Safari)</h3>
              <ol className="guide-steps">
                <li>
                  Open <b>cdc-board.vercel.app</b> in Safari.
                </li>
                <li>
                  Tap <b>Share</b> (the square with an arrow), then <b>Add to Home Screen</b>, then <b>Add</b>.
                </li>
                <li>Open CDC Board from your Home Screen and sign in with your institute account.</li>
                <li>
                  Go to <b>Alerts</b>, tap <b>Turn on</b>, and allow notifications. On iPhone, alerts only work in the
                  Home Screen app (iOS 16.4 or later).
                </li>
              </ol>
            </div>
          </div>
          <p className="small muted">
            On your laptop too? Open <Link href="/alerts">Alerts</Link> there and turn them on for that browser as well.
          </p>
        </section>

        <section className="card card-pad" id="rooms" aria-labelledby="g-rooms">
          <h2 id="g-rooms">3. Your roll number, for test rooms</h2>
          <p className="muted">
            CDC posts the room list shortly before a test. The board reads it and sends you your room, so you
            don&apos;t have to open a PDF on the way.
          </p>
          <ol className="guide-steps">
            <li>
              Open <Link href="/alerts#rooms-title">Alerts</Link> and find <b>Test room alerts</b>.
            </li>
            <li>
              Enter your roll number as ERP shows it (like 22CS10001) and save.
            </li>
          </ol>
        </section>
      </div>
    </>
  );
}
