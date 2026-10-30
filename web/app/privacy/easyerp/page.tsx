import type { Metadata } from "next";

export const metadata: Metadata = { title: "EasyERP AutoLogin privacy" };

export default function EasyErpPrivacyPage() {
  return (
    <main className="shell" style={{ maxWidth: 760, paddingTop: 32, display: "grid", gap: 16 }}>
      <h1>EasyERP AutoLogin: privacy</h1>
      <p>
        EasyERP AutoLogin is a Chrome extension that fills the IIT Kharagpur ERP sign-in for you and keeps your ERP
        session alive while you use it. It is unofficial and not affiliated with IIT Kharagpur, and it does not use CDC
        Board or any other server.
      </p>

      <h2>What it stores, only on your computer</h2>
      <ul>
        <li>
          Your ERP roll number, password, and security questions with their answers, saved when you enter them in the
          extension&apos;s popup. They are kept in the extension&apos;s own storage in Chrome and are <b>not encrypted</b>,
          so don&apos;t use EasyERP on a shared computer.
        </li>
        <li>Your three settings: fill the sign-in page, request the OTP, keep the session alive.</li>
        <li>The times of recent OTP requests (never the codes), so it stays within ERP&apos;s limits.</li>
        <li>When each ERP app was last used and last checked, for the keep-alive.</li>
      </ul>

      <h2>What it sends, and where</h2>
      <ul>
        <li>
          Only to erp.iitkgp.ac.in: your details are typed into ERP&apos;s own sign-in page, exactly as if you typed them,
          and the keep-alive sends a small request to ERP pages you have been using (at most every 5 minutes, and never
          after 2 hours without activity on ERP).
        </li>
        <li>The OTP you type from your email is entered on the ERP page and never stored.</li>
        <li>Nothing is sent to the developer or any third party. No analytics, advertising or tracking.</li>
      </ul>

      <h2>Deleting your data</h2>
      <p>
        Click &quot;Delete saved login&quot; in the extension&apos;s popup to remove your sign-in details. Uninstalling the
        extension deletes everything it stored.
      </p>

      <h2>Contact</h2>
      <p>
        Dipesh Goel, <a href="mailto:dipeshgoel@kgpian.iitkgp.ac.in">dipeshgoel@kgpian.iitkgp.ac.in</a>, or open an issue
        at <a href="https://github.com/DIPESHGOEL27/EasyERP">github.com/DIPESHGOEL27/EasyERP</a>.
      </p>
      <p className="muted small">Last updated 30 October 2026.</p>
    </main>
  );
}
