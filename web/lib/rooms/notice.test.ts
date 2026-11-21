import { describe, expect, it } from "vitest";
import { isRoomListNotice, isTestOver, mayCarryRooms, roomAlertText, testStartOf } from "./notice";

// CDC's notices (11 Nov and 9 Nov), as the grid stores them: line breaks gone.
const COGNIZANT = {
  content:
    "PFA the test room allocation for the assessment of Cognizant, scheduled from 6:00 PM onwards on 11th November, 2026." +
    "Venue: Nalanda Classroom Complex Students are requested to report 15 minutes prior to the scheduled start time.",
  noticeAt: new Date("2026-11-11T11:49:00.000Z"), // 5:19 PM IST
};
// Posted at 11:51 PM on the 9th for a test "from 12:15 AM on 9th November": the 10th, as its shortlist said.
const URBAN = {
  content:
    "PFA the test room allocation for the Assessment of Urban Company for the Senior Category Manager role, scheduled " +
    "from 12:15 AM onwards on 9th November, 2026.Venue: Nalanda Classroom Complex",
  noticeAt: new Date("2026-11-09T18:21:00.000Z"),
};
const istHours = (iso: string, h: number) => new Date(new Date(iso).getTime() + h * 3_600_000);

const AMAZON =
  "PFA the test room allocation for the Assessment of AMAZON, scheduled from 9:30 PM onwards on 5th November, 2026." +
  "Venue: Nalanda Classroom ComplexStudents are required to carry their original Institute ID card.";

describe("mayCarryRooms", () => {
  it("counts a test shortlist, whose PDF often has a room column, as well as room lists", () => {
    // Urban Company's room came only in its (revised) test shortlist, 9 Nov.
    expect(mayCarryRooms("PFA the revised test shortlist for the Assessment of Urban Company, scheduled from 12:15 AM.")).toBe(true);
    expect(mayCarryRooms(AMAZON)).toBe(true);
    expect(mayCarryRooms("PFB the shortlist for the Interview round of JSW Group.")).toBe(false);
    expect(mayCarryRooms("All applicants are eligible to appear. Venue: NR 221, Nalanda Classroom Complex")).toBe(false);
  });
});

describe("isRoomListNotice", () => {
  it("recognises CDC's room allocation wordings", () => {
    expect(isRoomListNotice(AMAZON)).toBe(true);
    expect(isRoomListNotice("PFA the Room Allocation for the Interview of Sedemac.")).toBe(true);
    expect(isRoomListNotice("The room allotment for the test of Navi is attached.")).toBe(true);
    expect(isRoomListNotice("PFA the shortlist and room allocation for the Assessment of Capital One.")).toBe(true);
    expect(isRoomListNotice("PFA the seating arrangement for the written test.")).toBe(true);
  });

  it("leaves shortlists and venue-only notices alone", () => {
    expect(isRoomListNotice("PFA the test shortlist for the Assessment of JPMC. Venue: Nalanda Classroom Complex")).toBe(false);
    expect(isRoomListNotice("All applicants are eligible to appear. Venue: NR 221, Nalanda Classroom Complex")).toBe(false);
  });
});

describe("roomAlertText", () => {
  it("tells a student on a test shortlist without rooms that they're on it", () => {
    const text = "PFA the test shortlist for the Online Assessment of Synopsys, scheduled from 7:00 PM onwards on 30th October, 2026.";
    expect(roomAlertText({ company: "SYNOPSYS", content: text }, "", "DIPESH GOEL")).toEqual({
      title: "SYNOPSYS test: you're on the shortlist",
      body: "From 7:00 PM on 30 October. All the best, Dipesh!",
    });
  });

  it("names the company, the room, the venue and the time", () => {
    expect(roomAlertText({ company: "AMAZON", content: AMAZON }, "NR 221")).toEqual({
      title: "AMAZON test: your room is NR 221",
      body: "At Nalanda Classroom Complex, from 9:30 PM on 5 November. All the best!",
    });
  });

  it("reads the venue up to the end of its line or sentence", () => {
    const text = "PFA the room allocation for the Interview of Sedemac, scheduled at 10.00 AM.\nVenue: NR 221, Nalanda Classroom Complex.\nPOC: Khush";
    expect(roomAlertText({ company: "Sedemac", content: text }, "NR 121").body).toBe(
      "At NR 221, Nalanda Classroom Complex, from 10.00 AM. All the best!",
    );
  });

  it("ends the venue where the next sentence starts, even with a space between them", () => {
    expect(roomAlertText({ company: "COGNIZANT", content: COGNIZANT.content }, "NR 121").body).toBe(
      "At Nalanda Classroom Complex, from 6:00 PM on 11 November. All the best!",
    );
  });

  it("wishes the student luck by their first name", () => {
    expect(roomAlertText({ company: "AMAZON", content: AMAZON }, "NR 221", "DIPESH GOEL").body).toBe(
      "At Nalanda Classroom Complex, from 9:30 PM on 5 November. All the best, Dipesh!",
    );
    // An account name that isn't a name (a roll number) gets no name.
    expect(roomAlertText({ company: "AMAZON", content: AMAZON }, "NR 221", "22NA30011").body).toMatch(/All the best!$/);
  });

  it("says where the room came from when the notice gives no venue or time", () => {
    expect(roomAlertText({ company: "", content: "PFA the room allocation for the Assessment of Navi." }, "NC 241")).toEqual({
      title: "Navi test: your room is NC 241",
      body: "From CDC's room list on ERP. All the best!",
    });
  });
});

describe("testStartOf", () => {
  it("reads the test's start from the notice, in IST", () => {
    expect(testStartOf(COGNIZANT)?.toISOString()).toBe("2026-11-11T12:30:00.000Z"); // 6:00 PM IST
  });

  it("takes a start hours before the notice was posted as the next day's (CDC's date slip)", () => {
    expect(testStartOf(URBAN)?.toISOString()).toBe("2026-11-09T18:45:00.000Z"); // 12:15 AM IST, 10 Nov
  });

  it("is unknown when the notice gives no time", () => {
    expect(testStartOf({ content: "PFA the room allocation for the Assessment of Navi.", noticeAt: COGNIZANT.noticeAt })).toBeNull();
  });
});

describe("isTestOver", () => {
  it("keeps a room list until three hours after its test starts", () => {
    expect(isTestOver(COGNIZANT, istHours("2026-11-11T12:30:00.000Z", 2.9))).toBe(false);
    expect(isTestOver(COGNIZANT, istHours("2026-11-11T12:30:00.000Z", 3.1))).toBe(true);
  });

  it("keeps a list whose notice gives no time for a day after it was posted", () => {
    const navi = { content: "PFA the room allocation for the Assessment of Navi.", noticeAt: COGNIZANT.noticeAt };
    expect(isTestOver(navi, istHours(COGNIZANT.noticeAt.toISOString(), 23))).toBe(false);
    expect(isTestOver(navi, istHours(COGNIZANT.noticeAt.toISOString(), 25))).toBe(true);
  });
});
