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
        <li>Your roll number. The extension removes your personal <i>application status</i> from the job list before uploading.</li>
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
      </ul>

      <h2>Deleting your data</h2>
      <p>
        Ask an admin to delete your account: your Google sign-in record, sessions, extension keys, sightings, stars,
        alert subscriptions and contribution state are removed. Notices and job postings you helped sync stay on the
        board, because they are CDC&apos;s, not yours. You can revoke your extension keys yourself on the Extension page.
      </p>
    </main>
  );
}
