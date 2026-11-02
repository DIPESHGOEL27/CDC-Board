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
          <b>No desktop alerts.</b> In the popup&apos;s Settings, check that Desktop alerts is on, and that Chrome is
          allowed to show notifications in your computer&apos;s settings.
        </li>
        <li>
          <b>Reminders for a job you already applied to or don&apos;t want.</b> On the board, open the job and mark it
          Applied or Not interested, and the board stops reminding you about it. The extension&apos;s desktop alerts skip
          it too (within about 10 minutes). Jobs ERP shows you applied to are marked on their own while the extension&apos;s
          &quot;Show my applications on the board&quot; is on.
        </li>
        <li>
          <b>Stop sharing.</b> Turn off &quot;Share what I can see&quot; in Settings, or disconnect from the CDC Board.
        </li>
      </ul>
      <p className="small">
        <Link href="/privacy">CDC Board privacy policy</Link>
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
        <Link href="/privacy/easyerp">EasyERP AutoLogin privacy policy</Link>
      </p>
    </main>
  );
}
