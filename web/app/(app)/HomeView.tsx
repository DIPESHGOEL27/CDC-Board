import Link from "next/link";
import type { BoardJob, BoardNotice } from "@/lib/board";
import { formatIst, timeAgo } from "@/lib/format";
import { cvClosingWithin, type Agenda as AgendaData } from "@/lib/home/agenda";
import { paragraphs } from "@/lib/text/format";
import { Agenda } from "./Agenda";
import { AppliedStat } from "./AppliedStat";
import { HomeTips } from "./HomeTips";
import { SetupChecklist } from "./SetupChecklist";
import { WhatsNew } from "./WhatsNew";

const URGENT_HOURS = 24;
const STALE_MINUTES = 30;

type Props = {
  jobs: BoardJob[];
  notices: BoardNotice[];
  /** Notices posted and first synced in the last 24 hours. */
  newNotices: number;
  /** Applications with a company that asked for a preference counted once (lib/jobs/preferences.ts). */
  appliedEffective: number;
  /** The student's next three days: tests, forms and CV deadlines (lib/home/agenda.ts). */
  agenda: AgendaData;
  hasRoll: boolean;
  syncedAt: Date | null;
  hasExtension: boolean;
  /** This student gets push alerts in some browser or the app. */
  hasAlerts: boolean;
  now: Date;
};

/** First ~180 characters of a notice, without the blank lines ERP puts between paragraphs. */
const snippet = (text: string) => {
  const compact = paragraphs(text).join("\n");
  return compact.length > 180 ? `${compact.slice(0, 179)}…` : compact;
};

/** The board's home: four counts, what's coming up for the student, and the latest notices beside it. */
export function HomeView({ jobs, notices, newNotices, appliedEffective, agenda, hasRoll, syncedAt, hasExtension, hasAlerts, now }: Props) {
  // Applied on ERP (sent by the student's extension) or marked applied on the board.
  const isApplied = (j: BoardJob) => j.applied || j.mark === "applied";
  const open = jobs.filter((j) => j.status === "open");
  const applied = jobs.filter(isApplied).length;
  // Still to act on, by the same rule as "Coming up": open, for me, not applied or set aside, closing within a day.
  const urgent = cvClosingWithin(jobs, now, URGENT_HOURS).length;
  const stale = !syncedAt || now.getTime() - syncedAt.getTime() > STALE_MINUTES * 60_000;

  return (
    <>
      <section className="page-head">
        <h1>What&apos;s happening at CDC</h1>
        <span className={`freshness${stale ? " stale" : ""}`}>
          Notice board synced by the community {timeAgo(syncedAt, now)}
        </span>
      </section>

      {/* Until the extension, alerts and roll number are set up, the checklist; then this device's tip. */}
      {hasExtension && hasAlerts && hasRoll ? (
        <HomeTips hasExtension={hasExtension} />
      ) : (
        <SetupChecklist hasExtension={hasExtension} hasAlerts={hasAlerts} hasRoll={hasRoll} />
      )}

      <WhatsNew />

      <dl className="pulse">
        <div>
          <dt title="Every job on the board this season">Total jobs</dt>
          <dd>{jobs.length}</dd>
        </div>
        <AppliedStat everyRole={applied} effective={appliedEffective} />
        <div>
          <dt>Open now</dt>
          <dd>{open.length}</dd>
        </div>
        <div className={urgent ? "urgent" : undefined}>
          <dt title="Open, not applied, and closing within a day">Closing in 24 h</dt>
          <dd>{urgent}</dd>
        </div>
      </dl>

      <div className="home-grid">
        {/* While the setup checklist asks for the roll number, the agenda doesn't ask again. */}
        <Agenda agenda={agenda} now={now.toISOString()} hasRoll={hasRoll || !(hasExtension && hasAlerts)} />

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
            <Link prefetch={false} href="/notices">All notices →</Link>
          </div>
        </section>
      </div>
    </>
  );
}
