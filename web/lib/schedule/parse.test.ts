import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSchedule, type ScheduleEvent } from "./parse";

const NOTICE = readFileSync(new URL("../../test/fixtures/schedule-notice.txt", import.meta.url), "utf8");
/** "2026-11-02 18:00" in IST, as the moment it is. */
const ist = (text: string) => new Date(`${text.replace(" ", "T")}:00+05:30`);
const find = (events: ScheduleEvent[], company: string, kind: string, profile?: string) =>
  events.find((e) => e.company === company && e.kind === kind && (profile === undefined || e.profile === profile));

describe("parseSchedule", () => {
  const events = parseSchedule(NOTICE);

  it("reads every session of every day", () => {
    expect(events).toHaveLength(30);
    const perDay = events.reduce<Record<string, number>>((days, e) => ({ ...days, [e.day]: (days[e.day] ?? 0) + 1 }), {});
    expect(perDay).toEqual({
      "2026-11-02": 9,
      "2026-11-03": 5,
      "2026-11-04": 5,
      "2026-11-05": 4,
      "2026-11-06": 3,
      "2026-11-07": 4,
    });
  });

  it("reads the company, the profile and the time in IST", () => {
    expect(find(events, "CAPITAL ONE", "test", "SDE 1")).toMatchObject({
      allProfiles: false,
      start: ist("2026-11-02 18:00"),
      end: ist("2026-11-02 20:00"),
    });
    expect(find(events, "NAVI", "test")).toMatchObject({ profile: null, allProfiles: true });
    expect(find(events, "PINE LABS", "ppt")).toMatchObject({ start: ist("2026-11-02 12:00"), end: ist("2026-11-02 13:00") });
  });

  it("follows a session past midnight, and a date given on the session itself", () => {
    expect(find(events, "FLIPKART", "test")).toMatchObject({ start: ist("2026-11-02 22:30"), end: ist("2026-11-03 00:00") });
    expect(find(events, "IBM", "test")).toMatchObject({ start: ist("2026-11-04 21:00"), end: ist("2026-11-05 01:00") });
    // Listed under Monday as CDC wrote it, at its real time early on Tuesday.
    expect(find(events, "KLA", "test")).toMatchObject({
      profile: "Product Applications Engineer",
      day: "2026-11-02",
      start: ist("2026-11-03 00:30"),
      end: ist("2026-11-03 02:00"),
    });
  });

  it("takes the meridiem from the end time when the start has none", () => {
    expect(find(events, "PORTER", "test")).toMatchObject({ start: ist("2026-11-07 14:00"), end: ist("2026-11-07 16:00") });
  });

  it("reads a session ending at midnight whose start has no AM/PM", () => {
    const [late] = parseSchedule("Monday, 2nd November 2026 1. [TEST] NAVI (All Profiles) (10:30 – 12:00 AM)");
    expect(late).toMatchObject({ start: ist("2026-11-02 22:30"), end: ist("2026-11-03 00:00") });
  });

  it("keeps notes such as offline", () => {
    expect(find(events, "TREDENCE ANALYTICS", "ppt")).toMatchObject({ note: "Offline" });
    expect(find(events, "TREDENCE ANALYTICS", "test")).toMatchObject({ note: null, profile: "DATA SCIENTIST" });
  });

  it("reads the grid's one-line copy of the notice the same way", () => {
    const oneLine = NOTICE.replace(/\s*\n\s*/g, " ");
    expect(parseSchedule(oneLine)).toEqual(events);
  });

  // Notice text comes from students' uploads: hostile text must not stall the pages that read schedules.
  it("stays fast on hostile text", () => {
    const heading = "Monday, 2nd November 2026 ";
    const hostile = [
      `${heading}[TEST:${" ".repeat(5000)}x`,
      heading + "[TEST: a ".repeat(20_000),
      `${heading}[TEST] ${"(".repeat(30_000)}(1-2 PM)`,
      heading + "[TEST] X (1:00".repeat(20_000),
    ];
    for (const text of hostile) {
      const started = performance.now();
      parseSchedule(text);
      expect(performance.now() - started).toBeLessThan(250);
    }
  });

  it("reads CDC's schedule for one day, which has no weekday heading", () => {
    const day = `All students eligible for placement are advised to take note of the placement schedule for 7th November 2026.

1. [TEST] MATHWORKS (All Profiles) (08:00 AM – 09:30 AM)

2. [PPT] PRODIGAL (06:30 PM – 07:30 PM)

3. [TEST] EXL (Profile: Analytics - Consultant I) (12:00 AM – 01:30 AM) (8th November)`;
    const sessions = parseSchedule(day);
    expect(sessions.map((s) => [s.company, s.day, s.start.toISOString()])).toEqual([
      ["MATHWORKS", "2026-11-07", ist("2026-11-07 08:00").toISOString()],
      ["PRODIGAL", "2026-11-07", ist("2026-11-07 18:30").toISOString()],
      ["EXL", "2026-11-07", ist("2026-11-08 00:00").toISOString()],
    ]);
  });

  it("reads a group of profiles written as '(Tech Profiles)', keeping a company's two tests apart", () => {
    const day = `Take note of the updated placement schedule for 4th November 2026.
1. [TEST] NAVI (Non-Tech Profiles) (6:00 PM – 7:30 PM)
2. [TEST] NAVI (Tech Profiles) (1:30 AM – 3:00 AM) (5th November)`;
    expect(parseSchedule(day).map((s) => [s.profile, s.allProfiles])).toEqual([
      ["Non-Tech", false],
      ["Tech", false],
    ]);
  });

  it("reads a date written inside the time's brackets, and 'Profile : All Profiles'", () => {
    // CDC's revised schedule for 9 Nov (and early morning of 10 Nov), as posted.
    const day = `All students eligible for placement are advised to take note of the revised tentative placement schedule for Monday, 9th November 2026 (and early morning of 10th November 2026).
1.[TEST] ACCENTURE AI (Profile : AI and Data ) (6:00 PM – 7:30 PM)
2.[TEST] AIRBUS (Profile : All Profiles ) (10:00 PM – 12:00 AM)
3.[TEST] URBAN COMPANY (Profile : Senior Category Manager) (12:30 AM – 1:30 AM, 10th November)
4.[TEST] PRODIGAL (Profile : Applied AI) (2:00 AM – 4:30 AM, 10th November)`;
    const sessions = parseSchedule(day);
    expect(sessions.map((s) => [s.company, s.profile, s.allProfiles, s.day, s.start.toISOString()])).toEqual([
      ["ACCENTURE AI", "AI and Data", false, "2026-11-09", ist("2026-11-09 18:00").toISOString()],
      ["AIRBUS", null, true, "2026-11-09", ist("2026-11-09 22:00").toISOString()],
      ["URBAN COMPANY", "Senior Category Manager", false, "2026-11-09", ist("2026-11-10 00:30").toISOString()],
      ["PRODIGAL", "Applied AI", false, "2026-11-09", ist("2026-11-10 02:00").toISOString()],
    ]);
  });

  it("recognizes (Profile: All), [PPT + TEST], plural Profiles:, and nested parens like MTS(US)", () => {
    const nov28 = `All students eligible for placement are advised to take note of the tentative placement schedule for Saturday, 28th November 2026.
1. [TEST] APPLIED MATERIALS (Profile: All) (7:00 AM – 8:00 AM)
2. [PPT + TEST] AXXELA (Profile : Trainee Analyst) (6:00 PM – 8:00 PM)
3. [TEST] RISA (Profile : MTS, MTS(US)) (10:30 PM – 11:30 PM)
4. [TEST] OLA (Profiles: Graduate Engineer Trainee roles) (11:00 AM – 1:00 PM)
5. [TEST] HERO (All roles) (1:00 PM – 2:00 PM)`;
    const sessions = parseSchedule(nov28);
    expect(sessions.map((s) => [s.kind, s.company, s.profile, s.allProfiles, s.note])).toEqual([
      ["test", "APPLIED MATERIALS", null, true, null],
      ["test", "AXXELA", "Trainee Analyst", false, "PPT + Test"],
      ["test", "RISA", "MTS, MTS(US)", false, null],
      ["test", "OLA", "Graduate Engineer Trainee roles", false, null],
      ["test", "HERO", null, true, null],
    ]);
  });

  it("finds nothing in a notice that isn't a schedule", () => {
    expect(parseSchedule("The CV submission of Liora Labs for all the roles has been opened till 11:59 PM.")).toEqual([]);
  });
});
