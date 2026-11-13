import { describe, expect, it } from "vitest";
import { addAnnouncedTests } from "./announced";
import type { ScheduleDay } from "./merge";

// CDC's notices as the grid stores them (13 Nov): a test that only a room allocation announced.
const MATHWORKS = {
  company: "Mathworks india private limited",
  content:
    "PFA the test room allocation for the Assessment of Mathworks for the Engineering Development Group role, scheduled " +
    "from 11:00 PM onwards on 13th November, 2026.Venue: Nalanda Classroom Complex",
  noticeAt: new Date("2026-11-13T16:51:00.000Z"),
};
const MATHWORKS_SHORTLIST = {
  ...MATHWORKS,
  content: MATHWORKS.content.replace("test room allocation", "test shortlist"),
  noticeAt: new Date("2026-11-13T13:14:00.000Z"),
};
const NIGHT = {
  company: "URBAN COMPANY",
  content: "PFA the test shortlist for the Assessment of Urban Company, scheduled from 12:15 AM onwards on 10th November, 2026.",
  noticeAt: new Date("2026-11-09T15:50:00.000Z"),
};

const scheduled = (company: string, startIso: string): ScheduleDay => ({
  day: "2026-11-13",
  sessions: [
    {
      kind: "test",
      company,
      profile: null,
      allProfiles: true,
      note: null,
      day: "2026-11-13",
      start: new Date(startIso),
      end: new Date(new Date(startIso).getTime() + 3_600_000),
    },
  ],
});

describe("addAnnouncedTests", () => {
  it("adds a test only a room allocation or shortlist announced, once, on its day", () => {
    const days = addAnnouncedTests([], [MATHWORKS, MATHWORKS_SHORTLIST]);
    expect(days).toHaveLength(1);
    expect(days[0].day).toBe("2026-11-13");
    expect(days[0].sessions).toEqual([
      expect.objectContaining({
        kind: "test",
        company: "Mathworks",
        profile: "Engineering Development Group",
        start: new Date("2026-11-13T17:30:00.000Z"), // 11:00 PM IST
        note: "room list out",
      }),
    ]);
  });

  it("leaves a test CDC's schedule already lists alone", () => {
    const days = addAnnouncedTests([scheduled("MathWorks", "2026-11-13T17:30:00.000Z")], [MATHWORKS]);
    expect(days[0].sessions).toHaveLength(1);
    expect(days[0].sessions[0].company).toBe("MathWorks");
  });

  it("keeps a test after midnight with its evening, as CDC's schedules do", () => {
    const [day] = addAnnouncedTests([], [NIGHT]);
    expect(day.day).toBe("2026-11-09");
    expect(day.sessions[0].start).toEqual(new Date("2026-11-09T18:45:00.000Z"));
  });

  it("skips interviews and notices with no time", () => {
    const interview = { ...MATHWORKS, content: "PFA the room allocation for the Interview of Sedemac, scheduled on 14th November, 10:00 AM." };
    const untimed = { ...MATHWORKS, content: "PFA the test room allocation for the Assessment of Navi." };
    expect(addAnnouncedTests([], [interview, untimed])).toEqual([]);
  });
});
