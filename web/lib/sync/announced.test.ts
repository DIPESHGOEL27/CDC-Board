import { describe, expect, it } from "vitest";
import { announcedTestStarts } from "./announced";

/** "2026-11-10 00:15" in IST, as the moment it is. */
const ist = (text: string) => new Date(`${text.replace(" ", "T")}:00+05:30`);
const posted = ist("2026-11-09 21:20");

describe("announcedTestStarts", () => {
  it("reads the test time a shortlist or room notice gives, past midnight included", () => {
    // Urban Company, 9 Nov: the schedule didn't list the test, but its shortlist said when.
    const urban = "PFA the revised test shortlist for the Assessment of Urban Company for the Senior Category Manager role, scheduled from 12:15 AM onwards on 10th November, 2026. Venue: Nalanda Classroom Complex";
    const pine = "PFA the test room allocation for the Assessment of Pine Labs, scheduled from 8:00 PM onwards on 9th November, 2026.Venue: Nalanda";
    expect(announcedTestStarts([{ content: urban, noticeAt: posted }, { content: pine, noticeAt: posted }])).toEqual([
      ist("2026-11-10 00:15"),
      ist("2026-11-09 20:00"),
    ]);
  });

  it("takes the notice's year when the date has none, and ignores notices without a time", () => {
    const glass = "PFA the test shortlist for GlassData.The Online Assessment is scheduled on 4th November, 08:00 PM.";
    const noYear = "PFA the test shortlist for the Assessment of NAVI, scheduled from 1:30 AM onwards on 5th November.";
    expect(announcedTestStarts([{ content: glass, noticeAt: ist("2026-11-03 10:00") }, { content: noYear, noticeAt: ist("2026-11-04 18:00") }])).toEqual([
      ist("2026-11-04 20:00"),
      ist("2026-11-05 01:30"),
    ]);
    expect(announcedTestStarts([{ content: "PFA the test shortlist for JPMC.", noticeAt: posted }])).toEqual([]);
  });
});
