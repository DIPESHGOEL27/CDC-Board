import Link from "next/link";
import type { BoardJob, BoardNotice } from "@/lib/board";
import { formatCtc, formatDuration, formatIst, hoursLeft, timeAgo } from "@/lib/format";
import type { Todo } from "@/lib/actions/todos";
import type { ScheduleDay } from "@/lib/schedule/merge";
import { paragraphs } from "@/lib/text/format";
import { HomeTips } from "./HomeTips";
import { YourSessions } from "./schedule/ScheduleList";
import { TodoList } from "./TodoList";

const SOON_HOURS = 48;
const URGENT_HOURS = 24;
const STALE_MINUTES = 30;

type Props = {
  jobs: BoardJob[];
  notices: BoardNotice[];
  /** Notices posted and first synced in the last 24 hours. */
  newNotices: number;
  /** CDC's posted placement schedule, by day. */
  schedule: ScheduleDay[];
  /** Forms and portals from notices, open now. */
  todos: Todo[];
  syncedAt: Date | null;
  hasExtension: boolean;
  now: Date;
};

/** First ~180 characters of a notice, without the blank lines ERP puts between paragraphs. */
const snippet = (text: string) => {
  const compact = paragraphs(text).join("\n");
  return compact.length > 180 ? `${compact.slice(0, 179)}…` : compact;
};

/** The board's home: four counts, your next tests and talks, forms to fill, the CV deadlines closing next, and the latest notices. */
export function HomeView({ jobs, notices, newNotices, schedule, todos, syncedAt, hasExtension, now }: Props) {
  const left = (j: BoardJob) => hoursLeft(j.resumeEnd, now) ?? Infinity;
  // Applied on ERP (sent by the student's extension) or marked applied on the board.
  const isApplied = (j: BoardJob) => j.applied || j.mark === "applied";
  const open = jobs.filter((j) => j.status === "open");
  const applied = jobs.filter(isApplied).length;
  const closingSoon = open
    .filter((j) => left(j) <= SOON_HOURS && j.mark !== "not_interested")
    .sort((a, b) => (a.resumeEnd ?? "").localeCompare(b.resumeEnd ?? ""));
  // Still to act on: not applied and not marked not interested.
  const urgent = closingSoon.filter((j) => left(j) <= URGENT_HOURS && !isApplied(j) && !j.mark).length;
  const stale = !syncedAt || now.getTime() - syncedAt.getTime() > STALE_MINUTES * 60_000;

  return (
    <>
      <section className="page-head">
        <h1>What&apos;s happening at CDC</h1>
        <span className={`freshness${stale ? " stale" : ""}`}>
          Notice board synced by the community {timeAgo(syncedAt, now)}
        </span>
      </section>

      <HomeTips hasExtension={hasExtension} />

      <dl className="pulse">
        <div>
          <dt title="Every job on the board this season">Total jobs</dt>
          <dd>{jobs.length}</dd>
        </div>
        <div>
          <dt title="Applied on ERP (from your extension) or marked applied here">Applied</dt>
          <dd>{applied}</dd>
        </div>
        <div>
          <dt>Open now</dt>
          <dd>{open.length}</dd>
        </div>
        <div className={urgent ? "urgent" : undefined}>
          <dt title="Open, not applied, and closing within a day">Closing in 24 h</dt>
          <dd>{urgent}</dd>
        </div>
      </dl>

      <div className="grid-2">
        <YourSessions days={schedule} jobs={jobs} now={now} />
        {todos.length > 0 && <TodoList todos={todos} now={now.toISOString()} />}
        <section className="card" aria-labelledby="closing">
          <div className="card-pad">
            <h2 id="closing">Resume uploads closing soon</h2>
          </div>
          {closingSoon.length ? (
            <ul className="list">
              {closingSoon.slice(0, 10).map((j) => (
                <li key={j.jobKey}>
                  <Link href={`/jobs?job=${encodeURIComponent(j.jobKey)}`} className="row-link">
                    <span>
                      <span className="company">{j.company}</span> <span className="muted">· {j.profile}</span>
                    </span>
                    <span className="small">
                      {isApplied(j) ? (
                        <span className="badge open">Applied</span>
                      ) : (
                        <span className={`badge countdown ${left(j) <= 6 ? "urgent" : "open"}`}>
                          {formatDuration(left(j))} left
                        </span>
                      )}{" "}
                      <span className="mono muted">{formatCtc(j.ctc, j.currency)}</span>
                      {(j.sighted || j.starred) && <span className="muted"> · for you</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Nothing closes in the next 48 hours.</p>
          )}
        </section>

        <section className="card" aria-labelledby="latest">
          <div className="card-pad">
            <h2 id="latest">Latest notices</h2>
            {newNotices > 0 && <p className="small muted card-note">{newNotices} new in the last 24 hours</p>}
          </div>
          {notices.length ? (
            <ul className="list">
              {notices.map((n) => (
                <li key={n.noticeKey} className="notice">
                  <div>
                    <span className="company">{n.company || "CDC"}</span>{" "}
                    <span className="muted small">
                      · {n.category} · <span className="mono">{formatIst(n.noticeAt)}</span>
                    </span>
                  </div>
                  <p>{snippet(n.text)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">No notices yet. They appear once a contributor&apos;s extension syncs.</p>
          )}
          <div className="card-pad">
            <Link href="/notices">All notices →</Link>
          </div>
        </section>
      </div>
    </>
  );
}
