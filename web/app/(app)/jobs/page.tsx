import type { Metadata } from "next";
import { lastSyncedAt, listJobs } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { timeAgo } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { JobsTable } from "./JobsTable";

export const metadata: Metadata = { title: "Jobs" };
export const dynamic = "force-dynamic";

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const user = await requireUser();
  const db = getDb();
  const [jobs, syncedAt] = await Promise.all([listJobs(db, user.id), lastSyncedAt(db)]);
  const focus = (await searchParams).job;

  return (
    <>
      <section className="page-head">
        <h1>Job openings</h1>
        <span className="freshness">
          {jobs.length} listings · board synced {timeAgo(syncedAt)}
        </span>
      </section>
      <JobsTable jobs={jobs} focusKey={typeof focus === "string" ? focus : null} />
    </>
  );
}
