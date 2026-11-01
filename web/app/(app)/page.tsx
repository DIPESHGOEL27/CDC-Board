import { count, eq } from "drizzle-orm";
import Link from "next/link";
import { lastSyncedAt, listJobs, listNotices } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { apikey } from "@/lib/db/schema";
import { formatCtc, formatDuration, formatIst, hoursLeft, timeAgo } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { paragraphs } from "@/lib/text/format";
import { HomeTips } from "./HomeTips";

export const dynamic = "force-dynamic";
const SOON_HOURS = 48;
const STALE_MINUTES = 30;

/** First ~180 characters of a notice, without the blank lines ERP puts between paragraphs. */
const snippet = (text: string) => {
  const compact = paragraphs(text).join("\n");
  return compact.length > 180 ? `${compact.slice(0, 179)}…` : compact;
};

export default async function BoardPage() {
  const user = await requireUser();
  const db = getDb();
  const [jobs, latest, syncedAt, [keys]] = await Promise.all([
    listJobs(db, user.id),
    listNotices(db, { pageSize: 8 }),
    lastSyncedAt(db),
    db.select({ n: count() }).from(apikey).where(eq(apikey.referenceId, user.id)),
  ]);

  const now = new Date();
  const open = jobs.filter((j) => j.status === "open");
  const closingSoon = open
    .filter((j) => (hoursLeft(j.resumeEnd, now) ?? Infinity) <= SOON_HOURS && j.mark !== "not_interested")
    .sort((a, b) => (a.resumeEnd ?? "").localeCompare(b.resumeEnd ?? ""));
  // Still to act on: shown to me or starred, and not marked applied.
  const mine = closingSoon.filter((j) => (j.sighted || j.starred) && !j.mark);
  const stale = !syncedAt || now.getTime() - syncedAt.getTime() > STALE_MINUTES * 60_000;

  return (
    <>
      <section className="page-head">
        <h1>What&apos;s happening at CDC</h1>
        <span className={`freshness${stale ? " stale" : ""}`}>
          Notice board synced by the community {timeAgo(syncedAt, now)}
        </span>
      </section>

      <HomeTips hasExtension={keys.n > 0} />

      <div className="stats">
        <div className="stat good">
          <b>{open.length}</b>
          <span>Open jobs</span>
        </div>
        <div className="stat urgent">
          <b>{closingSoon.length}</b>
          <span>Closing ≤ 48 h</span>
        </div>
        <div className="stat">
          <b>{mine.length}</b>
          <span>Closing soon for you</span>
        </div>
        <div className="stat">
          <b>{latest.total}</b>
          <span>Notices</span>
        </div>
      </div>

      <div className="grid-2">
        <section className="card" aria-labelledby="closing">
          <div className="card-pad">
            <h2 id="closing">Resume uploads closing soon</h2>
          </div>
          {closingSoon.length ? (
            <ul className="list">
              {closingSoon.slice(0, 10).map((j) => {
                const left = hoursLeft(j.resumeEnd, now) ?? 0;
                return (
                  <li key={j.jobKey}>
                    <Link href={`/jobs?job=${encodeURIComponent(j.jobKey)}`} className="company">
                      {j.company}
                    </Link>{" "}
                    <span className="muted">· {j.profile}</span>
                    <div className="small">
                      {j.mark === "applied" ? (
                        <span className="badge open">Applied</span>
                      ) : (
                        <span className={`badge ${left <= 6 ? "urgent" : "open"}`}>{formatDuration(left)} left</span>
                      )}{" "}
                      <span className="mono muted">{formatCtc(j.ctc, j.currency)}</span>
                      {(j.sighted || j.starred) && <span className="muted"> · for you</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="empty">Nothing closes in the next 48 hours.</p>
          )}
        </section>

        <section className="card" aria-labelledby="latest">
          <div className="card-pad">
            <h2 id="latest">Latest notices</h2>
          </div>
          {latest.items.length ? (
            <ul className="list">
              {latest.items.map((n) => (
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
