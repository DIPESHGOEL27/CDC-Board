import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { extractActions } from "@/lib/actions/extract";
import { buildChecklists } from "@/lib/actions/todos";
import { lastSyncedAt, listActionNotices, listJobs } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { actionDone } from "@/lib/db/schema";
import { timeAgo } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { JobsTable } from "./JobsTable";

export const metadata: Metadata = { title: "Jobs" };
export const dynamic = "force-dynamic";

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const user = await requireUser();
  const db = getDb();
  const now = new Date();
  const [jobs, syncedAt, actionNotices, ticked] = await Promise.all([
    listJobs(db, user.id, now),
    lastSyncedAt(db),
    listActionNotices(db, now),
    db.select({ key: actionDone.actionKey, at: actionDone.doneAt }).from(actionDone).where(eq(actionDone.userId, user.id)),
  ]);
  const forms = buildChecklists(extractActions(actionNotices), jobs, new Map(ticked.map((t) => [t.key, t.at])));
  const focus = (await searchParams).job;

  return (
    <>
      <section className="page-head">
        <h1>Job openings</h1>
        <span className="freshness">
          {jobs.length} listings · board synced {timeAgo(syncedAt)}
        </span>
      </section>
      <JobsTable jobs={jobs} forms={forms} now={now.toISOString()} focusKey={typeof focus === "string" ? focus : null} />
    </>
  );
}
