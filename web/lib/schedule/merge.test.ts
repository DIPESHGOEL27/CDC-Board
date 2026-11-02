import { describe, expect, it } from "vitest";
import { mergeSchedules } from "./merge";

const week = `Monday, 2nd November 2026
1. [PPT] ITC (1:00 PM – 2:00 PM)
Tuesday, 3rd November 2026
1. [PPT] IBM (12:00 PM – 1:00 PM)
2. [TEST] NAVI (All Profiles) (9:00 PM – 12:00 AM)`;
const at = (iso: string) => new Date(iso);
const summary = (days: ReturnType<typeof mergeSchedules>) =>
  days.map((d) => [d.day, d.sessions.map((s) => `${s.company} ${s.start.toISOString()}`)]);

describe("mergeSchedules", () => {
  it("lets a later week's schedule replace the days it lists", () => {
    const revisedWeek = `Monday, 2nd November 2026
1. [PPT] ITC (3:00 PM – 4:00 PM)
Tuesday, 3rd November 2026
1. [TEST] NAVI (All Profiles) (10:00 PM – 11:00 PM)`;
    const days = mergeSchedules([
      { noticeAt: at("2026-11-02T04:00:00Z"), text: revisedWeek },
      { noticeAt: at("2026-11-01T04:00:00Z"), text: week },
    ]);
    expect(summary(days)).toEqual([
      ["2026-11-02", ["ITC 2026-11-02T09:30:00.000Z"]],
      ["2026-11-03", ["NAVI 2026-11-03T16:30:00.000Z"]],
    ]);
  });

  it("adds a one-day addition to that day, keeping its other sessions", () => {
    const addition = "Addition to the schedule: Tuesday, 3rd November 2026 1. [PPT] AIRBUS (5:00 PM – 6:00 PM)";
    const days = mergeSchedules([
      { noticeAt: at("2026-11-01T04:00:00Z"), text: week },
      { noticeAt: at("2026-11-02T04:00:00Z"), text: addition },
    ]);
    expect(days[1].sessions.map((s) => s.company)).toEqual(["IBM", "AIRBUS", "NAVI"]);
  });

  it("moves a session that a one-day notice reschedules", () => {
    const moved = "Rescheduled: Tuesday, 3rd November 2026 1. [TEST] NAVI (All Profiles) (10:00 PM – 11:00 PM)";
    const days = mergeSchedules([
      { noticeAt: at("2026-11-01T04:00:00Z"), text: week },
      { noticeAt: at("2026-11-02T04:00:00Z"), text: moved },
    ]);
    expect(summary(days)[1]).toEqual(["2026-11-03", ["IBM 2026-11-03T06:30:00.000Z", "NAVI 2026-11-03T16:30:00.000Z"]]);
  });

  it("orders each day's sessions by start time", () => {
    const text = `Monday, 2nd November 2026
1. [TEST] B (6:00 PM – 7:00 PM)
2. [PPT] A (12:00 PM – 1:00 PM)`;
    expect(mergeSchedules([{ noticeAt: new Date(), text }])[0].sessions.map((s) => s.company)).toEqual(["A", "B"]);
  });

  it("ignores notices that aren't schedules", () => {
    expect(mergeSchedules([{ noticeAt: new Date(), text: "Shortlist for the test is attached." }])).toEqual([]);
  });
});
