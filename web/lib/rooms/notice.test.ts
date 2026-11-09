import { describe, expect, it } from "vitest";
import { isRoomListNotice, mayCarryRooms, roomAlertText } from "./notice";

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
  it("names the company, the room, the venue and the time", () => {
    expect(roomAlertText({ company: "AMAZON", content: AMAZON }, "NR 221")).toEqual({
      title: "AMAZON test: your room is NR 221",
      body: "At Nalanda Classroom Complex, from 9:30 PM on 5 November.",
    });
  });

  it("reads the venue up to the end of its line or sentence", () => {
    const text = "PFA the room allocation for the Interview of Sedemac, scheduled at 10.00 AM.\nVenue: NR 221, Nalanda Classroom Complex.\nPOC: Khush";
    expect(roomAlertText({ company: "Sedemac", content: text }, "NR 121").body).toBe(
      "At NR 221, Nalanda Classroom Complex, from 10.00 AM.",
    );
  });

  it("says where the room came from when the notice gives no venue or time", () => {
    expect(roomAlertText({ company: "", content: "PFA the room allocation for the Assessment of Navi." }, "NC 241")).toEqual({
      title: "Navi test: your room is NC 241",
      body: "From CDC's room list on ERP.",
    });
  });
});
