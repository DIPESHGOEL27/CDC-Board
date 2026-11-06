import Link from "next/link";
import type { MyRoom } from "@/lib/rooms/store";

const ROW = { display: "grid", gridTemplateColumns: "minmax(5.5rem, auto) minmax(0, 1fr)", gap: "2px 16px", alignItems: "baseline" } as const;
const ROOM = { fontSize: "1.35rem", fontWeight: 700, letterSpacing: "0.01em" } as const;

/** The student's rooms from CDC's room lists of the last two days; without a roll number, where to add one. */
export function YourRooms({ roll, rooms }: { roll: string | null; rooms: MyRoom[] }) {
  if (!roll) {
    return (
      <p className="small muted">
        <Link href="/alerts#rooms-title">Save your roll number</Link> to see your test room here and get it on your phone
        when CDC posts the room list.
      </p>
    );
  }
  if (!rooms.length) return null;
  return (
    <section className="card" id="rooms" aria-labelledby="rooms-heading">
      <div className="card-pad">
        <h2 id="rooms-heading">Your test rooms</h2>
        <p className="small muted card-note">From CDC&apos;s room lists, for {roll}.</p>
      </div>
      <ul className="list">
        {rooms.map((r) => (
          <li key={r.noticeKey} style={ROW}>
            <span style={ROOM}>{r.room}</span>
            <span>
              <span className="company">{r.what}</span>{" "}
              {!r.confirmed && (
                <span className="badge source" title="Only one student's extension has read this list so far">
                  Not confirmed yet
                </span>
              )}
              {r.where && <span className="small muted" style={{ display: "block" }}>{r.where}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
