import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { extractActionsCached } from "@/lib/actions/extract";
import { listActionNotices, listJobs, listProgressNotices } from "@/lib/board";
import { buildCompanyLabels } from "@/lib/companies/labels";
import { getDb } from "@/lib/db/client";
import { actionDone } from "@/lib/db/schema";
import { buildMyFeed, filterScheduleForMine } from "@/lib/my/feed";
import { intradayForBoard, roomsForUser } from "@/lib/rooms/store";
import { loadSchedule } from "@/lib/schedule/load";
import { matchSession, sameCompany, sameCompanyName } from "@/lib/schedule/match";
import { requireUser } from "@/lib/session";
import { ScheduleDays } from "../schedule/ScheduleList";
import { YourRooms } from "../schedule/YourRooms";
import { MyForms } from "./MyForms";

export const metadata: Metadata = { title: "My CDC" };
export const dynamic = "force-dynamic";

export default async function MyPage() {
  const user = await requireUser();
  const db = getDb();
  const now = new Date();

  const [jobs, schedule, mine, intraday, progressNotices, actionNotices, ticked] = await Promise.all([
    listJobs(db, user.id, now, { slim: true }),
    loadSchedule(db, now),
    roomsForUser(db, user.id, now),
    intradayForBoard(db, now),
    listProgressNotices(db, now),
    listActionNotices(db, now),
    db.select({ key: actionDone.actionKey, at: actionDone.doneAt }).from(actionDone).where(eq(actionDone.userId, user.id)),
  ]);

  const appliedJobs = jobs.filter((j) => j.applied || j.mark === "applied");
  const appliedAt = appliedJobs.map((j) => j.company);
  const SAME_BATCH_MS = 3 * 60 * 60 * 1000;
  const at = (iso: string | null) => (iso ? new Date(iso).getTime() : NaN);
  const missing = mine.missing.filter((m) => {
    const company = m.what.replace(/\s+(test|interview)$/i, "");
    if (mine.rooms.some((r) => r.what === m.what && Math.abs(at(r.postedAt) - at(m.postedAt)) <= SAME_BATCH_MS)) return false;
    return appliedAt.some((c) => sameCompanyName(company, c) || sameCompany(company, c));
  });

  const labels = buildCompanyLabels({ jobCompanies: jobs, notices: progressNotices, intraday });
  const actions = extractActionsCached(actionNotices);
  const feed = buildMyFeed({
    jobs,
    shortlists: mine.shortlists,
    intraday,
    actionNotices,
    actions,
    done: new Map(ticked.map((t) => [t.key, t.at])),
    labels,
    now,
  });
  const todayIst = now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const myDays = filterScheduleForMine(schedule.days, missing);
  const hasUpcomingMine = myDays.some((d) => d.day >= todayIst && d.sessions.some((s) => matchSession(s, jobs).level));
  const hasAnything =
    feed.shortlists.length > 0 ||
    mine.rooms.length > 0 ||
    missing.length > 0 ||
    feed.forms.length > 0 ||
    hasUpcomingMine;

  return (
    <>
      <section className="page-head">
        <h1>My placement hub</h1>
        <p className="muted">
          Your interview shortlists, test rooms, forms and upcoming tests for the {appliedJobs.length} job
          {appliedJobs.length === 1 ? "" : "s"} you applied to.{" "}
          <Link prefetch={false} href="/schedule">Full schedule &amp; Intraday →</Link>
        </p>
      </section>

      <div className="my-stack">
        <YourRooms roll={mine.roll} rooms={mine.rooms} missing={missing} shortlists={feed.shortlists} />

        <MyForms forms={feed.forms} now={now.toISOString()} />

        {hasUpcomingMine && (
          <section aria-labelledby="my-schedule-heading">
            <h2 id="my-schedule-heading" style={{ marginBottom: 10 }}>
              Your upcoming tests &amp; talks
            </h2>
            <ScheduleDays days={myDays} jobs={jobs} now={now} mineOnly isAdmin={user.isAdmin} />
          </section>
        )}

        {!hasAnything && (
          <p className="empty">
            Nothing upcoming for your applied companies or shortlists right now. Check{" "}
            <Link prefetch={false} href="/schedule">Schedule</Link> or <Link prefetch={false} href="/jobs">Jobs</Link>.
          </p>
        )}
      </div>
    </>
  );
}
