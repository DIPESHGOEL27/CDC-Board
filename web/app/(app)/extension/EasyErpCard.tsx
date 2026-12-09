import Link from "next/link";
import { EASYERP_EXTENSION_ID, storeUrl } from "@/lib/extensions";

/** EasyERP AutoLogin, suggested alongside the CDC Board extension: it keeps the ERP session the extension needs. */
export function EasyErpCard() {
  return (
    <section className="card card-pad easyerp-card" aria-labelledby="easyerp-title">
      <div className="easyerp-head">
        {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 128 px PNG; nothing to optimise */}
        <img src="/icons/easyerp-128.png" alt="" width={48} height={48} />
        <div>
          <h2 id="easyerp-title">EasyERP AutoLogin</h2>
          <p className="small muted">Free, from the developer of CDC Board</p>
        </div>
      </div>
      <p>
        Signs you in to ERP for you, so the CDC Board extension can keep syncing and you stop retyping your details.
      </p>
      <ul>
        <li>Fills your roll number, password and security answer, requests the OTP, and signs in once you type it.</li>
        <li>Keeps your ERP session alive while you use ERP.</li>
        <li>Your details stay on your computer and are only typed into ERP&apos;s own sign-in page.</li>
      </ul>
      <div className="easyerp-actions">
        <a className="btn" href={storeUrl(EASYERP_EXTENSION_ID)} target="_blank" rel="noopener noreferrer">
          Add EasyERP to Chrome
        </a>
        <Link prefetch={false} className="small" href="/privacy/easyerp">
          Privacy
        </Link>
      </div>
    </section>
  );
}
