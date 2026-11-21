import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { extractActions } from "@/lib/actions/extract";
import { buildChecklists } from "@/lib/actions/todos";
import Link from "next/link";
import { lastSyncedAt, listActionNotices, listJobs, listProgressNotices } from "@/lib/board";
import { companyProgress } from "@/lib/companies/progress";
import { getDb } from "@/lib/db/client";
import { actionDone } from "@/lib/db/schema";
import { timeAgo } from "@/lib/format";
import { listPreferences, preferenceCompanies } from "@/lib/jobs/preferences";
import { loadSchedule } from "@/lib/schedule/load";
import { requireUser } from "@/lib/session";
import { CompanyProgressView } from "./CompanyProgressView";
import { JobsTable } from "./JobsTable";

export const metadata: Metadata = { title: "Jobs" };
export const dynamic = "force-dynamic";

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const user = await requireUser();
  const db = getDb();
  const now = new Date();
  const params = await searchParams;
  const byCompany = params.view === "companies";

  const [jobs, syncedAt] = await Promise.all([listJobs(db, user.id, now), lastSyncedAt(db)]);
  const head = (
    <section className="page-head">
      <h1>Job openings</h1>
      <span className="freshness">
        {jobs.length} listings · board synced {timeAgo(syncedAt)}
      </span>
      <nav className="toolbar view-switch" aria-label="View">
        <Link className={`btn${byCompany ? " ghost" : ""}`} href="/jobs" aria-current={byCompany ? undefined : "page"}>
          Listings
        </Link>
        <Link className={`btn${byCompany ? "" : " ghost"}`} href="/jobs?view=companies" aria-current={byCompany ? "page" : undefined}>
          By company
        </Link>
      </nav>
    </section>
  );

  if (byCompany) {
    const [schedule, progressNotices] = await Promise.all([loadSchedule(db, now), listProgressNotices(db, now)]);
    const companies = companyProgress({ jobs, notices: progressNotices, sessions: schedule.days.flatMap((d) => d.sessions), now });
    return (
      <>
        {head}
        <CompanyProgressView
          companies={companies.map((c) => ({ key: c.key, name: c.name, profiles: c.profiles, jobKeys: c.jobKeys, phase: c.phase, you: c.you, track: c.track, next: c.next, lastAt: c.lastAt }))}
          mineOnly={params.mine === "1"}
        />
      </>
    );
  }

  const [actionNotices, ticked, preferences] = await Promise.all([
    listActionNotices(db, now),
    db.select({ key: actionDone.actionKey, at: actionDone.doneAt }).from(actionDone).where(eq(actionDone.userId, user.id)),
    listPreferences(db, user.id),
  ]);
  const actions = extractActions(actionNotices);
  const forms = buildChecklists(actions, jobs, new Map(ticked.map((t) => [t.key, t.at])));
  const focus = params.job;

  return (
    <>
      {head}
      <JobsTable
        jobs={jobs}
        forms={forms}
        preferences={preferences}
        preferenceCompanies={preferenceCompanies(actions)}
        now={now.toISOString()}
        focusKey={typeof focus === "string" ? focus : null}
        isAdmin={user.isAdmin}
      />
    </>
  );
}
