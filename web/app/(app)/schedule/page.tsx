import type { Metadata } from "next";
import Link from "next/link";
import { listJobs } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { roomsForUser } from "@/lib/rooms/store";
import { loadSchedule } from "@/lib/schedule/load";
import { sameCompany, sameCompanyName } from "@/lib/schedule/match";
import { requireUser } from "@/lib/session";
import { RemovedSessions } from "./AdminSessionControls";
import { ScheduleDays } from "./ScheduleList";
import { YourRooms } from "./YourRooms";

export const metadata: Metadata = { title: "Schedule" };
export const dynamic = "force-dynamic";

export default async function SchedulePage({ searchParams }: PageProps<"/schedule">) {
  const user = await requireUser();
  const db = getDb();
  const now = new Date();
  const [jobs, schedule, mine] = await Promise.all([listJobs(db, user.id, now), loadSchedule(db, now), roomsForUser(db, user.id, now)]);
  const mineOnly = (await searchParams).mine === "1";
  // Lists without the student matter only for companies they applied to.
  const appliedAt = jobs.filter((j) => j.applied || j.mark === "applied").map((j) => j.company);
  // A list posted alongside one that has the student (a company's other role) isn't one they're missing from.
  const SAME_BATCH_MS = 3 * 60 * 60 * 1000;
  const at = (iso: string | null) => (iso ? new Date(iso).getTime() : NaN);
  const missing = mine.missing.filter((m) => {
    const company = m.what.replace(/\s+(test|interview)$/i, "");
    if (mine.rooms.some((r) => r.what === m.what && Math.abs(at(r.postedAt) - at(m.postedAt)) <= SAME_BATCH_MS)) return false;
    return appliedAt.some((c) => sameCompanyName(company, c) || sameCompany(company, c));
  });

  return (
    <>
      <section className="page-head">
        <h1>Placement schedule</h1>
        <p className="muted">
          Tests and company talks from CDC&apos;s schedule notices, in IST. Yours are highlighted: jobs you applied to on
          ERP or marked applied here. When CDC posts a day&apos;s schedule again, it replaces that day.
        </p>
        <div className="toolbar">
          <Link className={`btn${mineOnly ? " ghost" : ""}`} href="/schedule" aria-current={mineOnly ? undefined : "page"}>
            Everything
          </Link>
          <Link className={`btn${mineOnly ? "" : " ghost"}`} href="/schedule?mine=1" aria-current={mineOnly ? "page" : undefined}>
            Only mine
          </Link>
        </div>
      </section>
      <YourRooms roll={mine.roll} rooms={mine.rooms} missing={missing} />
      <ScheduleDays days={schedule.days} jobs={jobs} now={now} mineOnly={mineOnly} isAdmin={user.isAdmin} />
      {user.isAdmin && <RemovedSessions removals={schedule.removals.map(({ sessionKey, label, removedBy }) => ({ sessionKey, label, removedBy }))} />}
    </>
  );
}
