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

  it("lets CDC's schedule for one day replace that day, dropping what it no longer lists", () => {
    // The week's schedule had CARS24 on Saturday; the day's own schedule doesn't, so it isn't happening.
    const tentative = `Saturday, 7th November 2026
1. [TEST] CARS 24 (All Profiles) (11:30 AM – 12:00 PM)
2. [TEST] PORTER (All Profiles) (02:00 PM – 04:00 PM)
Sunday, 8th November 2026
1. [PPT] KLA (4:00 PM – 5:00 PM)`;
    const day = `All students eligible for placement are advised to take note of the placement schedule for 7th November 2026.

1. [TEST] PORTER (All Profiles) (02:00 PM – 04:00 PM)

2. [TEST] INDUS INSIGHTS (Profile: Associate) (08:00 PM – 10:00 PM)`;
    const days = mergeSchedules([
      { noticeAt: at("2026-11-01T21:27:00Z"), text: tentative },
      { noticeAt: at("2026-11-06T18:17:00Z"), text: day },
    ]);
    expect(days.map((d) => [d.day, d.sessions.map((s) => s.company)])).toEqual([
      ["2026-11-07", ["PORTER", "INDUS INSIGHTS"]],
      ["2026-11-08", ["KLA"]],
    ]);
  });

  it("takes a test off its old day when CDC says it was rescheduled to another", () => {
    const moved = `All students eligible for placement are advised to take note of the updated placement schedule for 4th November 2026.

Please note that the NAVI assessment for all roles has been rescheduled to 4th November, 2026.

1. [TEST] NAVI (Tech Profiles) (6:00 PM – 7:30 PM)`;
    const days = mergeSchedules([
      { noticeAt: at("2026-11-01T04:00:00Z"), text: week },
      { noticeAt: at("2026-11-03T13:08:00Z"), text: moved },
    ]);
    expect(days.map((d) => [d.day, d.sessions.map((s) => s.company)])).toEqual([
      ["2026-11-02", ["ITC"]],
      ["2026-11-03", ["IBM"]],
      ["2026-11-04", ["NAVI"]],
    ]);
  });

  it("moves only the test that was rescheduled, not the company's other tests", () => {
    const capitalOne = `Monday, 2nd November 2026
1. [TEST] CAPITAL ONE (Profile: SDE 1) (6:00 PM – 8:00 PM)
Tuesday, 3rd November 2026
1. [TEST] CAPITAL ONE (Profile: Business Analyst) (8:00 PM – 8:30 PM)`;
    const moved = `Please note that the CAPITAL ONE Business Analyst test has been rescheduled to 4th November 2026.
Wednesday, 4th November 2026
1. [TEST] CAPITAL ONE (Profile: Business Analyst) (6:00 PM – 7:00 PM)`;
    const days = mergeSchedules([
      { noticeAt: at("2026-11-01T04:00:00Z"), text: capitalOne },
      { noticeAt: at("2026-11-02T04:00:00Z"), text: moved },
    ]);
    expect(days.map((d) => [d.day, d.sessions.map((s) => s.profile)])).toEqual([
      ["2026-11-02", ["SDE 1"]],
      ["2026-11-04", ["Business Analyst"]],
    ]);
  });

  it("keeps the rest of a day when a day's notice only announces one session moved into it", () => {
    const day = `Monday, 2nd November 2026
1. [PPT] ITC (1:00 PM – 2:00 PM)
2. [TEST] KLA (All Profiles) (6:00 PM – 7:00 PM)`;
    const moved = `Take note of the updated placement schedule for 2nd November 2026. The NAVI test has been rescheduled to 2nd November.
1. [TEST] NAVI (All Profiles) (9:00 PM – 10:00 PM)`;
    const days = mergeSchedules([
      { noticeAt: at("2026-11-01T04:00:00Z"), text: day },
      { noticeAt: at("2026-11-02T04:00:00Z"), text: moved },
    ]);
    expect(days[0].sessions.map((s) => s.company)).toEqual(["ITC", "KLA", "NAVI"]);
  });

  it("lets a revised day's schedule that names the weekday replace that day", () => {
    // 9 Nov: the revision dropped AIRBUS and added URBAN COMPANY after midnight.
    const first = `Take note of the tentative placement schedule for Monday, 9th November 2026 (and early morning of 10th November 2026).
1.[TEST] ACCENTURE AI (Profile : AI and Data ) (6:00 PM – 7:30 PM)
2.[TEST] AIRBUS (Profile : All Profiles ) (10:00 PM – 12:00 AM)
3.[TEST] PRODIGAL (Profile : Applied AI) (2:00 AM – 4:30 AM, 10th November)`;
    const revised = `Take note of the revised tentative placement schedule for Monday, 9th November 2026 (and early morning of 10th November 2026).
1.[TEST] ACCENTURE AI (Profile : AI and Data ) (6:00 PM – 7:30 PM)
2.[TEST] URBAN COMPANY (Profile : Senior Category Manager) (12:30 AM – 1:30 AM, 10th November)
3.[TEST] PRODIGAL (Profile : Applied AI) (2:00 AM – 4:30 AM, 10th November)`;
    const days = mergeSchedules([
      { noticeAt: at("2026-11-08T15:39:00Z"), text: first },
      { noticeAt: at("2026-11-09T10:47:00Z"), text: revised },
    ]);
    expect(days.map((d) => [d.day, d.sessions.map((s) => s.company)])).toEqual([
      ["2026-11-09", ["ACCENTURE AI", "URBAN COMPANY", "PRODIGAL"]],
    ]);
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
