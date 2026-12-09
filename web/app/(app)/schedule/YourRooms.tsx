import Link from "next/link";
import type { EnrichedShortlist } from "@/lib/my/feed";
import type { MissingList, MyRoom } from "@/lib/rooms/store";

const ROOM = { fontSize: "1.35rem", fontWeight: 700, letterSpacing: "0.01em" } as const;

/**
 * The student's interview shortlists (with their Intraday venues & Day labels) and test rooms,
 * plus test lists (for companies they applied to) that don't have their roll number.
 */
export function YourRooms({
  roll,
  rooms,
  missing = [],
  shortlists = [],
}: {
  roll: string | null;
  rooms: MyRoom[];
  missing?: MissingList[];
  shortlists?: EnrichedShortlist[];
}) {
  return (
    <>
      {!roll && (
        <p className="small muted">
          <Link prefetch={false} href="/alerts#rooms-title">Save your roll number</Link> to see your interview shortlists and test
          rooms here, and get them on your phone as soon as CDC posts the PDF.
        </p>
      )}

      {shortlists.length > 0 && (
        <section className="card" id="shortlists" aria-labelledby="shortlists-heading">
          <div className="card-pad">
            <h2 id="shortlists-heading">Your interview shortlists</h2>
            <p className="small muted card-note">From CDC&apos;s shortlist PDFs, for {roll}.</p>
          </div>
          <ul className="list">
            {shortlists.map((s) => (
              <li key={`${s.noticeKey}|${s.company}|${s.role}`} className="room-row">
                <div className="room-main">
                  <div className="room-badges">
                    <span className="badge open">Shortlisted</span>
                    {s.day && <span className="badge source">{s.day}</span>}
                  </div>
                  <div>
                    <span className="company">{s.company}</span>
                    {s.role && <span className="muted"> · {s.role}</span>}
                    {s.intraday && (
                      <span className="small muted" style={{ display: "block" }}>
                        {s.intraday.mode ? `${s.intraday.mode} · ` : ""}
                        {s.intraday.allottedRooms && s.intraday.allottedRooms !== s.intraday.reportingRoom
                          ? `Allotted: ${s.intraday.allottedRooms}`
                          : s.intraday.profile}
                      </span>
                    )}
                  </div>
                </div>
                {s.intraday?.reportingRoom && (
                  <div className="agenda-room">
                    <span className="small muted">Report</span>
                    <span className="room-no">{s.intraday.reportingRoom}</span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(rooms.length > 0 || missing.length > 0) && (
        <section className="card" id="rooms" aria-labelledby="rooms-heading">
          <div className="card-pad">
            <h2 id="rooms-heading">Your test rooms</h2>
            <p className="small muted card-note">From CDC&apos;s room lists and test shortlists, for {roll}.</p>
          </div>
          <ul className="list">
            {rooms.map((r) => (
              <li key={r.noticeKey} className="test-room-row">
                <span style={ROOM}>{r.room || "Shortlisted"}</span>
                <span>
                  <span className="company">{r.what}</span>
                  {r.where && <span className="small muted" style={{ display: "block" }}>{r.where}</span>}
                </span>
              </li>
            ))}
          </ul>
          {missing.length > 0 && (
            <div className="card-pad not-listed-block">
              <h3>Not on these lists. Their loss.</h3>
              <p className="small muted card-note">
                {roll} isn&apos;t on CDC&apos;s list for these tests, so not this time. No worries, plenty more are coming. Expected
                to be on one? Check the PDF on ERP.
              </p>
              <ul className="list">
                {missing.map((m) => (
                  <li key={m.noticeKey}>
                    <span className="company">{m.what}</span>{" "}
                    <span className="small muted">
                      · {m.list} · {m.listed} students listed{m.where ? ` · ${m.where}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </>
  );
}
