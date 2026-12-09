import type { Metadata } from "next";
import Link from "next/link";
import { CDC_BOARD_EXTENSION_ID, EASYERP_EXTENSION_ID, storeUrl } from "@/lib/extensions";

export const metadata: Metadata = { title: "Help and support" };

const EMAIL = "dipeshgoel@kgpian.iitkgp.ac.in";

export default function SupportPage() {
  return (
    <main className="shell" style={{ maxWidth: 760, paddingTop: 32, display: "grid", gap: 16 }}>
      <h1>Help and support</h1>
      <p>
        For the CDC Board website, the CDC Board Chrome extension and EasyERP AutoLogin. All three are unofficial and
        student-made; they are not affiliated with IIT Kharagpur.
      </p>

      <p>
        Setting up for the first time? The <Link prefetch={false} href="/guide">setup guide</Link> walks through every step, with fixes
        for the usual problems.
      </p>

      <h2>Contact</h2>
      <p>
        Email <a href={`mailto:${EMAIL}`}>{EMAIL}</a> with the extension&apos;s name and version (shown at
        chrome://extensions) and what you saw. Never send your ERP password, OTPs, security answers or cookies.
      </p>

      <h2 id="cdc-board" style={{ marginTop: 16 }}>CDC Board extension</h2>
      <p>
        <a href={storeUrl(CDC_BOARD_EXTENSION_ID)} target="_blank" rel="noopener noreferrer">
          Install or update CDC Board
        </a>{" "}
        from the Chrome Web Store.
      </p>
      <ul>
        <li>
          <b>The popup is empty or says you aren&apos;t signed in to ERP.</b> Sign in to ERP; the extension notices
          the sign-in and fills the popup on its own. If it stays empty, open the CDC notice board once.
        </li>
        <li>
          <b>No jobs appear.</b> The extension loads ERP&apos;s job list on its own after you sign in. If it stays
          empty, in ERP open CDC, then Application of Placement/Internship, once.
        </li>
        <li>
          <b>&quot;Connect to CDC Board&quot; says the extension isn&apos;t allowed to connect.</b> Update the extension
          to the latest version from the Chrome Web Store, then try again. If it persists, email us.
        </li>
        <li>
          <b>Alerts.</b> They come from the CDC Board app, not the extension: open the Alerts page on your phone or
          laptop and turn them on. On iPhone, add the board to your Home Screen first.
        </li>
        <li>
          <b>Reminders for a job you already applied to or don&apos;t want.</b> On the board, open the job and mark it
          Applied or Not interested, and the board stops reminding you about it. Jobs ERP shows you applied to are
          marked on their own while the extension&apos;s &quot;Show my applications on the board&quot; is on. For a form,
          press Done on it in the To do list.
        </li>
        <li>
          <b>Stop sharing.</b> Turn off &quot;Share what I can see&quot; in Settings, or disconnect from the CDC Board.
        </li>
      </ul>
      <p className="small">
        <Link prefetch={false} href="/privacy">CDC Board privacy policy</Link>
      </p>

      <h2 id="easyerp" style={{ marginTop: 16 }}>EasyERP AutoLogin</h2>
      <p>
        Signs you in to ERP and keeps you signed in, which the CDC Board extension needs.{" "}
        <a href={storeUrl(EASYERP_EXTENSION_ID)} target="_blank" rel="noopener noreferrer">
          Install EasyERP AutoLogin
        </a>{" "}
        from the Chrome Web Store.
      </p>
      <ul>
        <li>
          <b>The sign-in page isn&apos;t filled.</b> Open the popup: check that your details are saved and that
          &quot;Fill the sign-in page automatically&quot; is on. Type each security question the way ERP shows it.
        </li>
        <li>
          <b>The OTP isn&apos;t requested.</b> To protect your account, EasyERP requests an OTP at most once a minute and
          3 times in 15 minutes, and waits 15 minutes if ERP refuses one. Request it yourself on ERP if you need it sooner.
        </li>
        <li>
          <b>Signed out anyway.</b> The keep-alive stops after 2 hours without activity on ERP, and ERP can still end a
          session on its own. Sign in again; EasyERP fills the page.
        </li>
        <li>
          <b>Remove your saved details.</b> Click &quot;Delete saved login&quot; in the popup, or uninstall the extension.
        </li>
      </ul>
      <p className="small">
        Report EasyERP problems on <a href="https://github.com/DIPESHGOEL27/EasyERP/issues">GitHub</a> or by email.{" "}
        <Link prefetch={false} href="/privacy/easyerp">EasyERP AutoLogin privacy policy</Link>
      </p>
    </main>
  );
}
