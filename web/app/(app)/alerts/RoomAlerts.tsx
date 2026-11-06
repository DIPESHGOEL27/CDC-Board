"use client";

import { useState, type FormEvent } from "react";
import { normalizeRoll, ROLL_NO } from "@/lib/rooms/roll";

/** Room alerts: on while the student's roll number is saved here. */
export function RoomAlerts({ initialRoll }: { initialRoll: string | null }) {
  const [saved, setSaved] = useState(initialRoll);
  const [draft, setDraft] = useState(initialRoll ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const roll = normalizeRoll(draft);
  const invalid = roll !== "" && !ROLL_NO.test(roll);

  async function send(method: "PUT" | "DELETE") {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/rooms/roll", {
        method,
        headers: { "content-type": "application/json" },
        body: method === "PUT" ? JSON.stringify({ roll }) : undefined,
      });
      const data = (await res.json().catch(() => ({}))) as { roll?: string | null; error?: string };
      if (!res.ok) {
        setMessage(data.error === "rate_limited" ? "Too many changes. Try again in an hour." : "That didn't save. Check the roll number and try again.");
        return;
      }
      setSaved(data.roll ?? null);
      setDraft(data.roll ?? "");
      setMessage(data.roll ? `Room alerts on for ${data.roll}.` : "Room alerts off. Your roll number is deleted.");
    } catch {
      setMessage("No connection. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (ROLL_NO.test(roll)) void send("PUT");
  }

  return (
    <section className="card card-pad" aria-labelledby="rooms-title" style={{ display: "grid", gap: 12, maxWidth: 620, marginTop: 16 }}>
      <h2 id="rooms-title">Test room alerts</h2>
      <p className="small muted">
        CDC posts the room list for a test about half an hour before it starts. Save your roll number and your room comes to
        this device as soon as any student&apos;s extension reads the list from ERP. It also shows on the Schedule page.
      </p>
      <form className="toolbar" style={{ margin: 0 }} onSubmit={submit}>
        <label className="check">
          Roll number
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="21CS30018"
            maxLength={12}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid}
            aria-describedby={invalid ? "roll-hint" : undefined}
          />
        </label>
        <button type="submit" className="btn" disabled={busy || !ROLL_NO.test(roll) || roll === saved}>
          {saved ? "Save" : "Turn on"}
        </button>
        {saved && (
          <button type="button" className="btn ghost" disabled={busy} onClick={() => void send("DELETE")}>
            Turn off
          </button>
        )}
      </form>
      {invalid && (
        <p id="roll-hint" className="small muted">
          A roll number has 9 characters, like 21CS30018 or 22AE3AI03.
        </p>
      )}
      {saved && !message && <p className="small"><span className="badge open">On for {saved}</span></p>}
      {message && (
        <p className="small muted" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
