import type { Metadata } from "next";
import Link from "next/link";
import { listJobs, listScheduleNotices } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { roomsForUser } from "@/lib/rooms/store";
import { mergeSchedules } from "@/lib/schedule/merge";
import { requireUser } from "@/lib/session";
import { ScheduleDays } from "./ScheduleList";
import { YourRooms } from "./YourRooms";

export const metadata: Metadata = { title: "Schedule" };
export const dynamic = "force-dynamic";

export default async function SchedulePage({ searchParams }: PageProps<"/schedule">) {
  const user = await requireUser();
  const db = getDb();
  const now = new Date();
  const [jobs, scheduleNotices, mine] = await Promise.all([
    listJobs(db, user.id, now),
    listScheduleNotices(db, now),
    roomsForUser(db, user.id, now),
  ]);
  const mineOnly = (await searchParams).mine === "1";

  return (
    <>
      <section className="page-head">
        <h1>Placement schedule</h1>
        <p className="muted">
          Tests and company talks from CDC&apos;s schedule notices, in IST. Yours are highlighted: jobs you applied to on
          ERP or marked applied here.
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
      <YourRooms roll={mine.roll} rooms={mine.rooms} />
      <ScheduleDays days={mergeSchedules(scheduleNotices)} jobs={jobs} now={now} mineOnly={mineOnly} />
    </>
  );
}
