import type { Metadata } from "next";
import Link from "next/link";
import { listJobs } from "@/lib/board";
import { intradayDayLabel } from "@/lib/companies/labels";
import { getDb } from "@/lib/db/client";
import { formatIst } from "@/lib/format";
import { intradayForBoard, roomsForUser } from "@/lib/rooms/store";
import { loadSchedule } from "@/lib/schedule/load";
import { companyNameKey, sameCompany, sameCompanyName } from "@/lib/schedule/match";
import { requireUser } from "@/lib/session";
import { RemovedSessions } from "./AdminSessionControls";
import { ScheduleDays } from "./ScheduleList";

export const metadata: Metadata = { title: "Schedule" };
export const dynamic = "force-dynamic";

export default async function SchedulePage() {
  const user = await requireUser();
  const db = getDb();
  const now = new Date();
  const [jobs, schedule, intraday, mine] = await Promise.all([
    listJobs(db, user.id, now, { slim: true }),
    loadSchedule(db, now),
    intradayForBoard(db, now),
    roomsForUser(db, user.id, now),
  ]);

  const shortlistedCompanies = mine.shortlists.map((s) => s.company);
  const appliedKeys = new Set(jobs.filter((j) => j.applied || j.mark === "applied").map((j) => companyNameKey(j.company)).filter(Boolean));
  const isShortlisted = (c: string) => shortlistedCompanies.some((s) => sameCompanyName(s, c) || sameCompany(s, c) || sameCompany(c, s));
  const isApplied = (c: string) => appliedKeys.has(companyNameKey(c));

  return (
    <>
      <section className="page-head">
        <h1>Placement schedule</h1>
        <p className="muted">
          Overall Intraday interview venues and CDC test/talk schedules, in IST. Looking for your own shortlists and rooms? Open{" "}
          <Link prefetch={false} href="/my">My CDC</Link>.
        </p>
      </section>

      <div className="my-stack">
        {intraday.length > 0 && (
          <section className="card" id="intraday" aria-labelledby="intraday-schedule-heading">
            <div className="card-pad">
              <h2 id="intraday-schedule-heading">Intraday interview schedules</h2>
              <p className="small muted card-note">Mode, reporting room and allotted rooms from CDC&apos;s day-wise Intraday PDFs.</p>
            </div>
            <ul className="list">
              {intraday.flatMap((sheet) => {
                const day = intradayDayLabel(sheet);
                const posted = sheet.postedAt ? formatIst(new Date(sheet.postedAt)) : "";
                return sheet.entries.map((e, i) => {
                  const sl = isShortlisted(e.company);
                  const ap = !sl && isApplied(e.company);
                  return (
                    <li key={`${sheet.noticeKey}|${i}`} className={`room-row${sl ? " mine" : ""}`}>
                      <div className="room-main">
                        <div className="room-badges" title={posted}>
                          <span className="badge source">{day}</span>
                          {e.mode && <span className="badge upcoming">{e.mode}</span>}
                          {sl && <span className="badge open">Shortlisted</span>}
                          {ap && <span className="badge source">Applied</span>}
                        </div>
                        <div className="company">{e.company}</div>
                        {e.profile && <div className="small muted">{e.profile}</div>}
                        {e.allottedRooms && e.allottedRooms !== e.reportingRoom && (
                          <div className="small mono muted">Rooms: {e.allottedRooms}</div>
                        )}
                      </div>
                      {e.reportingRoom && (
                        <div className="agenda-room">
                          <span className="small muted">Report</span>
                          <span className="room-no">{e.reportingRoom}</span>
                        </div>
                      )}
                    </li>
                  );
                });
              })}
            </ul>
          </section>
        )}

        <section aria-labelledby="tests-schedule-heading">
          <h2 id="tests-schedule-heading" style={{ marginBottom: 10 }}>
            Tests &amp; talks
          </h2>
          <ScheduleDays days={schedule.days} jobs={jobs} now={now} mineOnly={false} isAdmin={user.isAdmin} />
        </section>

        {user.isAdmin && (
          <RemovedSessions removals={schedule.removals.map(({ sessionKey, label, removedBy }) => ({ sessionKey, label, removedBy }))} />
        )}
      </div>
    </>
  );
}
