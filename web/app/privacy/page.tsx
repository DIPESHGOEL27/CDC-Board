import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <main className="shell" style={{ maxWidth: 760, paddingTop: 32, display: "grid", gap: 16 }}>
      <h1>What CDC Board stores</h1>
      <p>
        CDC Board is a student-run mirror of the IIT Kharagpur CDC notice board and job openings, open only to
        @kgpian.iitkgp.ac.in accounts.
      </p>

      <h2>Never collected</h2>
      <ul>
        <li>Your ERP password, security answers, OTPs or session cookies — the extension fetches ERP in your own browser and never sends them anywhere.</li>
        <li>
          Your roll number from ERP: the extension removes it from the pages it shares. You can type it in yourself for test
          room alerts, and CDC&apos;s own room lists include it like everyone else&apos;s (both below). The job list the
          extension shares has your <i>application status</i> removed; that status goes only to your own account (below).
        </li>
        <li>The raw pages your extension uploads — only the parsed notice and job-posting fields are kept.</li>
      </ul>

      <h2>Stored</h2>
      <ul>
        <li>Your Google account name and email (for sign-in), and sessions.</li>
        <li>Notices and job postings exactly as CDC publishes them to all students, including any names or roll numbers CDC itself includes in a notice (for example, shortlists).</li>
        <li>
          <b>Which jobs your extension has seen</b>, i.e. the jobs you are eligible for. This powers &quot;eligible for
          me&quot; filters and job alerts, and marks postings as verified when two students see them. It is never
          shown to other students.
        </li>
        <li>An audit record of each upload (time, size, counts, accepted or rejected) for moderation, kept 60 days.</li>
        <li>Your push-alert subscriptions and preferences, and jobs you starred.</li>
        <li>
          Jobs you mark <i>Applied</i> or <i>Not interested</i> on the board. They only stop that job&apos;s reminders to
          you and tidy your own lists; nobody else sees them.
        </li>
        <li>
          Which jobs ERP shows you applied to, sent by your extension unless you turn off &quot;Show my applications on the
          board&quot;. Only you see them: they mark those jobs applied for you, stop their reminders and highlight your
          tests in the schedule. Turning the setting off or disconnecting the extension deletes them.
        </li>
        <li>Forms and portals you tick off as done in your To do list, so they stop being reminded.</li>
        <li>
          Your roll number, if you save it on the Alerts page, to find your room in CDC&apos;s room lists and push it to you.
          Only you see it. Turning room alerts off deletes it.
        </li>
        <li>
          Room lists CDC attaches to its room-allocation notices (roll number and room, as CDC publishes them to every
          student), read from the PDF and deleted within three days. The PDF itself isn&apos;t kept.
        </li>
      </ul>

      <h2>Deleting your data</h2>
      <p>
        Ask an admin to delete your account: your Google sign-in record, sessions, extension keys, sightings, stars,
        job marks, applications, finished to-dos, roll number, alert subscriptions and contribution state are removed. Notices and job postings you helped sync stay on the
        board, because they are CDC&apos;s, not yours. You can revoke your extension keys yourself on the Extension page.
      </p>

      <h1 style={{ marginTop: 24 }}>The CDC Board Chrome extension</h1>
      <p>
        The extension works only on erp.iitkgp.ac.in, while you are signed in to ERP, and only talks to ERP and to
        cdc-board.vercel.app. It is unofficial and not affiliated with IIT Kharagpur.
      </p>

      <h2>Kept only on your computer</h2>
      <ul>
        <li>CDC notices and the job list it reads from your ERP pages, for the popup&apos;s &quot;Closing soon&quot; and &quot;Latest notices&quot; lists. The extension shows no notifications.</li>
        <li>
          Your application status for each job, for the popup. Unless you turn off &quot;Show my
          applications on the board&quot;, the list of jobs you applied to also goes to your own board account (below).
        </li>
        <li>Your roll number as ERP shows it, used to open job pages in your ERP and to remove it from anything shared.</li>
        <li>Your settings: whether to watch for notices and how often to check.</li>
      </ul>

      <h2>Sent to CDC Board, only after you connect the extension</h2>
      <ul>
        <li>
          The CDC notice board and job list, job details and job listing pages, and individual notice pages, as ERP shows
          them to every student, with your application status and roll number removed. A notice page that names you is not
          sent.
        </li>
        <li>
          The room list PDF attached to a room-allocation notice, unchanged: the same file ERP gives every student, with
          every listed student&apos;s roll number and room.
        </li>
        <li>
          Which jobs ERP shows you applied to, to your own account only, unless you turn off &quot;Show my applications
          on the board&quot;.
        </li>
        <li>A key that identifies your board account, so uploads can be checked and alerts sent to you. Disconnecting revokes it.</li>
      </ul>
      <p>
        Turn off &quot;Share what I can see&quot; in the extension&apos;s settings to stop uploading; the extension then only
        reads ERP for you. Uninstalling it deletes everything it kept on your computer.
      </p>

      <h2>Never</h2>
      <ul>
        <li>Your ERP password, security answers, OTPs or session cookies. The extension never reads them.</li>
        <li>Your browsing on any site other than erp.iitkgp.ac.in and cdc-board.vercel.app.</li>
        <li>Selling or sharing data with anyone else, advertising, or analytics.</li>
      </ul>

      <h2>Contact</h2>
      <p>
        Dipesh Goel, <a href="mailto:dipeshgoel@kgpian.iitkgp.ac.in">dipeshgoel@kgpian.iitkgp.ac.in</a>. EasyERP
        AutoLogin, a separate extension by the same developer, has <a href="/privacy/easyerp">its own privacy policy</a>.
      </p>
      <p className="muted small">Last updated 6 November 2026.</p>
    </main>
  );
}
