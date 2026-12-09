import type { Metadata } from "next";
import Link from "next/link";
import { SetupGuide } from "./SetupGuide";

export const metadata: Metadata = {
  title: "Setup guide",
  description: "How to set up CDC Board: sign in, alerts on your phone, your roll number for test rooms, and the extension.",
};

const GETS = [
  ["Your test room, the minute CDC posts it", "A push with your room, and a clear word when you're not on a list."],
  ["Every company's rounds", "CV, test, round 2, interviews: what's done and what's next, filterable."],
  ["Every job, nothing hidden", "Even the ones not open to you, marked so."],
  ["Deadlines and forms in one list", "CV deadlines, forms and portals with reminders; tick off the ones you've filled."],
  ["“Got your test link?”", "On a test's day, see how many others got theirs."],
] as const;

const FAQ = [
  {
    q: "I'm not getting alerts on my phone",
    a: (
      <>
        Open CDC Board from its home-screen icon and check the Alerts page says they&apos;re on. On Android, also check
        Settings → Apps → Chrome → Notifications are allowed, and that battery saver isn&apos;t blocking Chrome. On
        iPhone, alerts only work in the app opened from the Home Screen (iOS 16.4 or later), and Focus modes can hold
        them back.
      </>
    ),
  },
  {
    q: "The extension says I'm not logged into ERP",
    a: (
      <>
        Sign in to ERP in Chrome as usual; the extension picks it up within a few minutes. ERP signs you out often, so
        EasyERP AutoLogin (linked in step 1) keeps you signed in.
      </>
    ),
  },
  {
    q: "My test room isn't showing",
    a: (
      <>
        Check your roll number is saved on the Alerts page. Rooms appear once CDC posts the room list, usually shortly
        before the test. If the list is out and you&apos;re not on it, the board says so; check the PDF on ERP if you
        expected to be.
      </>
    ),
  },
  {
    q: "Why does a company say “Not for you”?",
    a: <>ERP doesn&apos;t show you that company&apos;s jobs (department, CGPA or batch). The board still shows it, so you know what&apos;s out there.</>,
  },
  {
    q: "What do others see about me?",
    a: (
      <>
        Nothing personal. Your applications, marks, ticks and roll number are yours alone; others only ever see counts,
        like how many got a test link. <Link prefetch={false} href="/privacy">What we store, and what we never collect</Link>.
      </>
    ),
  },
];

/** Public: the setup guide anyone can open from a shared link, before signing in. */
export default function GuidePage() {
  return (
    <main className="shell guide-page">
      <header className="guide-head">
        {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 192 px PNG; nothing to optimise */}
        <img src="/icons/logo-192.png" alt="" width={48} height={48} />
        <div>
          <h1>Set up CDC Board</h1>
          <p className="muted">
            Four short steps, about five minutes. You need your <b>@kgpian.iitkgp.ac.in</b> Google account, your phone,
            and Chrome on your laptop.
          </p>
        </div>
      </header>

      <section className="card card-pad" aria-labelledby="gets">
        <h2 id="gets">What you get</h2>
        <ul className="guide-gets">
          {GETS.map(([title, note]) => (
            <li key={title}>
              <b>{title}.</b> <span className="muted">{note}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card card-pad" aria-labelledby="g-signin">
        <h2 id="g-signin">0. Sign in</h2>
        <p className="muted">With your institute Google account. Do this on both your phone and your laptop.</p>
        <p>
          <Link prefetch={false} className="btn" href="/sign-in?next=/setup">
            Sign in to CDC Board
          </Link>
        </p>
      </section>

      <SetupGuide />

      <section className="card card-pad" aria-labelledby="g-help">
        <h2 id="g-help">If something doesn&apos;t work</h2>
        <div className="guide-faq">
          {FAQ.map(({ q, a }) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
        <p className="small muted">
          Still stuck? <Link prefetch={false} href="/support">Help and support</Link> has the contact.
        </p>
      </section>

      <p className="small muted">Unofficial and student-run. Not affiliated with IIT Kharagpur.</p>
    </main>
  );
}
