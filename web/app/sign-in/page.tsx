import type { Metadata } from "next";
import Link from "next/link";
import { safeNext } from "@/lib/safe-next";
import { GoogleButton } from "./GoogleButton";

export const metadata: Metadata = { title: "Sign in" };

// What the board pins up, as the logo does: generic examples, never real postings (this page is public).
const PINNED = [
  { kind: "CV submission", text: "Closes in 5 h", note: "Associate Data Scientist", urgent: true },
  { kind: "Shortlist", text: "Online test, 6:00 PM", note: "Nalanda Classroom Complex" },
  { kind: "Pre-placement talk", text: "Tonight, 7:00 PM", note: "Attendance compulsory" },
];

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  const failed = typeof sp.error === "string";

  return (
    <main className="signin">
      <section className="signin-board" aria-label="What CDC Board does">
        <h2 className="signin-headline">Never miss a CDC deadline.</h2>
        <p className="signin-lede">
          Every CDC notice with its attachments, every job with its full description and CGPA cut-off, and alerts before
          CV submissions close. Kept up to date by students, straight from ERP.
        </p>
        <ul className="pinboard">
          {PINNED.map((p) => (
            <li key={p.kind} className={p.urgent ? "pin-card urgent" : "pin-card"}>
              <span className="pin" aria-hidden="true" />
              <span className="pin-kind">{p.kind}</span>
              <b>{p.text}</b>
              <span className="pin-note">{p.note}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="signin-panel" aria-labelledby="signin-title">
        <div className="card signin-card">
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 192 px PNG; nothing to optimise */}
          <img src="/icons/logo-192.png" alt="" width={56} height={56} className="signin-logo" />
          <div>
            <h1 id="signin-title">
              CDC<span className="brand-dot">·</span>Board
            </h1>
            <p className="muted">
              Sign in with your <b>@kgpian.iitkgp.ac.in</b> Google account.
            </p>
          </div>
          {failed && (
            <div className="callout warn" role="alert">
              Only verified @kgpian.iitkgp.ac.in accounts can sign in. Choose your institute account in the Google window.
            </div>
          )}
          <GoogleButton next={next} />
          <p className="small">
            New here? <Link prefetch={false} href="/guide">Read the setup guide</Link> · <Link prefetch={false} href="/privacy">What we store</Link>
          </p>
        </div>
        <footer className="signin-credit">
          <p>Fueled by caffeine &amp; curiosity • Dipesh Goel</p>
          <p className="muted">Unofficial and student-run. Not affiliated with IIT Kharagpur.</p>
        </footer>
      </section>
    </main>
  );
}
