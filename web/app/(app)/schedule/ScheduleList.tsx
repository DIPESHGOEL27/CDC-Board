import { matchSession, type MatchJob, type SessionMatch } from "@/lib/schedule/match";
import type { ScheduleDay } from "@/lib/schedule/merge";
import type { ScheduleEvent } from "@/lib/schedule/parse";
import { removalKey } from "@/lib/schedule/removals";
import { RemoveSession } from "./AdminSessionControls";

const IST = "Asia/Kolkata";
const time = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: IST });
const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: IST }); // YYYY-MM-DD
export const dayTitle = (day: string) =>
  new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: IST });

const LABELS: Record<NonNullable<SessionMatch["level"]>, string> = {
  applied: "You applied",
  "other-profile": "You applied, another profile",
  eligible: "Shown to you",
};

function Session({ session, match, now, isAdmin }: { session: ScheduleEvent; match: SessionMatch; now: Date; isAdmin: boolean }) {
  const past = session.end <= now;
  const live = !past && session.start <= now;
  const nextDay = istDay(session.start) !== session.day;
  const profile = session.allProfiles ? "All profiles" : session.profile;
  return (
    <li className={["session", match.level, past && "past"].filter(Boolean).join(" ")}>
      <span className="session-time mono">
        {time(session.start)} – {time(session.end)}
        {nextDay && <span className="muted"> (after midnight)</span>}
      </span>
      <span className="session-what">
        <span className={`badge ${session.kind === "test" ? "upcoming" : "source"}`}>{session.kind === "test" ? "Test" : "PPT"}</span>{" "}
        <span className="company">{match.job?.company ?? session.company}</span>
        {profile && <span className="muted"> · {profile}</span>}
        {session.note && <span className="muted"> · {session.note}</span>}
      </span>
      {(match.level || live) && (
        <span className="session-tag small">
          {live && <b>On now</b>}
          {live && match.level && " · "}
          {match.level && LABELS[match.level]}
          {match.level !== "eligible" && match.job && <span className="muted"> ({match.job.profile})</span>}
        </span>
      )}
      {isAdmin && (
        <RemoveSession
          sessionKey={removalKey(session)}
          label={`${session.kind.toUpperCase()} ${session.company}${profile ? ` (${profile})` : ""} · ${dayTitle(session.day)}, ${time(session.start)}`}
        />
      )}
    </li>
  );
}

/** The full schedule by day, from today on, with the student's own sessions highlighted. */
export function ScheduleDays({
  days,
  jobs,
  now,
  mineOnly,
  isAdmin = false,
}: {
  days: ScheduleDay[];
  jobs: MatchJob[];
  now: Date;
  mineOnly: boolean;
  isAdmin?: boolean;
}) {
  const today = istDay(now);
  const shown = days
    .filter((d) => d.day >= today)
    .map((d) => ({
      ...d,
      rows: d.sessions
        .map((session) => ({ session, match: matchSession(session, jobs) }))
        .filter(({ match }) => !mineOnly || match.level),
    }))
    .filter((d) => d.rows.length);
  if (!shown.length) {
    return (
      <p className="empty">
        {mineOnly
          ? "None of the scheduled tests or talks are for jobs you applied to or that ERP shows you."
          : "No schedule for the coming days yet. It shows here once CDC posts it as a notice."}
      </p>
    );
  }
  return (
    <div className="schedule">
      {shown.map((d) => (
        <section key={d.day} className="card" aria-labelledby={`day-${d.day}`}>
          <div className="card-pad">
            <h2 id={`day-${d.day}`}>{d.day === today ? `Today, ${dayTitle(d.day)}` : dayTitle(d.day)}</h2>
          </div>
          <ul className="list sessions">
            {d.rows.map(({ session, match }) => (
              <Session key={removalKey(session)} session={session} match={match} now={now} isAdmin={isAdmin} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
