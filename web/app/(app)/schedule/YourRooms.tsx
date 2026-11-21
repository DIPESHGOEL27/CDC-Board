import Link from "next/link";
import type { MissingList, MyRoom } from "@/lib/rooms/store";

const ROW = { display: "grid", gridTemplateColumns: "minmax(5.5rem, auto) minmax(0, 1fr)", gap: "2px 16px", alignItems: "baseline" } as const;
const ROOM = { fontSize: "1.35rem", fontWeight: 700, letterSpacing: "0.01em" } as const;

/**
 * The student's rooms from CDC's room lists of the last two days, and the lists (for companies they applied to) that
 * don't have their roll number; without a roll number, where to add one.
 */
export function YourRooms({ roll, rooms, missing = [] }: { roll: string | null; rooms: MyRoom[]; missing?: MissingList[] }) {
  if (!roll) {
    return (
      <p className="small muted">
        <Link href="/alerts#rooms-title">Save your roll number</Link> to see your test room here and get it on your phone
        when CDC posts the room list.
      </p>
    );
  }
  if (!rooms.length && !missing.length) return null;
  return (
    <section className="card" id="rooms" aria-labelledby="rooms-heading">
      <div className="card-pad">
        <h2 id="rooms-heading">Your test rooms</h2>
        <p className="small muted card-note">From CDC&apos;s room lists and test shortlists, for {roll}.</p>
      </div>
      <ul className="list">
        {rooms.map((r) => (
          <li key={r.noticeKey} style={ROW}>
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
  );
}
